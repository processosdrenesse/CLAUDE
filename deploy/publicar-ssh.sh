#!/bin/bash
# Comando forçado das chaves de publicação (authorized_keys do usuário "deploy").
# Cada chave fixa o ambiente ($1). O GitHub Actions só pode pedir duas coisas:
#   <commit>         publica o commit (segredos pelo stdin)
#   tarefa <nome>    roda uma tarefa da lista abaixo
# Instalado como /usr/local/sbin/drenesse-publicar-ssh (root:root 755) pelo setup-vps.sh.
set -euo pipefail
AMB="${1:-}"
PEDIDO="${SSH_ORIGINAL_COMMAND:-}"
[[ "$AMB" =~ ^(homologacao|producao)$ ]] || { echo "ambiente inválido" >&2; exit 2; }
if [[ "$PEDIDO" =~ ^[0-9a-f]{7,40}$ ]]; then
  exec sudo -n /usr/local/sbin/drenesse-publicar "$AMB" "$PEDIDO"
fi
if [[ "$PEDIDO" =~ ^tarefa\ (situacao|reiniciar|quadro-recalcular|lever-copiar|lever-conferir|lever-ativar|lever-desativar)$ ]]; then
  exec sudo -n /usr/local/sbin/drenesse-publicar "$AMB" tarefa "${BASH_REMATCH[1]}"
fi
echo "pedido inválido: informe o hash do commit ou 'tarefa <nome>'" >&2; exit 2
