import { useQuery } from "@tanstack/react-query";
import { Notice } from "@/components/ui/primitives";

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

/** Páginas do CRM: diz de onde vêm os números enquanto a troca Lever → ClickMassa não termina. */
export function AvisoCrm() {
  const conectado = useClickmassa();
  return (
    <Notice tone="info">
      Desde 14/12/2026 o CRM é o ClickMassa{conectado ? ", já conectado a este painel" : ""}. Os números do CRM nesta página ainda vêm
      do Lever e não incluem os leads do ClickMassa.
    </Notice>
  );
}
