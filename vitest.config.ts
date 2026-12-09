import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config'

// Configuração isolada de testes: roda a suíte de unidade (src/**) e a suíte
// de hooks do servidor (pocketbase/tests/**) sem tocar no vite.config.ts da
// plataforma. Os testes de hooks precisam de um PocketBase de teste rodando em
// http://127.0.0.1:8090 (veja .github/workflows/testes.yml) — as suítes deles
// pulam sozinhas quando o servidor não está de pé.
//
// O alias '@' → './src' (e os demais resolve.alias, ex.: zod/v4/core) NÃO é
// redefinido aqui: é herdado do vite.config.ts via mergeConfig, para não haver
// valores duplicados que possam divergir. O export default do vite.config.ts é
// uma função (defineConfig(({ mode }) => ...)), então resolvemos com
// mode 'test' — nesse modo o plugin uidPlugin (development-only) nem entra na
// lista de plugins, e o plugin react é inofensivo para o vitest.
export default mergeConfig(
  defineConfig({
    test: {
      include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'pocketbase/tests/**/*.test.ts'],
      environment: 'node',
      testTimeout: 30000,
      hookTimeout: 30000,
    },
  }),
  viteConfig({ mode: 'test', command: 'serve', isSsrBuild: false, isPreview: false }),
)
