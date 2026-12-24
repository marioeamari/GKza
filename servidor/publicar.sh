#!/bin/bash
# Monta a pasta que o servidor baixa (branch claude/publicado). Uso: publicar.sh DESTINO
set -euo pipefail
cd "$(dirname "$0")/.."; D=$1
VITE_POCKETBASE_URL=${VITE_POCKETBASE_URL:-https://gkza.kzamari.com.br} npx vite build --outDir "$D/site" --emptyOutDir
rm -rf "$D/hooks" "$D/servidor" "$D/migrations"; mkdir -p "$D/hooks" "$D/migrations"; cp -r servidor "$D/"
touch "$D/migrations/.gitkeep"
# O PocketBase oficial só carrega hooks terminados em .pb.js.
for f in pocketbase/hooks/*.js; do
  n=$(basename "$f")
  grep -qE '\b(routerAdd|cronAdd|onBootstrap|onServe|onRecord\w*|onMail\w*|onCollection\w*|onFile\w*|onSettings\w*)\s*\(' "$f" && n="${n%.js}.pb.js"
  cp "$f" "$D/hooks/$n"
done
