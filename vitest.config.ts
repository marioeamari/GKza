import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config'

// Configuração isolada de testes: roda a suíte de unidade (src/**) e a suíte
// de hooks do servidor (pocketbase/tests/**) sem tocar no vite.config.ts da
// plataforma. Os testes de hooks usam UM PocketBase de teste sobe no
// globalSetup (pocketbase/tests/globalSetup.ts) e os arquivos rodam sem
// paralelismo para compartilhar o mesmo servidor.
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
      hookTimeout: 120000,
      globalSetup: ['pocketbase/tests/globalSetup.ts'],
      setupFiles: ['src/test/setup.ts'],
      fileParallelism: false,
    },
  }),
  viteConfig({ mode: 'test', command: 'serve', isSsrBuild: false, isPreview: false }),
)
