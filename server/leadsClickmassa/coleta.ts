// Busca os negócios do ClickMassa e liga cada um ao card do Lever da mesma pessoa. Telefones não saem do servidor.
import fs from "node:fs/promises";
import path from "node:path";
import { env } from "../env.ts";
import { memo } from "../cache.ts";
import { Limiter, sleep, UpstreamError } from "../http.ts";
import * as lever from "../lever.ts";
import { copiaParaConsulta } from "../historicoLever/leitura.ts";
import { fone8, indiceLever, montarNegocios, type ContatoCM, type DealCM, type Negocio } from "./regras.ts";

const URL_BASE = "https://api.mensagem.dev/v1";
const FUNIS = { sdr: "SDRs", social: "Social Selling" } as const;
export type AreaCM = keyof typeof FUNIS;
const MIN = 60_000, DIA = 24 * 60 * MIN;
const limiter = new Limiter(1500); // 40/min: o plano dá 60/min e outras integrações usam a mesma cota
const ARQ = () => path.resolve(".cache/clickmassa/leads.json");

type Any = Record<string, any>;
interface Estado {
  em: string; funis: Record<AreaCM, { fases: [string, string][]; deals: DealCM[] }>;
  contatos: Record<string, ContatoCM & { lidoEm: number }>;
  /** Primeira responsável vista em cada negócio: transferir a conversa não muda o número de ontem. */
  responsaveis: Record<string, string>;
  usuarios: [string, string][];
}

async function chamar<T>(rota: string, body?: unknown): Promise<T> {
  if (!env.CLICKMASSA_API_TOKEN) throw new UpstreamError("clickmassa", 503, "CLICKMASSA_API_TOKEN não configurada no servidor");
  for (let t = 0; ; t++) {
    await limiter.wait();
    let r: Response;
    try {
      r = await fetch(`${URL_BASE}/${rota}`, {
        method: body ? "POST" : "GET", signal: AbortSignal.timeout(30_000), body: body ? JSON.stringify(body) : undefined,
        headers: { Authorization: `Bearer ${env.CLICKMASSA_API_TOKEN}`, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
      });
    } catch { if (t < 2) { await sleep(2000); continue; } throw new UpstreamError("clickmassa", 503, "ClickMassa não respondeu"); }
    const j = await r.json().catch(() => null) as Any | null;
    if (r.ok && j) return j as T;
    if ((r.status === 429 || r.status >= 500) && t < 2) { await sleep(Math.min(60, Number(j?.retryAfterSeconds) || 5) * 1000); continue; }
    if (r.status === 401 || r.status === 403) throw new UpstreamError("clickmassa", 502, "Chave do ClickMassa inválida ou vencida");
    throw new UpstreamError("clickmassa", r.ok ? 502 : r.status, r.status === 429 ? "Limite de consultas do ClickMassa atingido" : `ClickMassa respondeu ${r.status}`);
  }
}

interface Coluna { stageId?: string; outcome?: string; count: number; items: DealCM[]; nextCursor?: string | null }
type Busca = (b: Any) => Promise<{ columns?: Coluna[]; closed?: Coluna[] }>;

/** Todos os negócios de um funil. Se a quantidade lida não fechar com a informada, lê de novo; persistindo, é erro. */
export async function lerFunil(pipelineId: string, buscar: Busca): Promise<DealCM[]> {
  for (let t = 0; t < 3; t++) {
    const todos = new Map<string, DealCM>(); let fecha = true;
    const ini = await buscar({ pipelineId, limit: 100 });
    if (!Array.isArray(ini.columns) || !Array.isArray(ini.closed)) throw new UpstreamError("clickmassa", 502, "ClickMassa mudou o formato dos negócios");
    for (const c0 of [...ini.columns, ...ini.closed]) {
      const chave = c0.stageId ? { stageId: c0.stageId } : { outcome: c0.outcome };
      const ids = new Set<string>(); let c: Coluna | undefined = c0, total = c0.count;
      while (c) {
        const antes = ids.size;
        for (const d of c.items) { ids.add(d.id); todos.set(d.id, d); }
        total = c.count;
        if (!c.nextCursor || ids.size === antes) break;
        const p = await buscar({ pipelineId, limit: 100, cursor: c.nextCursor, ...chave });
        c = [...(p.columns ?? []), ...(p.closed ?? [])].find((x) => (c0.stageId ? x.stageId === c0.stageId : x.outcome === c0.outcome));
      }
      if (ids.size !== total) fecha = false;
    }
    if (fecha) return [...todos.values()];
  }
  throw new UpstreamError("clickmassa", 502, "Leitura incompleta dos negócios do ClickMassa");
}

async function lerEstado(): Promise<Estado | null> {
  try { return JSON.parse(await fs.readFile(ARQ(), "utf8")) as Estado; } catch { return null; }
}

async function coletar(): Promise<Estado> {
  const velho = await lerEstado(), agora = Date.now();
  const p = await chamar<{ groups?: { pipelines: { id: string; name: string; stages: { id: string; name: string }[] }[] }[] }>("pipelines");
  const pipes = (p.groups ?? []).flatMap((g) => g.pipelines);
  const funis = {} as Estado["funis"];
  for (const [area, nome] of Object.entries(FUNIS) as [AreaCM, string][]) {
    const f = pipes.find((x) => x.name.trim() === nome);
    if (!f) throw new UpstreamError("clickmassa", 502, `Funil "${nome}" não encontrado no ClickMassa`);
    funis[area] = { fases: f.stages.map((s) => [s.id, s.name]), deals: await lerFunil(f.id, (b) => chamar("deals/search", b)) };
  }
  const deals = Object.values(funis).flatMap((f) => f.deals);
  const usuarios = (await chamar<{ id: string; name?: string | null }[]>("users")).filter((u) => u.name).map((u) => [u.id, u.name!.trim()] as [string, string]);

  // contatos: novos, os que avançaram no funil (unidade e data mudam) e os lidos há mais de um dia
  const inicio = new Set(Object.values(funis).flatMap((f) => f.fases.filter(([, n]) => /novos leads|em contato|sem resposta/i.test(n)).map(([id]) => id)));
  const contatos: Estado["contatos"] = {}, reler = new Set<string>();
  for (const d of deals) {
    const id = d.contact?.id; if (!id) continue;
    const c = velho?.contatos[id]; if (c) contatos[id] = c;
    if (!c || agora - c.lidoEm > DIA || d.status !== "open" || !inicio.has(d.stageId)) reler.add(id);
  }
  const ids = [...reler];
  for (let i = 0; i < ids.length; i += 100) {
    const r = await chamar<{ items: ContatoCM[] }>("contacts/search", { limit: 100, filter: { field: "id", op: "in", value: ids.slice(i, i + 100) } });
    for (const c of r.items) contatos[c.id] = { id: c.id, name: c.name, phoneNumber: c.phoneNumber, attributes: c.attributes, lidoEm: agora };
  }

  // responsável: quem atende a conversa; a primeira registrada fica
  const responsaveis: Estado["responsaveis"] = {};
  const semDono = new Map<string, string[]>();
  for (const d of deals) {
    const r = velho?.responsaveis[d.id] ?? d.intake?.servedBy?.id;
    if (r) responsaveis[d.id] = r;
    else if (d.contact) semDono.set(d.contact.id, [...(semDono.get(d.contact.id) ?? []), d.id]);
  }
  let cursor: string | null | undefined;
  for (let n = 0; n < (velho ? 3 : 60) && semDono.size; n++) { // 1ª vez: todas; depois: só as conversas recentes
    const r = await chamar<{ items: { contactId: string; assigneeId?: string | null }[]; nextCursor?: string | null }>(`conversations?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    for (const c of r.items) if (c.assigneeId && semDono.has(c.contactId)) { for (const d of semDono.get(c.contactId)!) responsaveis[d] = c.assigneeId; semDono.delete(c.contactId); }
    cursor = r.nextCursor; if (!cursor) break;
  }

  const novo: Estado = { em: new Date(agora).toISOString(), funis, contatos, responsaveis, usuarios };
  await fs.mkdir(path.dirname(ARQ()), { recursive: true });
  await fs.writeFile(`${ARQ()}.tmp`, JSON.stringify(novo), { mode: 0o600 });
  await fs.rename(`${ARQ()}.tmp`, ARQ());
  return novo;
}

/** Telefone de cada contato do Lever. A cópia basta: só interessam cards criados até 13/12. */
const telefonesLever = async () => {
  const copia = await copiaParaConsulta();
  if (!copia) throw new UpstreamError("clickmassa", 503, "Falta a cópia do Lever neste servidor, usada para não contar a mesma pessoa duas vezes");
  return memo(`clickmassa:fones:${copia.nome}`, DIA, async () => {
    const m = new Map<string, string>();
    for (const c of await copia.contatos()) { const f = fone8(c.phoneNumber); if (f) m.set(c.id, f); }
    return m;
  });
};

const horaBr = (iso: string) => { const d = new Date(Date.parse(iso) - 3 * 3_600_000).toISOString(); return `${d.slice(8, 10)}/${d.slice(5, 7)} às ${d.slice(11, 16)}`; };

export async function leads(area: AreaCM, force = false): Promise<{ data: Negocio[]; warning?: string }> {
  let e: Estado, warning: string | undefined;
  try { e = await memo("clickmassa:coleta", 10 * MIN, coletar, force); }
  catch (erro) { // mostra a última leitura válida, com a hora e o motivo; sem ela, é erro
    const salvo = await lerEstado(); if (!salvo) throw erro;
    e = salvo; warning = `Não foi possível atualizar os dados do ClickMassa (${(erro as Error).message}). Mostrando os de ${horaBr(salvo.em)}.`;
  }
  const painel = (await lever.panels()).find((x) => String(x.title).trim() === FUNIS[area]);
  if (!painel) throw new UpstreamError("lever", 502, `Painel "${FUNIS[area]}" não encontrado no Lever`);
  const [cards, fones] = await Promise.all([lever.cards(painel.id), telefonesLever()]);
  const f = e.funis[area];
  return {
    warning,
    data: montarNegocios({
      deals: f.deals, fases: new Map(f.fases), contatos: new Map(Object.entries(e.contatos)), responsaveis: e.responsaveis,
      usuarios: new Map(e.usuarios), acharLever: indiceLever(cards, fones),
    }),
  };
}
