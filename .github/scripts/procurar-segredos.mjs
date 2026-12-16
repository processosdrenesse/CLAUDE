// Barra chaves e senhas escritas no código (o repositório é público). Mostra só o arquivo e a linha, nunca o valor.
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";

const REGRAS = [
  ["chave privada", /-----BEGIN [A-Z ]*PRIVATE KEY-----\s*[A-Za-z0-9+/=]{40,}/],
  ["token JWT", /eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\./],
  ["token do GitHub", /\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/],
  ["valor de chave ou senha", /\b[A-Z_]*(TOKEN|PASSWORD|SECRET|SENHA)\s*=\s*["']?(?!\$|%s|<|process\.)[A-Za-z0-9+/_.-]{16,}/],
];
const achados = [];
for (const arq of execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0").filter(Boolean)) {
  if (/(^|\/)\.env(\.|$)/.test(arq) && !arq.endsWith(".env.example")) { achados.push(`${arq}: arquivo de chaves não pode ir para o repositório`); continue; }
  if (arq === "package-lock.json") continue;
  let t; try { t = readFileSync(arq, "utf8"); } catch { continue; }
  if (t.includes("\0")) continue;
  for (const [nome, re] of REGRAS) { const m = re.exec(t); if (m) achados.push(`${arq}:${t.slice(0, m.index).split("\n").length}: ${nome}`); }
}
const texto = achados.length ? `## ❌ Chave ou senha no código\n${achados.map((a) => `- ${a}`).join("\n")}\n` : "## ✅ Nenhuma senha ou chave no código\n";
console.log(texto);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, texto);
process.exit(achados.length ? 1 : 0);
