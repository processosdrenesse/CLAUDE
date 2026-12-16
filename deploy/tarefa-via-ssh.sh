#!/bin/bash
# Roda no GitHub Actions: pede ao VPS uma tarefa da lista (deploy/publicar-ssh.sh). O ambiente é decidido pela chave usada.
#   uso: bash deploy/tarefa-via-ssh.sh <tarefa>
set -euo pipefail
TAREFA="${1:?informe a tarefa}"
for v in VPS_HOST VPS_USER VPS_KNOWN_HOSTS VPS_SSH_KEY; do
  [ -n "${!v:-}" ] || { echo "::error::Segredo $v não cadastrado no GitHub"; exit 1; }
done
D=$(mktemp -d); trap 'rm -rf "$D"' EXIT
printf '%s\n' "$VPS_SSH_KEY" | tr -d '\r' > "$D/chave"; chmod 600 "$D/chave"
printf '%s\n' "$VPS_KNOWN_HOSTS" | tr -d '\r' > "$D/known_hosts"
ssh -n -i "$D/chave" -p "${VPS_PORT:-22}" -o UserKnownHostsFile="$D/known_hosts" -o StrictHostKeyChecking=yes \
    -o BatchMode=yes -o ConnectTimeout=30 -o ConnectionAttempts=3 -o ServerAliveInterval=30 "$VPS_USER@$VPS_HOST" "tarefa $TAREFA"
