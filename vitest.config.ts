import { defineConfig } from 'vitest/config'

// Configuração isolada de testes: roda a suíte de unidade (src/**) e a suíte
// de hooks do servidor (pocketbase/tests/**) sem tocar no vite.config.ts da
// plataforma. Os testes de hooks precisam de um PocketBase de teste rodando em
// http://127.0.0.1:8090 (veja .github/workflows/testes.yml) — as suítes deles
// pulam sozinhas quando o servidor não está de pé.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'pocketbase/tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30000,
    hookTimeout: 30000,
  },
})
