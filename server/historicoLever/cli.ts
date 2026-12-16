// Copia o histórico do Lever para uma pasta local e confere o resultado.
// Uso: npx tsx server/historicoLever/cli.ts <pasta>            (copia e confere)
//      npx tsx server/historicoLever/cli.ts --conferir <cópia> (só confere uma cópia existente)
//      npx tsx server/historicoLever/cli.ts --ativar <cópia>   (o painel passa a ler a cópia, sem republicar)
//      npx tsx server/historicoLever/cli.ts --desativar        (volta a ler a API do Lever)
import { env } from "../env.ts";
import { Limiter, requestJson } from "../http.ts";
import { conferir, copiar, validarDestino, type Ler } from "./copia.ts";
import { ativar, BASE, desativar } from "./leitura.ts";
import fs from "node:fs";

const args = process.argv.slice(2);
const opcao = args[0]?.startsWith("--") ? args[0] : "";
const alvo = opcao ? args[1] : args[0];
if (!["", "--conferir", "--ativar", "--desativar"].includes(opcao)) { console.error(`Opção desconhecida: ${opcao}`); process.exit(2); }
if (!alvo && opcao !== "--desativar") { console.error("Informe a pasta de destino."); process.exit(2); }

const mostrar = (p: string[]) => {
  if (!p.length) return console.log("CONFERIDO: todos os arquivos abrem e os totais fecham.");
  console.error(`PROBLEMAS:\n${p.map((x) => `- ${x}`).join("\n")}`);
  process.exitCode = 1;
};

/** Ativar e desativar valem para o painel da pasta atual; fora dela, o comando não teria efeito nenhum. */
function noPainel() {
  if (fs.existsSync("server/historicoLever/cli.ts")) return;
  console.error(`${process.cwd()} não é a pasta de um painel. Entre na pasta do ambiente e rode de novo.`);
  process.exit(2);
}

if (opcao === "--conferir") mostrar(await conferir(alvo));
else if (opcao === "--ativar") { noPainel(); console.log(`O painel em ${process.cwd()} passa a ler a cópia ${await ativar(alvo)}.`); }
else if (opcao === "--desativar") {
  noPainel();
  if (await desativar()) console.log(`O painel em ${process.cwd()} volta a ler a API do Lever.`);
  else { console.error(`Nenhuma cópia ativa em ${BASE()}. Nada mudou.`); process.exitCode = 1; }
}
else {
  // O limite do Lever é 1.000 chamadas a cada 5 min por conta, dividido com o painel e os fluxos do n8n.
  // 600 ms entre chamadas usa no máximo metade.
  const limiter = new Limiter(600);
  const ler: Ler = ({ caminho, params, corpo }) => {
    const qs = new URLSearchParams(Object.entries(params ?? {}).map(([k, v]) => [k, String(v)]));
    return requestJson(`${env.LEVER_API_URL}/${caminho}${qs.size ? `?${qs}` : ""}`, {
      source: "lever", limiter, headers: { Authorization: `Bearer ${env.LEVER_API_TOKEN}` }, method: corpo ? "POST" : "GET", body: corpo,
    });
  };
  const r = await copiar({ ler, destino: validarDestino(alvo, process.cwd()), log: (s) => console.log(s), pausaMs: 10_000 });
  if (r.manifesto.avisos.length) console.log(`AVISOS:\n${r.manifesto.avisos.map((x) => `- ${x}`).join("\n")}`);
  console.log(`Cópia em ${r.pasta}`);
  mostrar(await conferir(r.pasta));
}
