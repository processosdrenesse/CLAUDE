import { looseToIso, tsToIso } from "@/lib/dates";
import { normText } from "@/lib/text";
import { normalizeUnit } from "@/lib/units";
import { canonicalResponsavel } from "@/config/responsaveis";
import { classificarEtapa } from "@/services/lever/normalize";
import type { Etapa, Lead, Painel } from "@/services/lever/types";
import type { Negocio } from "../../server/leadsClickmassa/regras";

/** Decisão da gestão: lead criado até 13/12/2026 vem do Lever; a partir de 14/12/2026, do ClickMassa. */
export const DATA_CORTE = "2026-12-14";
/** Início do uso em paralelo: venda no Lever a partir daqui pode ser a mesma registrada no ClickMassa. */
export const INICIO_TRANSICAO = "2026-12-07";
const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

export interface ResumoCrm {
  /** leads que só existem no ClickMassa, criados a partir do corte */ novos: number;
  /** idem, criados antes do corte (uso em paralelo) */ transicao: number;
  /** leads do Lever cuja fase passou a vir do ClickMassa */ atualizados: number;
  /** cards criados no Lever depois do corte: fora da conta (duplicados não entram aqui) */ leverAposCorte: number;
}

/** Fase do Lever equivalente à do ClickMassa. "Novos leads" e fases sem par entram como fases próprias. */
function faseEquivalente(n: Negocio, etapas: Etapa[]): Etapa {
  if (n.resultado === "ganho") { const e = etapas.find((x) => normText(x.titulo) === "convertidos"); if (e) return e; }
  if (n.resultado === "perdido") { const e = etapas.find((x) => normText(x.titulo) === "nao leads"); if (e) return e; }
  const t = normText(n.fase), tipo = classificarEtapa(n.fase);
  const par = etapas.find((e) => normText(e.titulo) === t)
    ?? (t === "em contato" ? etapas.find((e) => normText(e.titulo) === "contato") : undefined)
    ?? (tipo === "agendado" || tipo === "faltou" || tipo === "negociacao" ? etapas.find((e) => e.tipo === tipo) : undefined);
  if (par) return par;
  const nova: Etapa = { id: `cm:${t}`, titulo: n.fase, posicao: -1, final: false, tipo, venda: false, compareceu: false };
  etapas.unshift(nova);
  return nova;
}

/**
 * Junta Lever e ClickMassa sem contar ninguém duas vezes:
 *  - pessoa com card no Lever criado antes do corte continua sendo o mesmo lead; se avançou no ClickMassa, a fase passa a ser a de lá;
 *  - se esse card já era uma venda antiga, o negócio que avançou no ClickMassa é uma nova oportunidade (a venda antiga é preservada);
 *  - quem não está no Lever entra como lead do ClickMassa.
 */
export function unirCrm(painelLever: Painel, lever: Lead[], negocios: Negocio[]): { painel: Painel; leads: Lead[]; resumo: ResumoCrm } {
  const painel: Painel = { ...painelLever, etapas: [...painelLever.etapas], etiquetas: { ...painelLever.etiquetas } };
  const original = new Map(lever.filter((l) => l.criadoEm < DATA_CORTE).map((l) => [l.id, l]));
  const base = new Map(original);
  const resumo: ResumoCrm = { novos: 0, transicao: 0, atualizados: 0, leverAposCorte: lever.filter((l) => l.criadoEm >= DATA_CORTE && l.etapaTipo !== "excluido").length };

  // mesma pessoa com mais de um negócio: todas as vendas contam; sem venda, vale o negócio mais recente
  const porContato = new Map<string, Negocio[]>();
  for (const n of negocios) porContato.set(n.contatoId, [...(porContato.get(n.contatoId) ?? []), n]);
  const validos = [...porContato.values()].flatMap((ns) => {
    const ganhos = ns.filter((n) => n.resultado === "ganho");
    return ganhos.length ? ganhos : [ns.reduce((a, b) => (b.criadoEm > a.criadoEm ? b : a))];
  });

  const novos: Lead[] = [], jaAtualizados = new Set<string>();
  for (const n of validos) {
    const etapa = faseEquivalente(n, painel.etapas);
    const tipoAberto = classificarEtapa(n.fase);
    const movimento = tsToIso(n.movimentadoEm), vendido = n.resultado === "ganho";
    const doClickmassa = {
      etapaId: etapa.id, etapa: etapa.titulo, etapaTipo: etapa.tipo, convertido: vendido, compareceu: vendido || tipoAberto === "negociacao",
      atualizadoEm: movimento, mesFechamento: vendido ? MESES[Number(movimento.slice(5, 7)) - 1] : "",
    };
    const responsavel = canonicalResponsavel(n.responsavel), unidade = normalizeUnit(n.unidade), dataAvaliacao = looseToIso(n.dataAvaliacao);
    const cards = n.cardsLever.map((id) => original.get(id)).filter((l): l is Lead => !!l);
    const card = cards.filter((l) => l.etapaTipo !== "excluido").sort((a, b) => b.atualizadoEm.localeCompare(a.atualizadoEm))[0];
    const avancou = n.resultado !== "aberto" || tipoAberto === "agendado" || tipoAberto === "faltou" || tipoAberto === "negociacao";

    if (cards.length && !card) { if (!avancou) continue; } // só há card duplicado: a pessoa já foi contada no card original
    if (card) {
      if (!avancou) continue; // já contada no Lever, sem novidade de fase
      const vendaAntiga = card.convertido && card.atualizadoEm < INICIO_TRANSICAO;
      if (card.convertido && (!vendaAntiga || n.resultado === "perdido")) continue; // mesma venda, ou cliente que só voltou a falar
      if (!card.convertido && !jaAtualizados.has(card.id)) {
        base.set(card.id, {
          ...card, ...doClickmassa, valor: vendido ? n.valor : card.valor,
          responsavel: responsavel !== "Sem responsável" ? responsavel : card.responsavel,
          unidade: unidade ?? card.unidade, dataAvaliacao: dataAvaliacao || card.dataAvaliacao,
        });
        jaAtualizados.add(card.id); resumo.atualizados++;
        continue;
      }
      if (!card.convertido && !vendido) continue; // o card já foi atualizado; só outra venda conta à parte
    }
    for (const e of n.etiquetas) if (!Object.values(painel.etiquetas).some((x) => normText(x) === normText(e))) painel.etiquetas[`cm:${normText(e)}`] = e;
    const criadoEm = tsToIso(n.criadoEm);
    if (criadoEm >= DATA_CORTE) resumo.novos++; else resumo.transicao++;
    novos.push({
      id: n.id, codigo: n.codigo, titulo: n.nome || "Sem nome", area: painel.area, fonte: "clickmassa", criadoEm, ...doClickmassa,
      valor: n.valor, responsavel, unidade, dataAvaliacao, interesse: "", potencial: "", contatoIds: [n.contatoId], etiquetas: n.etiquetas,
    });
  }
  return { painel, leads: [...base.values(), ...novos], resumo };
}
