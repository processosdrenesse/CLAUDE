import { api } from "../http";
import { agentMap, areaOfPanel, normalizeCard, normalizePanel } from "./normalize";
import { AREAS, type AreaKey } from "@/config/areas";
import type { Agente, Lead, Painel } from "./types";
import { unirCrm, type ResumoCrm } from "@/domain/crmUnificado";
import type { Negocio } from "../../../server/leadsClickmassa/regras";

export interface AreaCrm {
  painel: Painel; leads: Lead[]; fetchedAt: string; aviso?: string;
  /** Só os cards do Lever, sem o ClickMassa: base do quadro Avaliação × Cabine SDR. */
  leadsLever: Lead[];
  /** Junção com o ClickMassa; ausente nas áreas que não têm funil lá. */
  crm?: ResumoCrm; erroCrm?: unknown; avisoCrm?: string;
}

export async function fetchPanelList() {
  const r = await api<{ id: string; title: string }[]>("lever", "/api/lever/panels");
  return r.data;
}

/** Cards do Lever da área e, em SDR e Social Selling, os leads do ClickMassa (CRM desde 14/12/2026). */
export async function fetchArea(area: AreaKey): Promise<AreaCrm> {
  const list = await fetchPanelList();
  const meta = list.find((p) => areaOfPanel(p.title) === area);
  if (!meta) throw new Error(`Painel "${AREAS[area].panelTitle}" não encontrado no Lever.`);
  const temClickmassa = area === "sdr" || area === "social";
  let erroCrm: unknown;
  const [detail, cards, agents, cm] = await Promise.all([
    api<Record<string, any>>("lever", `/api/lever/panels/${meta.id}`),
    api<Record<string, any>[]>("lever", `/api/lever/panels/${meta.id}/cards`),
    api<Agente[]>("lever", "/api/lever/agents"),
    temClickmassa ? api<Negocio[]>("clickmassa", `/api/clickmassa/leads/${area}`).catch((e) => { erroCrm = e; return null; }) : null,
  ]);
  const painel = normalizePanel(area, detail.data);
  const am = agentMap(agents.data);
  const leadsLever = cards.data.map((c) => normalizeCard(c, painel, am));
  const comum = { leadsLever, fetchedAt: cards.fetchedAt, aviso: cards.warning };
  if (!temClickmassa) return { painel, leads: leadsLever, ...comum };
  // sem o ClickMassa, a tela mostra o erro e fica com os leads até 13/12; nunca completa com zero em silêncio
  const junto = unirCrm(painel, leadsLever, cm?.data ?? []);
  return { painel: junto.painel, leads: junto.leads, ...comum, crm: cm ? junto.resumo : undefined, erroCrm, avisoCrm: cm?.warning };
}
