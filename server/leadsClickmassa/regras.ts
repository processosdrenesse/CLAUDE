// Leads do ClickMassa (CRM desde 14/12/2026) para as páginas SDR e Social Selling. Regras puras, sem rede.
// Para remover: apague esta pasta, src/domain/crmUnificado.ts e os testes leadsClickmassa.test.ts, a rota em server/app.ts
// e a chamada em src/services/lever/api.ts.

export interface Negocio {
  id: string; codigo: string; contatoId: string; nome: string;
  criadoEm: string; movimentadoEm: string;
  fase: string; resultado: "aberto" | "ganho" | "perdido"; valor: number;
  responsavel: string; unidade: string; dataAvaliacao: string; etiquetas: string[];
  /** Cards do mesmo funil no Lever que são da mesma pessoa (telefone; sem telefone, nome completo). */
  cardsLever: string[];
}
export interface DealCM {
  id: string; number: number; status: string; valueCents?: number; stageId: string; stageEnteredAt?: string | null; createdAt: string;
  wonAt?: string | null; lostAt?: string | null;
  intake?: { servedBy?: { id: string; name?: string | null } | null } | null;
  contact?: { id: string; name?: string | null } | null;
  tags?: { name: string }[];
}
export interface ContatoCM { id: string; name?: string | null; phoneNumber?: string | null; attributes?: Record<string, unknown> | null }
export interface CardLever { id: string; title?: string; contactIds?: string[] }

const norm = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export const fone8 = (s: unknown) => { const d = String(s ?? "").replace(/\D/g, ""); return d.length >= 8 ? d.slice(-8) : ""; };

/** Etiquetas de uso interno da equipe: não são origem nem parceria. */
const OPERACIONAL = /^(carteira |importado |lista colada|teste|atendimento humano|agendado pela ia|nao contatar|(lead )?quente|morno|frio|convertido$|inativos$|sdrs$|social selling$)/;
export const ehTeste = (d: DealCM) => (d.tags ?? []).some((t) => norm(t.name).startsWith("teste"));

/** Índice para achar, no mesmo funil do Lever, os cards de uma pessoa. */
export function indiceLever(cards: CardLever[], telefones: Map<string, string>) {
  const porFone = new Map<string, string[]>(), porNome = new Map<string, string[]>();
  const add = (m: Map<string, string[]>, k: string, id: string) => { const l = m.get(k); if (!l) m.set(k, [id]); else if (!l.includes(id)) l.push(id); };
  for (const c of cards) {
    for (const i of c.contactIds ?? []) { const f = telefones.get(i); if (f) add(porFone, f, c.id); }
    const n = norm(c.title); if (n.includes(" ")) add(porNome, n, c.id);
  }
  return (fone: string, nome: string): string[] => {
    if (fone) return porFone.get(fone) ?? [];
    const achados = porNome.get(norm(nome)) ?? []; // contato do Instagram não tem telefone
    return achados.length === 1 ? achados : []; // nome repetido não identifica ninguém
  };
}

/** SDR do lead = responsável da conversa; sem ela, a carteira; sem as duas, "Sem responsável" (decisão da gestão). */
export function responsavelDe(d: DealCM, contato: ContatoCM | undefined, daConversa: string | undefined, usuarios: Map<string, string>): string {
  const nome = (id: unknown) => (typeof id === "string" ? usuarios.get(id) ?? "" : "");
  return nome(daConversa) || d.intake?.servedBy?.name?.trim() || nome(contato?.attributes?.carteira_sdr) || "Sem responsável";
}

/**
 * Data de Fechamento corrigida à mão, a pedido da gestão, quando o ganho foi marcado no ClickMassa em outro dia que
 * não o da venda no Belle. Uma linha por negócio (id do ClickMassa → data da venda, ao meio-dia de Brasília).
 */
export const FECHAMENTO_MANUAL: Record<string, string> = {
  // CM-1043 Regina Tinôco: ganho marcado em 21/12/2026; venda no Belle em 18/12/2026 (pedido de 22/12/2026)
  "01a288e6-ffb4-7e75-a362-997f7ec32d95": "2026-12-18T15:00:00.000Z",
  // CM-1014 Alissandra: ganho marcado em 21/12/2026; venda no Belle em 19/12/2026 (pedido de 22/12/2026)
  "01a28697-f946-7a8f-a3d3-6fa57f48eb4a": "2026-12-19T15:00:00.000Z",
  // CM-352 Elissa Arantes: ganho marcado em 15/12/2026; venda no Belle em 11/12/2026 (pedido de 22/12/2026)
  "01a26198-78ee-7937-b863-3c1673a576cd": "2026-12-11T15:00:00.000Z",
  // Ganhos marcados em 28/12/2026 para vendas anteriores no Belle (pedido de 28/12/2026):
  "01a28994-6411-7845-ac70-93c4330c0050": "2026-12-23T15:00:00.000Z", // CM-1099 Danielli Barbosa: venda em 23/12
  "01a2995c-7223-71ca-9238-a165caa22cb9": "2026-12-21T15:00:00.000Z", // CM-1320 Lígia Carlan: venda em 21/12
  "01a28aa4-e36d-7dd2-8bd8-af3e148c3b8d": "2026-12-19T15:00:00.000Z", // CM-1189 Érica Andrade: venda em 19/12
  "01a28531-dbcd-70de-ad53-4d44a0f81a5b": "2026-12-17T15:00:00.000Z", // CM-931 Édina: venda em 17/12
};

/** Responsável corrigido à mão, a pedido da gestão, quando o negócio ganho ficou sem dono no ClickMassa (id → nome no ClickMassa). */
export const RESPONSAVEL_MANUAL: Record<string, string> = {
  "01a2995c-7223-71ca-9238-a165caa22cb9": "Anna Maria Baptista da Silva", // CM-1320 Lígia Carlan (pedido de 28/12/2026)
};

export function montarNegocios(o: {
  deals: DealCM[]; fases: Map<string, string>; contatos: Map<string, ContatoCM>; responsaveis: Record<string, string>;
  usuarios: Map<string, string>; acharLever: (fone: string, nome: string) => string[];
}): Negocio[] {
  return o.deals.filter((d) => !ehTeste(d)).map((d) => {
    const c = d.contact ? o.contatos.get(d.contact.id) : undefined, a = c?.attributes ?? {};
    const nome = String(d.contact?.name ?? c?.name ?? "").trim();
    return {
      id: d.id, codigo: `CM-${d.number}`, contatoId: d.contact?.id ?? d.id, nome,
      criadoEm: d.createdAt,
      movimentadoEm: (d.status === "won" && FECHAMENTO_MANUAL[d.id]) || (d.wonAt ?? d.lostAt ?? d.stageEnteredAt ?? d.createdAt),
      fase: o.fases.get(d.stageId) ?? "Fase removida",
      resultado: d.status === "won" ? "ganho" : d.status === "lost" ? "perdido" : "aberto",
      valor: (d.valueCents ?? 0) / 100,
      responsavel: RESPONSAVEL_MANUAL[d.id] ?? responsavelDe(d, c, o.responsaveis[d.id], o.usuarios),
      unidade: String(a.unidade ?? ""), dataAvaliacao: String(a.data_do_agendamento ?? ""),
      etiquetas: (d.tags ?? []).map((t) => t.name.trim()).filter((t) => t && !OPERACIONAL.test(norm(t))),
      cardsLever: o.acharLever(fone8(c?.phoneNumber), nome),
    };
  });
}
