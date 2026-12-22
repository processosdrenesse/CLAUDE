import { env } from "./env.ts";
import { Limiter, requestJson, pool, UpstreamError } from "./http.ts";
import { memo } from "./cache.ts";
import { copiaAtiva } from "./historicoLever/leitura.ts";

const limiter = new Limiter(300); // ≤ 200 req/min: com 120 ms o Lever devolvia 429 (22/12/2026)
const H = () => ({ Authorization: `Bearer ${env.LEVER_API_TOKEN}` });
const MIN = 60_000;

async function req<T>(path: string, o: { params?: Record<string, string | number>; method?: string; body?: unknown } = {}) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(o.params ?? {})) qs.set(k, String(v));
  return requestJson<T>(`${env.LEVER_API_URL}/${path}${qs.size ? `?${qs}` : ""}`, {
    source: "lever", limiter, headers: H(), method: o.method, body: o.body, retries: 5,
  });
}

interface Page<T> { items: T[]; totalItems: number; totalPages: number; hasMorePages: boolean }
type Any = Record<string, any>;

/** Aviso para a tela quando os dados vêm da cópia (Lever encerrado); undefined quando vêm da API. */
export const avisoCopia = async () => (await copiaAtiva())?.aviso;

export const panels = async (force = false) => {
  const copia = await copiaAtiva();
  return memo(`lever:panels:${copia?.nome ?? "api"}`, 10 * MIN, async () => {
    const itens = copia ? await copia.paineis() : (await req<Page<Any>>("crm/v1/panel", { params: { pageNumber: 1, pageSize: 100 } })).items;
    return itens
      .filter((x) => x.scope !== "USER")
      .map((x) => ({ id: x.id, title: x.title, scope: x.scope, archived: x.archived }));
  }, force);
};

/** Fases (com cardCount/monetaryAmount) e etiquetas de um painel. */
export const panelDetail = async (id: string, force = false) => {
  const copia = await copiaAtiva();
  return memo(`lever:panel:${id}:${copia?.nome ?? "api"}`, 10 * MIN, async () => {
    const salvo = copia ? (await copia.paineis()).find((p) => p.id === id) : undefined;
    if (copia && !salvo) throw new UpstreamError("lever", 404, "Painel não encontrado na cópia do Lever");
    const [steps, tags] = salvo ? [salvo.steps as Any, salvo.tags as Any] : await Promise.all([
      req<Any>(`crm/v1/panel/${id}`, { params: { includeDetails: "Steps" } }),
      req<Any>(`crm/v1/panel/${id}`, { params: { includeDetails: "Tags" } }),
    ]);
    return {
      id, title: steps.title,
      steps: (steps.steps ?? []).map((s: Any) => ({
        id: s.id, title: s.title, position: s.position, isFinal: !!s.isFinal, isInitial: !!s.isInitial,
        archived: !!s.archived, cardCount: s.cardCount ?? 0, monetaryAmount: s.monetaryAmount ?? 0,
      })),
      tags: (tags.tags ?? []).map((t: Any) => ({ id: t.id, name: t.name ?? t.title })),
    };
  }, force);
};

const resumoCard = (c: Any) => ({
  id: c.id, key: c.key, title: c.title, createdAt: c.createdAt, updatedAt: c.updatedAt,
  stepId: c.stepId, panelId: c.panelId, monetaryAmount: c.monetaryAmount, archived: c.archived,
  responsibleUserId: c.responsibleUserId, contactIds: c.contactIds ?? [], tagIds: c.tagIds ?? [],
  dueDate: c.dueDate, customFields: c.customFields ?? {},
});

/** Todos os cards do painel (paginação completa) com campos personalizados. */
export const cards = async (panelId: string, force = false) => {
  const copia = await copiaAtiva();
  return memo(`lever:cards:${panelId}:${copia?.nome ?? "api"}`, 10 * MIN, async () => {
    if (copia) return (await copia.cards(panelId)).map(resumoCard);
    // A API pagina por `pageNumber` (o parâmetro `page` é ignorado e repete a 1ª página).
    const q = (pageNumber: number) =>
      req<Page<Any>>("crm/v1/panel/card", { params: { panelId, pageNumber, pageSize: 100, includeDetails: "CustomFields" } });
    // Card criado ou removido durante a leitura muda o total entre as páginas: lê de novo uma vez.
    // Na segunda, aceita se a diferença for só de cards criados no meio (nenhum card fica de fora).
    for (let tentativa = 1; ; tentativa++) {
      const first = await q(1);
      const rest = await pool(
        Array.from({ length: Math.max(0, first.totalPages - 1) }, (_, i) => i + 2), 4, q,
      );
      const all = [...new Map([first, ...rest].flatMap((p) => p.items).map((c) => [c.id, c])).values()];
      const totalFinal = Math.max(...[first, ...rest].map((p) => p.totalItems));
      if (all.length === first.totalItems || (tentativa === 2 && all.length === totalFinal && totalFinal > first.totalItems)) return all.map(resumoCard);
      if (tentativa === 2) throw new UpstreamError("lever", 502, `Paginação incompleta: ${all.length} de ${first.totalItems} cards`);
    }
  }, force);
};

export const agents = async (force = false) => {
  const copia = await copiaAtiva();
  return memo(`lever:agents:${copia?.nome ?? "api"}`, 60 * MIN, async () => {
    const list = copia ? await copia.usuarios() : await req<Any[]>("core/v1/agent", { params: { pageSize: 100 } });
    return list.map((a) => ({ id: a.id, userId: a.userId, name: a.name, email: a.email }));
  }, force);
};
