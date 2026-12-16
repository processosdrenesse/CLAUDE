#!/bin/bash
# Testa, sem servidor, o que o GitHub pode pedir ao VPS: só commit ou tarefa da lista passam, e nada sensível aparece no registro.
set -uo pipefail
RAIZ=$(cd "$(dirname "$0")/../.." && pwd); T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
FALHAS=0; LINHAS=""
ver() { if [ "$2" = "$3" ]; then LINHAS+="- ✅ $1"$'\n'; else LINHAS+="- ❌ $1"$'\n'; FALHAS=$((FALHAS+1)); echo "   esperado: [$3] veio: [$2]" >&2; fi; }

mkdir "$T/bin"; printf '#!/bin/bash\necho "EXECUTOU $*"\n' > "$T/bin/sudo"; chmod +x "$T/bin/sudo"
pedir() { PATH="$T/bin:$PATH" SSH_ORIGINAL_COMMAND="$2" bash "$RAIZ/deploy/publicar-ssh.sh" "$1" 2>/dev/null || echo recusado; }
P=/usr/local/sbin/drenesse-publicar
ver "Publicar um commit é aceito" "$(pedir producao 35bbe38)" "EXECUTOU -n $P producao 35bbe38"
ver "Tarefa da lista é aceita" "$(pedir homologacao 'tarefa lever-copiar')" "EXECUTOU -n $P homologacao tarefa lever-copiar"
R=""; for x in '' 'ls' 'tarefa' 'tarefa apagar' 'tarefa situacao; id' 'tarefa situacao && id' $'tarefa situacao\nid' '35bbe38; id' '--help'; do R+="$(pedir producao "$x") "; done
ver "Qualquer outro comando é recusado" "$R" "$(printf 'recusado %.0s' {1..9})"

mkdir -p "$T/app"; cd "$T/app" || exit 1
printf '#!/bin/bash\necho "Contatos: 54321 de 54321 Maria"; echo "$*" > chamado; [ -z "${FALHAR:-}" ] || { echo "Lever: $FALHAR"; exit 1; }\n' > tsx; chmod +x tsx
tarefa() { TSX=./tsx bash "$RAIZ/deploy/tarefas.sh" "$1" 2>&1; }
ver "Sem cópia do Lever, ativar é recusado" "$(tarefa lever-ativar)" "❌ Ainda não há cópia do Lever neste ambiente"
mkdir -p .cache/historico-lever/{2026-12-15T100000,2026-12-23T100000,2026-12-24T100000.parcial}
ver "O registro mostra só o resultado, sem números nem nomes" "$(tarefa lever-ativar)" "✅ Ativação da cópia: concluída"
ver "Ativa a cópia completa mais recente" "$(cat chamado)" "server/historicoLever/cli.ts --ativar .cache/historico-lever/2026-12-23T100000"
ver "Desativar sem cópia ativa não finge que mudou" "$(tarefa lever-desativar)" "✅ O painel já lê o Lever ao vivo; nada a mudar"
S=$(FALHAR="403 Maria" tarefa lever-copiar); C=$?
ver "Falha aparece como falha, com o motivo geral" "$C $(sed 's/ Detalhe.*//' <<<"$S")" "1 ❌ Cópia do Lever: falhou (uma chave foi recusada (vencida?))."

TEXTO="## Servidor: $([ $FALHAS = 0 ] && echo '✅ tudo certo' || echo "❌ $FALHAS falharam")"$'\n'"$LINHAS"
echo "$TEXTO"; [ -z "${GITHUB_STEP_SUMMARY:-}" ] || echo "$TEXTO" >> "$GITHUB_STEP_SUMMARY"
[ $FALHAS = 0 ]
