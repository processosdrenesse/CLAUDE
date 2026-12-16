// Liga o painel compilado com senha e chaves de mentira e confere o básico, sem falar com Belle, Lever ou ClickMassa.
import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";

const PORTA = 8799, URL_BASE = `http://127.0.0.1:${PORTA}`, SENHA = "senha-de-teste", CHAVE = "chave-de-mentira-123";
const FORA = "http://127.0.0.1:9"; // endereço que nunca responde
const srv = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], {
  stdio: ["ignore", "ignore", "inherit"],
  env: { ...process.env, PORT: String(PORTA), HOST: "127.0.0.1", DASHBOARD_PASSWORD: SENHA, APP_AMBIENTE: "teste", BELLE_API_TOKEN: CHAVE,
    LEVER_API_TOKEN: CHAVE, BELLE_BI_TOKEN: "", CLICKMASSA_API_TOKEN: "", BELLE_API_URL: FORA, LEVER_API_URL: FORA, BELLE_BI_URL: FORA },
});
const auth = { Authorization: `Basic ${Buffer.from(`teste:${SENHA}`).toString("base64")}` };
const errada = { Authorization: `Basic ${Buffer.from("teste:errada").toString("base64")}` };
const get = (p, headers = auth) => fetch(URL_BASE + p, { headers, signal: AbortSignal.timeout(60_000) });
const PAGINAS = ["/agendamentos", "/faturamento-comercial", "/funil/sdr", "/faturamento/reativacao", "/qualidade/social", "/parcerias"];

const conferencias = [
  ["O servidor liga", async () => (await get("/api/health", {})).status === 200],
  ["Sem senha, ninguém entra", async () => (await get("/", {})).status === 401 && (await get("/api/config", {})).status === 401],
  ["Senha errada é recusada", async () => (await get("/", errada)).status === 401],
  ["Com a senha, as páginas abrem", async () => {
    for (const p of PAGINAS) { const r = await get(p); if (r.status !== 200 || !(await r.text()).includes("<script")) return false; }
    return true;
  }],
  ["O diagnóstico não mostra chaves", async () => { const t = await (await get("/api/config")).text(); return !t.includes(CHAVE) && !t.includes(SENHA); }],
  ["Lever fora do ar aparece como erro, não como zero", async () => { const r = await get("/api/lever/panels"); return r.status >= 500 && (await r.json()).error === true; }],
  ["ClickMassa sem chave aparece como erro, não como zero", async () => { const r = await get("/api/clickmassa/leads/sdr"); return r.status >= 500 && (await r.json()).error === true; }],
  ["ClickMassa sem chave não aparece como conectado", async () => (await (await get("/api/clickmassa/status")).json()).conectado === false],
];

let falhas = 0; const linhas = [];
try {
  for (let i = 0; i < 60; i++) { try { await get("/api/health", {}); break; } catch { await new Promise((r) => setTimeout(r, 500)); } }
  for (const [nome, f] of conferencias) {
    const ok = await f().catch(() => false);
    if (!ok) falhas++;
    linhas.push(`- ${ok ? "✅" : "❌"} ${nome}`);
  }
} finally { srv.kill(); }
const texto = `## Painel funcionando: ${falhas ? `❌ ${falhas} falharam` : "✅ tudo certo"}\n${linhas.join("\n")}\n`;
console.log(texto);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, texto);
process.exit(falhas ? 1 : 0);
