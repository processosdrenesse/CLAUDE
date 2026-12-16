import { useQuery } from "@tanstack/react-query";
import { Notice, SourceError } from "@/components/ui/primitives";
import { fmtInt } from "@/lib/format";
import type { AreaCrm } from "@/services/lever/api";

/** true só quando o servidor consultou o ClickMassa agora há pouco e ele respondeu. */
export function useClickmassa() {
  const q = useQuery({
    queryKey: ["clickmassa", "status"], staleTime: 5 * 60_000, retry: false,
    queryFn: async () => {
      const r = await fetch("/api/clickmassa/status");
      if (!r.ok) throw new Error(`status ${r.status}`);
      return (await r.json()) as { conectado: boolean; motivo?: string };
    },
  });
  return q.data?.conectado === true;
}

const n = (q: number, um: string, varios: string) => `${fmtInt(q)} ${q === 1 ? um : varios}`;

/** Páginas do CRM: diz de onde vêm os números enquanto a troca Lever → ClickMassa não termina. */
export function AvisoCrm({ area, nome }: { area?: AreaCrm; nome?: string }) {
  if (!area) return null;
  const pre = nome ? `${nome}: ` : "";
  if (area.erroCrm) return (
    <>
      <SourceError error={area.erroCrm} />
      <Notice tone="info">{pre}os leads do ClickMassa não estão nesta página agora. Ela mostra só os criados até 13/12/2026.</Notice>
    </>
  );
  if (!area.crm) return <Notice tone="info">{pre}este funil ainda vem só do Lever.</Notice>;
  const r = area.crm;
  return (
    <>
      <Notice tone="info">
        {pre || "Origem dos dados: "}leads até 13/12/2026 vêm do Lever; desde 14/12/2026, do ClickMassa ({n(r.novos, "lead novo", "leads novos")}
        {r.atualizados ? `, ${n(r.atualizados, "lead do Lever com a fase atualizada", "leads do Lever com a fase atualizada")}` : ""}
        {r.transicao ? ` e ${n(r.transicao, "lead anterior que só existe", "leads anteriores que só existem")} no ClickMassa` : ""}).
        {r.leverAposCorte ? ` ${n(r.leverAposCorte, "card criado no Lever depois dessa data não entra", "cards criados no Lever depois dessa data não entram")} na conta.` : ""}
      </Notice>
      {area.avisoCrm && <Notice tone="warn">{area.avisoCrm}</Notice>}
    </>
  );
}
