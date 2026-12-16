import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { conferir, copiar, lerTudo, validarDestino, type Ler, type Pagina } from "../../../server/historicoLever/copia.ts";
import { ativar, copiaAtiva, desativar } from "../../../server/historicoLever/leitura.ts";

const ids = (de: number, ate: number) => Array.from({ length: ate - de + 1 }, (_, i) => ({ id: `c${de + i}` }));
const paginar = (todos: { id: string }[], n: number, tam = 100): Pagina => ({
  items: todos.slice((n - 1) * tam, n * tam), totalItems: todos.length, totalPages: Math.ceil(todos.length / tam),
});

/** Lever fictício: um painel da empresa com 250 cards, um pessoal e 130 contatos. */
const leverFalso = (falhaCampos = 0): Ler => async ({ caminho, params, corpo }) => {
  if (caminho === "crm/v1/panel") return { items: [{ id: "p1", title: "SDRs", scope: "COMPANY" }, { id: "p2", title: "Pessoal", scope: "USER" }], totalItems: 2, totalPages: 1 };
  if (caminho === "crm/v1/panel/p1/custom-fields") { if (falhaCampos) throw Object.assign(new Error("falha"), { status: falhaCampos }); return [{ name: "Unidade" }]; }
  if (caminho === "crm/v1/panel/p1") return { id: "p1", incluido: params?.includeDetails };
  if (caminho === "core/v1/agent") return [{ id: "a1" }];
  if (caminho === "crm/v1/panel/card") { assert.equal(params?.panelId, "p1"); return paginar(ids(1, 250), Number(params?.pageNumber)); }
  if (caminho === "core/v1/contact/filter") return paginar(ids(1, 130), Number(corpo?.pageNumber));
  throw new Error(`rota inesperada ${caminho}`);
};
const temp = () => fs.mkdtemp(path.join(os.tmpdir(), "historico-"));

test("histórico do Lever: lê todas as páginas e confere o total", async () => {
  const r = await lerTudo(async (n) => paginar(ids(1, 250), n));
  assert.deepEqual([r.itens.length, r.total, r.completo], [250, 250, true]);
});

test("histórico do Lever: card criado durante a leitura não invalida a cópia", async () => {
  const r = await lerTudo(async (n) => (n === 1 ? paginar(ids(1, 250), 1) : paginar(ids(0, 250), n))); // entrou um no início
  assert.equal(r.completo, true);
});

test("histórico do Lever: página repetida é detectada e nunca passa como completa", async () => {
  let chamadas = 0;
  const r = await lerTudo(async () => { chamadas++; return paginar(ids(1, 250), 1); }); // API ignora a página
  assert.deepEqual([r.itens.length, r.completo, chamadas], [100, false, 9]);
});

test("histórico do Lever: grava, reabre e deixa de fora os painéis pessoais", async () => {
  const destino = await temp();
  const { pasta, manifesto } = await copiar({ ler: leverFalso(), destino });
  assert.equal(manifesto.completo, true);
  assert.deepEqual(manifesto.conjuntos.map((c) => [c.nome, c.registros]), [["Painéis", 1], ["Usuários", 1], ["Cards: SDRs", 250], ["Contatos", 130]]);
  assert.deepEqual(await conferir(pasta), []);
  assert.deepEqual((await fs.readdir(destino)).filter((x) => x.endsWith(".parcial")), []);
});

test("histórico do Lever: falha em um campo opcional vira aviso", async () => {
  const { manifesto } = await copiar({ ler: leverFalso(404), destino: await temp() });
  assert.equal(manifesto.avisos.length, 1);
  await assert.rejects(copiar({ ler: leverFalso(503), destino: await temp() })); // instabilidade não é "opcional"
});

test("histórico do Lever: erro da API interrompe e não deixa cópia com cara de pronta", async () => {
  const destino = await temp(), base = leverFalso();
  await assert.rejects(copiar({ destino, ler: async (p) => { if (p.caminho === "core/v1/contact/filter") throw new Error("503"); return base(p); } }));
  assert.ok((await fs.readdir(destino)).every((x) => x.endsWith(".parcial")));
});

test("histórico do Lever: arquivo corrompido ou ausente é apontado", async () => {
  const { pasta } = await copiar({ ler: leverFalso(), destino: await temp() });
  await fs.writeFile(path.join(pasta, "contatos.json.gz"), "x");
  await fs.rm(path.join(pasta, "cards-p1.json.gz"));
  assert.equal((await conferir(pasta)).length, 2);
});

test("histórico do Lever: recusa pasta sincronizada ou dentro do repositório", () => {
  const raiz = path.join(os.tmpdir(), "repo");
  assert.throws(() => validarDestino(path.join(raiz, "docs"), raiz), /repositório/);
  assert.throws(() => validarDestino(path.join(os.tmpdir(), "OneDrive", "x"), raiz), /sincronizada/);
  assert.ok(validarDestino(path.join(raiz, ".cache", "historico"), raiz));
  assert.ok(validarDestino(path.join(os.tmpdir(), "fora"), raiz));
});

test("histórico do Lever: painel só lê a cópia depois de ativada, e volta ao desativar", async () => {
  const { pasta } = await copiar({ ler: leverFalso(), destino: await temp(), agora: () => new Date("2026-12-23T18:30:00Z") });
  const base = await temp();
  assert.equal(await copiaAtiva(base), null);
  await ativar(pasta, base);
  const c = (await copiaAtiva(base))!;
  assert.deepEqual([(await c.cards("p1")).length, (await c.contatos()).length, (await c.usuarios()).length], [250, 130, 1]);
  assert.match(c.aviso, /23\/12\/2026 às 15:30/); // horário de Brasília
  assert.equal(await desativar(base), true);
  assert.equal(await copiaAtiva(base), null);
  assert.equal(await desativar(base), false); // não havia o que desativar
});

test("histórico do Lever: cópia danificada dá erro, nunca lista vazia", async () => {
  const { pasta } = await copiar({ ler: leverFalso(), destino: await temp() });
  const base = await temp(), nome = await ativar(pasta, base);
  await fs.writeFile(path.join(base, nome, "cards-p1.json.gz"), "x");
  await assert.rejects((await copiaAtiva(base))!.cards("p1"), /corrompido/);
  await assert.rejects((await copiaAtiva(base))!.cards("inexistente"), /não tem/);
  await fs.rm(path.join(base, nome), { recursive: true });
  await assert.rejects(copiaAtiva(base), /não encontrada/);
  await fs.writeFile(path.join(pasta, "contatos.json.gz"), "x");
  await assert.rejects(ativar(pasta, base), /nada foi ativado/);
});

test("histórico do Lever: card excluído durante a leitura faz ler de novo, sem perder ninguém", async () => {
  let n1 = 0;
  const r = await lerTudo(async (n) => { if (n === 1) n1++; return paginar(n1 === 1 && n === 1 ? ids(1, 250) : ids(2, 250), n); }); // c1 sai após a 1ª página
  assert.deepEqual([r.completo, r.itens.length, n1, r.itens.some((x) => x.id === "c101")], [true, 249, 2, true]);
});

test("histórico do Lever: página vazia no meio nunca passa como completa", async () => {
  const vazia: Pagina = { items: [], totalItems: 0, totalPages: 0 };
  assert.equal((await lerTudo(async (n) => (n === 2 ? vazia : paginar(ids(1, 250), n)))).completo, false);
  let falhou = false;
  const r = await lerTudo(async (n) => { if (n === 2 && !falhou) { falhou = true; return vazia; } return paginar(ids(1, 250), n); });
  assert.deepEqual([r.completo, r.itens.length], [true, 250]); // defeito passageiro: a segunda leitura resolve
});

test("histórico do Lever: lista que volta toda vazia não vira cópia completa", async () => {
  const base = leverFalso(), vazia: Pagina = { items: [], totalItems: 0, totalPages: 0 };
  const semContatos = await copiar({ destino: await temp(), ler: async (p) => (p.caminho === "core/v1/contact/filter" ? vazia : base(p)) });
  assert.equal(semContatos.manifesto.completo, false);
  const semCards = await copiar({ destino: await temp(), ler: async (p) => p.caminho === "crm/v1/panel/card" ? vazia
    : p.caminho === "crm/v1/panel/p1" ? { id: "p1", steps: [{ cardCount: 250 }] } : base(p) });
  assert.equal(semCards.manifesto.completo, false);
});

test("histórico do Lever: pasta com nome que o painel não lê é recusada antes de ativar", async () => {
  const { pasta } = await copiar({ ler: leverFalso(), destino: await temp() });
  const renomeada = path.join(path.dirname(pasta), "copia 23.12"), base = await temp();
  await fs.rename(pasta, renomeada);
  await assert.rejects(ativar(renomeada, base), /Nome de pasta inválido/);
  assert.equal(await copiaAtiva(base), null);
});
