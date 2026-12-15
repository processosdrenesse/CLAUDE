// ClickMassa (CRM desde 14/12/2026). Por enquanto só confere se a chave funciona; nenhum indicador vem daqui ainda.
import { env } from "./env.ts";
import { memo } from "./cache.ts";

const URL_BASE = "https://api.mensagem.dev/v1";

export interface StatusClickmassa { conectado: boolean; motivo?: string }

/** Faz uma leitura real (lista de funis). "Conectado" só quando a API responde com a lista. */
export async function testar(token: string, buscar: typeof fetch = fetch): Promise<StatusClickmassa> {
  if (!token) return { conectado: false, motivo: "CLICKMASSA_API_TOKEN não configurada no servidor" };
  try {
    const r = await buscar(`${URL_BASE}/pipelines`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, signal: AbortSignal.timeout(15_000) });
    if (r.status === 401 || r.status === 403) return { conectado: false, motivo: "Chave do ClickMassa inválida ou vencida" };
    if (!r.ok) return { conectado: false, motivo: `ClickMassa respondeu ${r.status}` };
    const j = await r.json() as { groups?: unknown };
    return Array.isArray(j?.groups) && j.groups.length ? { conectado: true } : { conectado: false, motivo: "ClickMassa respondeu sem funis" };
  } catch { return { conectado: false, motivo: "ClickMassa não respondeu" }; }
}

export const status = (force = false) => memo("clickmassa:status", 5 * 60_000, () => testar(env.CLICKMASSA_API_TOKEN), force);
