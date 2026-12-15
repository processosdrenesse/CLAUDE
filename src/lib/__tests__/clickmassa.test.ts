import test from "node:test";
import assert from "node:assert/strict";
import { testar } from "../../../server/clickmassa.ts";

const resposta = (status: number, corpo: unknown) => (async () => new Response(JSON.stringify(corpo), { status })) as typeof fetch;

test("ClickMassa: conectado só quando a API devolve os funis", async () => {
  assert.deepEqual(await testar("x", resposta(200, { groups: [{ id: "g1" }] })), { conectado: true });
  assert.equal((await testar("x", resposta(200, { groups: [] }))).conectado, false);
  assert.equal((await testar("x", resposta(200, {}))).conectado, false);
});

test("ClickMassa: sem chave, chave vencida ou fora do ar nunca aparece como conectado", async () => {
  assert.match((await testar("", resposta(200, { groups: [{}] }))).motivo!, /não configurada/);
  assert.match((await testar("x", resposta(401, {}))).motivo!, /inválida ou vencida/);
  assert.equal((await testar("x", resposta(500, {}))).conectado, false);
  assert.equal((await testar("x", (async () => { throw new Error("rede"); }) as typeof fetch)).conectado, false);
});
