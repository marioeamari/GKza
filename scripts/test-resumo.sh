#!/usr/bin/env bash
# Resumo da suíte de testes (atalho p/ scripts/test-resumo.cjs).
# Uso: bash scripts/test-resumo.sh   (ou chmod +x e ./scripts/test-resumo.sh)
set -euo pipefail
cd "$(dirname "$0")/.."
node scripts/test-resumo.cjs
