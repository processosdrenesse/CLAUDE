// Transforma o resultado dos testes em uma lista legível no resumo do GitHub.
import path from "node:path";
const AREAS = {
  "domain.test.ts": "Agendamentos, funil e faturamento", "avaliacaoCabine.test.ts": "Quadro Avaliação × Cabine SDR",
  "historicoLever.test.ts": "Cópia do histórico do Lever", "clickmassa.test.ts": "Conexão com o ClickMassa",
};
export default async function* (eventos) {
  const areas = new Map(); let ok = 0, falhas = 0;
  for await (const { type, data } of eventos) {
    if ((type !== "test:pass" && type !== "test:fail") || data.nesting > 0) continue;
    const passou = type === "test:pass"; passou ? ok++ : falhas++;
    const arq = path.basename(data.file ?? ""), area = AREAS[arq] ?? (arq || "Outros");
    const texto = String(data.name).replace(/[|<>]/g, " ");
    areas.set(area, [...(areas.get(area) ?? []), `- ${passou ? "✅" : "❌"} ${texto}`]);
  }
  yield `## Regras de negócio: ${falhas ? `❌ ${falhas} falharam` : "✅ todas passaram"} (${ok} de ${ok + falhas})\n`;
  for (const [a, l] of areas) yield `\n### ${a}\n${l.join("\n")}\n`;
}
