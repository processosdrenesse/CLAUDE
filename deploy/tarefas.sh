#!/bin/bash
# Tarefas do servidor pedidas pelo GitHub (Actions → Servidor). Roda como o usuário do painel, na pasta do ambiente.
# O registro do GitHub é PÚBLICO: aqui só sai "concluída/falhou" e o motivo geral. O detalhe fica em .cache/tarefas.
set -euo pipefail
umask 077
TAREFA="${1:-}"
COPIAS=.cache/historico-lever
TSX="${TSX:-node_modules/.bin/tsx}"

ultima_copia() { find "$COPIAS" -mindepth 1 -maxdepth 1 -type d -name '20*' ! -name '*.parcial' 2>/dev/null | sort | tail -n 1 || true; }

rodar() { # rodar <descrição> <comando...>
  local desc="$1"; shift
  mkdir -p .cache/tarefas
  local log=".cache/tarefas/$(date +%Y-%m-%dT%H%M%S)-$TAREFA.log"
  if "$@" > "$log" 2>&1; then echo "✅ $desc: concluída"; return 0; fi
  local motivo="erro não previsto"
  if grep -q "NÃO FECHOU\|não fechou" "$log"; then motivo="os totais não fecharam com o Lever"
  elif grep -qi "não configurada" "$log"; then motivo="falta uma chave no servidor"
  elif grep -qiE "\b(401|403)\b|unauthorized|forbidden" "$log"; then motivo="uma chave foi recusada (vencida?)"
  elif grep -qi "corrompido" "$log"; then motivo="arquivo da cópia corrompido"
  elif grep -qiE "fetch failed|timeout|ECONN|\b(429|50[0-9])\b" "$log"; then motivo="Belle ou Lever não respondeu"; fi
  echo "❌ $desc: falhou ($motivo). Detalhe no servidor: $log"; return 1
}

copia_ou_sair() { COPIA=$(ultima_copia); [ -n "$COPIA" ] || { echo "❌ Ainda não há cópia do Lever neste ambiente"; exit 1; }; }

case "$TAREFA" in
  situacao)
    echo "- Versão: $(git rev-parse --short=7 HEAD)"
    Q=.cache/avaliacao-cabine/resultado.json
    if [ -f "$Q" ]; then echo "- Quadro Avaliação × Cabine: atualizado em $(TZ=America/Fortaleza date -r "$Q" '+%d/%m/%Y às %H:%M')"; else echo "- Quadro Avaliação × Cabine: ainda não calculado"; fi
    SERVICO="drenesse-quadro@${APP_AMBIENTE:-}.service"
    case "$(systemctl is-active "$SERVICO" 2>/dev/null || true)" in
      activating|active) echo "- Atualização do quadro: em andamento" ;;
      failed) echo "- Atualização do quadro: ❌ a última falhou" ;;
      *) echo "- Atualização do quadro: parada (roda todo dia de manhã)" ;;
    esac
    U=$(ultima_copia)
    if [ -n "$U" ]; then echo "- Última cópia do Lever: $(basename "$U")"; else echo "- Última cópia do Lever: nenhuma"; fi
    if [ -f "$COPIAS/ATIVA" ]; then echo "- Painel lê: a cópia do Lever"; else echo "- Painel lê: o Lever ao vivo"; fi
    echo "- Disco usado: $(df -P . | awk 'NR==2{print $5}')" ;;
  quadro-recalcular) rodar "Recálculo do quadro" "$TSX" server/avaliacaoCabine/cli.ts --recalcular ;;
  lever-copiar) rodar "Cópia do Lever" "$TSX" server/historicoLever/cli.ts "$COPIAS" ;;
  lever-conferir) copia_ou_sair; rodar "Conferência da cópia" "$TSX" server/historicoLever/cli.ts --conferir "$COPIA" ;;
  lever-ativar) copia_ou_sair; rodar "Ativação da cópia" "$TSX" server/historicoLever/cli.ts --ativar "$COPIA" ;;
  lever-desativar)
    [ -f "$COPIAS/ATIVA" ] || { echo "✅ O painel já lê o Lever ao vivo; nada a mudar"; exit 0; }
    rodar "Volta ao Lever ao vivo" "$TSX" server/historicoLever/cli.ts --desativar ;;
  *) echo "tarefa desconhecida" >&2; exit 2 ;;
esac
