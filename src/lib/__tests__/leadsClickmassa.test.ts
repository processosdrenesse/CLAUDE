import test from "node:test";
import assert from "node:assert/strict";
import { FECHAMENTO_MANUAL, RESPONSAVEL_MANUAL, indiceLever, montarNegocios, type DealCM, type Negocio } from "../../../server/leadsClickmassa/regras";
import { lerFunil } from "../../../server/leadsClickmassa/coleta";
import { unirCrm } from "../../domain/crmUnificado";
import { normalizeCard, normalizePanel } from "../../services/lever/normalize";
import { kpisFunil, qualidade, taxaConversao, emptyLeadFilters } from "../../domain/funil";

// dados fictícios
const painel = normalizePanel("sdr", { id: "p", title: "SDRs", tags: [], steps: ["Contato", "Sem Resposta", "Pré-AV", "Falhou AV", "Negociação", "Não Leads", "Convertidos", "Duplicados para excluir"].map((title, position) => ({ id: title, title, position })) });
const card = (id: string, stepId: string, o: Record<string, unknown> = {}) => normalizeCard({ id, key: `SDRS-${id}`, title: `Pessoa ${id}`, stepId, createdAt: "2026-11-10T15:00:00Z", updatedAt: "2026-11-20T15:00:00Z", contactIds: [], tagIds: [], customFields: {}, ...o }, painel, new Map());
const neg = (id: string, o: Partial<Negocio> = {}): Negocio => ({ id, codigo: `CM-${id}`, contatoId: `c${id}`, nome: `Pessoa ${id}`, criadoEm: "2026-12-15T15:00:00Z", movimentadoEm: "2026-12-15T16:00:00Z", fase: "Novos leads", resultado: "aberto", valor: 0, responsavel: "Sem responsável", unidade: "", dataAvaliacao: "", etiquetas: [], cardsLever: [], ...o });
const achar = (r: ReturnType<typeof unirCrm>, id: string) => r.leads.find((l) => l.id === id);

test("ClickMassa: quem já tem card no Lever não é contado de novo", () => {
  const r = unirCrm(painel, [card("1", "Contato")], [neg("a", { cardsLever: ["1"] })]);
  assert.deepEqual([r.leads.length, r.resumo.novos, achar(r, "1")?.etapa], [1, 0, "Contato"]);
});

test("ClickMassa: lead do Lever que avançou passa a ter a fase, o valor e a data do ClickMassa", () => {
  const r = unirCrm(painel, [card("1", "Contato")], [neg("a", { cardsLever: ["1"], resultado: "ganho", fase: "Em contato", valor: 1500, responsavel: "Juliane Hemilly Salvador Rodrigues", unidade: "LagoaNova", dataAvaliacao: "2026-12-15" })]);
  const l = achar(r, "1")!;
  assert.deepEqual([r.leads.length, l.etapa, l.convertido, l.compareceu, l.valor, l.responsavel, l.unidade, l.atualizadoEm, l.criadoEm, l.mesFechamento],
    [1, "Convertidos", true, true, 1500, "Julliane", "Lagoa Nova", "2026-12-15", "2026-11-10", "Dezembro"]);
});

test("ClickMassa: venda antiga do Lever é preservada e a nova conta à parte; a mesma venda nos dois não repete", () => {
  const ganho = neg("a", { cardsLever: ["1"], resultado: "ganho", valor: 900 });
  const antiga = unirCrm(painel, [card("1", "Convertidos", { monetaryAmount: 2000 })], [ganho]);
  assert.deepEqual(antiga.leads.map((l) => l.valor), [2000, 900]);
  const mesma = unirCrm(painel, [card("1", "Convertidos", { monetaryAmount: 900, updatedAt: "2026-12-15T18:00:00Z" })], [ganho]);
  assert.deepEqual(mesma.leads.map((l) => l.valor), [900]);
});

test("ClickMassa: data de corte, transição e cards do Lever depois do corte", () => {
  const depois = { createdAt: "2026-12-14T15:00:00Z" };
  const r = unirCrm(painel, [card("1", "Contato"), card("2", "Contato", depois), card("3", "Duplicados para excluir", depois)],
    [neg("a"), neg("b", { criadoEm: "2026-12-10T15:00:00Z" })]);
  assert.deepEqual([r.leads.map((l) => l.id), r.resumo], [["1", "a", "b"], { novos: 1, transicao: 1, atualizados: 0, leverAposCorte: 1 }]);
});

test("ClickMassa: pessoa com vários negócios conta uma vez, e toda venda conta", () => {
  const r = unirCrm(painel, [], [neg("a", { contatoId: "x" }), neg("b", { contatoId: "x", criadoEm: "2026-12-16T15:00:00Z", fase: "Agendados" })]);
  assert.deepEqual(r.leads.map((l) => [l.id, l.etapa]), [["b", "Pré-AV"]]);
  const v = unirCrm(painel, [card("1", "Contato")], [1, 2].map((i) => neg(`v${i}`, { contatoId: "y", cardsLever: ["1"], resultado: "ganho", valor: i * 100 })));
  assert.deepEqual(v.leads.map((l) => l.valor), [100, 200]);
});

test("ClickMassa: fases, comparecimento e conversão seguem a mesma regra do Lever", () => {
  const r = unirCrm(painel, [], [neg("a"), neg("b", { fase: "Falhou" }), neg("c", { fase: "Negociação" }), neg("d", { fase: "Agendados", resultado: "ganho", valor: 10 }), neg("e", { resultado: "perdido" })]);
  const k = kpisFunil(r.leads), t = taxaConversao(r.leads, emptyLeadFilters());
  assert.deepEqual([k.total, k.faltaram, k.negociacao, k.convertidos, k.perdidos, k.compareceram, t.convertidos, t.compareceram], [5, 1, 1, 1, 1, 2, 1, 2]);
  assert.equal(r.painel.etapas[0].titulo, "Novos leads");
  assert.equal(painel.etapas.length, 8); // o painel do Lever não é alterado
});

test("ClickMassa: campos que não existem lá não contam como falta de preenchimento", () => {
  const r = unirCrm(painel, [card("1", "Contato")], [neg("a")]);
  const c = qualidade(r.leads, "sdr").campos;
  assert.deepEqual(["potencial", "interesse", "unidade"].map((k) => c.find((x) => x.chave === k)!.total), [1, 1, 2]);
});

test("ClickMassa: ligação com o Lever por telefone; por nome só sem telefone, completo e único", () => {
  const f = indiceLever([{ id: "1", title: "Ana Silva", contactIds: ["k1"] }, { id: "2", title: "Bia Souza" }, { id: "3", title: "Bia Souza" }, { id: "4", title: "Carla" }], new Map([["k1", "99990001"]]));
  assert.deepEqual([f("99990001", "Outro Nome"), f("88880000", "Ana Silva"), f("", "ANA SILVA"), f("", "Bia Souza"), f("", "Carla")], [["1"], [], ["1"], [], []]);
});

test("ClickMassa: responsável = conversa, depois carteira; testes ficam fora; telefone não sai do servidor", () => {
  const deal = (id: string, o: Partial<DealCM> = {}): DealCM => ({ id, number: 1, status: "open", stageId: "s", createdAt: "2026-12-15T15:00:00Z", contact: { id: `c${id}`, name: "Ana" }, tags: [], ...o });
  const r = montarNegocios({
    deals: [deal("1"), deal("2"), deal("3"), deal("4", { tags: [{ name: "Teste IA" }] })], fases: new Map([["s", "Agendados"]]),
    contatos: new Map([["c1", { id: "c1", phoneNumber: "5584999990001", attributes: { carteira_sdr: "u2" } }], ["c2", { id: "c2", attributes: { carteira_sdr: "u2" } }]]),
    responsaveis: { 1: "u1" }, usuarios: new Map([["u1", "Uma"], ["u2", "Duas"]]), acharLever: () => [],
  });
  assert.deepEqual(r.map((n) => n.responsavel), ["Uma", "Duas", "Sem responsável"]);
  assert.ok(!JSON.stringify(r).includes("99990001"));
});

test("ClickMassa: fechamento corrigido à mão vale só para o negócio ganho da lista", () => {
  const id = Object.keys(FECHAMENTO_MANUAL)[0];
  const deal = (i: string, o: Partial<DealCM> = {}): DealCM => ({ id: i, number: 1, status: "won", stageId: "s", createdAt: "2026-12-18T11:26:09Z", wonAt: "2026-12-21T12:32:19Z", ...o });
  const r = montarNegocios({ deals: [deal(id), deal("outro")], fases: new Map(), contatos: new Map(), responsaveis: {}, usuarios: new Map(), acharLever: () => [] });
  assert.deepEqual(r.map((n) => n.movimentadoEm), [FECHAMENTO_MANUAL[id], "2026-12-21T12:32:19Z"]);
});

test("ClickMassa: responsável corrigido à mão vale só para o negócio da lista", () => {
  const id = Object.keys(RESPONSAVEL_MANUAL)[0];
  const deal = (i: string): DealCM => ({ id: i, number: 1, status: "won", stageId: "s", createdAt: "2026-12-21T16:08:22Z", contact: { id: `c${i}`, name: "Ana" } });
  const r = montarNegocios({ deals: [deal(id), deal("outro")], fases: new Map(), contatos: new Map(), responsaveis: {}, usuarios: new Map(), acharLever: () => [] });
  assert.deepEqual(r.map((n) => n.responsavel), [RESPONSAVEL_MANUAL[id], "Sem responsável"]);
});

test("ClickMassa: leitura página a página; quantidade que não fecha é erro, nunca número menor", async () => {
  const d = (i: number) => ({ id: `d${i}`, number: i, status: "open", stageId: "s", createdAt: "" });
  const tudo = Array.from({ length: 5 }, (_, i) => d(i));
  const api = (perde: boolean) => async (b: Record<string, any>) => b.cursor
    ? { columns: [{ stageId: "s", count: 5, items: perde ? tudo.slice(3, 4) : tudo.slice(3), nextCursor: null }], closed: [] }
    : { columns: [{ stageId: "s", count: 5, items: tudo.slice(0, 3), nextCursor: "p2" }], closed: [{ outcome: "won", count: 0, items: [], nextCursor: null }] };
  assert.equal((await lerFunil("p", api(false))).length, 5);
  await assert.rejects(lerFunil("p", api(true)), /incompleta/);
});
