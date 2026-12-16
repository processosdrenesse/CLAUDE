// Lê a cópia do Lever no lugar da API. Liga quando existe .cache/historico-lever/ATIVA com o nome da cópia;
// apagar esse arquivo volta para a API. Assim a troca não exige publicar de novo.
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { conferir, validarDestino, type Manifesto } from "./copia.ts";

type Any = Record<string, any>;
export const BASE = () => path.resolve(".cache/historico-lever");
export const PONTEIRO = "ATIVA";
const NOME_VALIDO = /^[\w-]+$/;

export interface CopiaLever {
  nome: string;
  /** Momento em que a leitura do Lever começou: nada depois disso está garantido na cópia. */
  dadosAte: string;
  aviso: string;
  paineis(): Promise<Any[]>;
  cards(painelId: string): Promise<Any[]>;
  usuarios(): Promise<Any[]>;
  contatos(): Promise<Any[]>;
}

const dataBr = (iso: string) => {
  const d = new Date(Date.parse(iso) - 3 * 3_600_000).toISOString();
  return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)} às ${d.slice(11, 16)}`;
};

/** Cópia em uso, ou null se o painel deve ler a API. Ponteiro ou arquivo inválido é erro, nunca lista vazia. */
export async function copiaAtiva(base = BASE()): Promise<CopiaLever | null> {
  let nome: string;
  try { nome = (await fs.readFile(path.join(base, PONTEIRO), "utf8")).trim(); }
  catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return null; throw e; }
  if (!NOME_VALIDO.test(nome)) throw new Error("Cópia do Lever: arquivo de ativação inválido");
  return abrir(base, nome);
}

/** Cópia em uso ou, se nenhuma estiver ativa, a completa mais recente. Serve só para consulta; não muda o que o painel lê. */
export async function copiaParaConsulta(base = BASE()): Promise<CopiaLever | null> {
  const ativa = await copiaAtiva(base); if (ativa) return ativa;
  const nomes = (await fs.readdir(base, { withFileTypes: true }).catch(() => [])).filter((d) => d.isDirectory() && /^20[\w-]+$/.test(d.name)).map((d) => d.name).sort().reverse();
  for (const n of nomes) {
    const m = await fs.readFile(path.join(base, n, "manifesto.json"), "utf8").then((t) => JSON.parse(t) as Manifesto).catch(() => null);
    if (m?.completo) return abrir(base, n);
  }
  return null;
}

async function abrir(base: string, nome: string): Promise<CopiaLever> {
  const pasta = path.join(base, nome);
  let m: Manifesto;
  try { m = JSON.parse(await fs.readFile(path.join(pasta, "manifesto.json"), "utf8")) as Manifesto; }
  catch { throw new Error(`Cópia do Lever "${nome}" não encontrada no servidor`); }

  const ler = async (arquivo: string): Promise<Any[]> => {
    const c = m.conjuntos.find((x) => x.arquivo === arquivo);
    if (!c) throw new Error(`A cópia do Lever não tem ${arquivo}`);
    const bytes = await fs.readFile(path.join(pasta, arquivo));
    if (createHash("sha256").update(bytes).digest("hex") !== c.sha256) throw new Error(`Cópia do Lever: ${c.nome} está corrompido`);
    return JSON.parse(gunzipSync(bytes).toString("utf8")) as Any[];
  };
  return {
    nome, dadosAte: m.iniciadoEm,
    aviso: `Dados do Lever copiados em ${dataBr(m.iniciadoEm)}. O que mudou no Lever depois disso não aparece aqui.`,
    paineis: () => ler("paineis.json.gz"),
    cards: (id) => ler(`cards-${id}.json.gz`),
    usuarios: () => ler("usuarios.json.gz"),
    contatos: () => ler("contatos.json.gz"),
  };
}

/** Confere a cópia, leva para a pasta do painel (se preciso) e liga a leitura por ela. */
export async function ativar(copia: string, base = BASE()): Promise<string> {
  const problemas = await conferir(copia);
  if (problemas.length) throw new Error(`Cópia com problemas, nada foi ativado:\n${problemas.join("\n")}`);
  validarDestino(base, process.cwd());
  const nome = path.basename(path.resolve(copia)), destino = path.join(base, nome);
  if (!NOME_VALIDO.test(nome)) throw new Error(`Nome de pasta inválido ("${nome}"): use só letras, números, _ e -. Nada foi ativado.`);
  if (path.resolve(copia) !== destino) {
    await fs.cp(copia, destino, { recursive: true });
    const depois = await conferir(destino);
    if (depois.length) throw new Error(`A cópia chegou com problemas, nada foi ativado:\n${depois.join("\n")}`);
  }
  await fs.writeFile(path.join(base, PONTEIRO), nome);
  return nome;
}
/** Volta para a API. Devolve false se não havia cópia ativa nesta pasta. */
export async function desativar(base = BASE()): Promise<boolean> {
  try { await fs.rm(path.join(base, PONTEIRO)); return true; }
  catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return false; throw e; }
}
