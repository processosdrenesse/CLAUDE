// Cópia única do histórico do Lever (a assinatura termina em 28/12/2026). Só lê o Lever; grava em disco.
// Para remover: apague esta pasta e src/lib/__tests__/historicoLever.test.ts.
// A cópia tem telefones e e-mails de clientes: nunca vai para o git nem para pasta sincronizada.
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";

export interface Pagina { items: { id: string }[]; totalItems: number; totalPages: number }
export interface Pedido { caminho: string; params?: Record<string, string | number>; corpo?: Record<string, unknown> }
export type Ler = (p: Pedido) => Promise<unknown>;

export interface Conjunto { nome: string; arquivo: string; registros: number; totalLever: number; sha256: string; completo: boolean }
export interface Manifesto { versao: 1; iniciadoEm: string; concluidoEm: string; completo: boolean; conjuntos: Conjunto[]; avisos: string[] }

const TAMANHO = 100;
const TENTATIVAS = 3;

/**
 * Lê todas as páginas. O Lever continua em uso durante a cópia, então o total pode mudar no meio: a leitura vale
 * quando a quantidade de registros únicos fica entre o total do início e o do fim. Fora disso, lê tudo de novo.
 */
export async function lerTudo(pagina: (n: number) => Promise<Pagina>): Promise<{ itens: { id: string }[]; total: number; completo: boolean }> {
  let melhor: { itens: { id: string }[]; total: number; completo: boolean } | null = null;
  for (let t = 0; t < TENTATIVAS; t++) {
    const unicos = new Map<string, { id: string }>();
    const primeira = await pagina(1);
    let ultima = primeira;
    for (const c of primeira.items) unicos.set(c.id, c);
    for (let n = 2; n <= ultima.totalPages; n++) {
      ultima = await pagina(n);
      for (const c of ultima.items) unicos.set(c.id, c);
    }
    const min = Math.min(primeira.totalItems, ultima.totalItems), max = Math.max(primeira.totalItems, ultima.totalItems);
    const r = { itens: [...unicos.values()], total: ultima.totalItems, completo: unicos.size >= min && unicos.size <= max };
    if (r.completo) return r;
    if (!melhor || r.itens.length > melhor.itens.length) melhor = r;
  }
  return melhor!;
}

/** Recusa destinos que podem vazar a cópia: pasta sincronizada ou repositório (fora do .cache, que o git ignora). */
export function validarDestino(destino: string, raizRepo: string): string {
  const d = path.resolve(destino), raiz = path.resolve(raizRepo);
  const dentro = (pai: string) => { const r = path.relative(pai, d); return r === "" || (!r.startsWith("..") && !path.isAbsolute(r)); };
  if (/onedrive|dropbox|google ?drive/i.test(d)) throw new Error("Destino em pasta sincronizada com a nuvem. Escolha uma pasta local.");
  if (dentro(raiz) && !dentro(path.join(raiz, ".cache"))) throw new Error("Destino dentro do repositório. Use uma pasta de fora ou .cache.");
  return d;
}

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

export async function copiar(o: { ler: Ler; destino: string; agora?: () => Date; log?: (s: string) => void }): Promise<{ pasta: string; manifesto: Manifesto }> {
  const agora = o.agora ?? (() => new Date()), log = o.log ?? (() => {});
  const inicio = agora(), nome = inicio.toISOString().slice(0, 19).replace(/[:]/g, "");
  const parcial = path.join(o.destino, `${nome}.parcial`), final = path.join(o.destino, nome);
  await fs.mkdir(parcial, { recursive: true });
  const conjuntos: Conjunto[] = [], avisos: string[] = [];

  const gravar = async (titulo: string, arquivo: string, itens: unknown[], totalLever: number, completo: boolean) => {
    const bytes = gzipSync(JSON.stringify(itens));
    await fs.writeFile(path.join(parcial, arquivo), bytes);
    conjuntos.push({ nome: titulo, arquivo, registros: itens.length, totalLever, sha256: sha(bytes), completo });
    log(`${titulo}: ${itens.length} de ${totalLever}${completo ? "" : "  <-- NÃO FECHOU"}`);
  };

  const paineis = await lerTudo((n) => o.ler({ caminho: "crm/v1/panel", params: { pageNumber: n, pageSize: TAMANHO } }) as Promise<Pagina>);
  // painéis pessoais (USER) são listas particulares dos usuários e ficam fora
  const daEmpresa = (paineis.itens as { id: string; title?: string; scope?: string }[]).filter((p) => p.scope !== "USER");
  const detalhes: unknown[] = [];
  for (const p of daEmpresa) {
    const d: Record<string, unknown> = { ...p };
    for (const inc of ["Steps", "Tags"]) d[inc.toLowerCase()] = await o.ler({ caminho: `crm/v1/panel/${p.id}`, params: { includeDetails: inc } });
    try { d.customFields = await o.ler({ caminho: `crm/v1/panel/${p.id}/custom-fields` }); }
    catch (e) { avisos.push(`Campos do painel ${p.title}: ${(e as Error).message}`.slice(0, 200)); }
    detalhes.push(d);
  }
  await gravar("Painéis", "paineis.json.gz", detalhes, daEmpresa.length, paineis.completo);

  const agentes = await o.ler({ caminho: "core/v1/agent", params: { pageSize: TAMANHO } }) as unknown[];
  await gravar("Usuários", "usuarios.json.gz", agentes, agentes.length, agentes.length < TAMANHO);

  for (const p of daEmpresa) {
    const r = await lerTudo((n) => o.ler({ caminho: "crm/v1/panel/card", params: { panelId: p.id, pageNumber: n, pageSize: TAMANHO, includeDetails: "CustomFields" } }) as Promise<Pagina>);
    await gravar(`Cards: ${p.title}`, `cards-${p.id}.json.gz`, r.itens, r.total, r.completo);
  }
  const contatos = await lerTudo((n) => o.ler({ caminho: "core/v1/contact/filter", corpo: { pageSize: TAMANHO, pageNumber: n } }) as Promise<Pagina>);
  await gravar("Contatos", "contatos.json.gz", contatos.itens, contatos.total, contatos.completo);

  const manifesto: Manifesto = {
    versao: 1, iniciadoEm: inicio.toISOString(), concluidoEm: agora().toISOString(),
    completo: conjuntos.every((c) => c.completo), conjuntos, avisos,
  };
  await fs.writeFile(path.join(parcial, "manifesto.json"), JSON.stringify(manifesto, null, 2));
  await fs.rename(parcial, final); // só vira cópia válida depois de tudo gravado
  return { pasta: final, manifesto };
}

/** Reabre a cópia e confere tamanho e integridade de cada arquivo. Devolve a lista de problemas (vazia = ok). */
export async function conferir(pasta: string): Promise<string[]> {
  const m = JSON.parse(await fs.readFile(path.join(pasta, "manifesto.json"), "utf8")) as Manifesto;
  const problemas: string[] = [];
  for (const c of m.conjuntos) {
    try {
      const bytes = await fs.readFile(path.join(pasta, c.arquivo));
      if (sha(bytes) !== c.sha256) { problemas.push(`${c.nome}: arquivo alterado ou corrompido`); continue; }
      const n = (JSON.parse(gunzipSync(bytes).toString("utf8")) as unknown[]).length;
      if (n !== c.registros) problemas.push(`${c.nome}: ${n} registros, esperado ${c.registros}`);
      if (!c.completo) problemas.push(`${c.nome}: ${c.registros} de ${c.totalLever}, leitura não fechou`);
    } catch (e) { problemas.push(`${c.nome}: ${(e as Error).message}`); }
  }
  return problemas;
}
