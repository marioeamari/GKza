import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config'

// Os testes rodam sempre no fuso de São Paulo, o mesmo dos navegadores que
// usam o sistema. Sem isso, testes com datas passam numa máquina em UTC-3 e
// falham no GitHub (UTC). Definido aqui, antes de os workers subirem.
process.env.TZ = 'America/Sao_Paulo'

// Testes de servidor (hooks do PocketBase). O globalSetup sobe UM PocketBase
// de teste a partir do retrato pocketbase/tests/pb_schema.json e os arquivos
// rodam em sequência para compartilhar o mesmo servidor.
// Uso: npx vitest run --config vitest.servidor.config.ts
export default mergeConfig(
  defineConfig({
    test: {
      include: ['pocketbase/tests/**/*.test.ts'],
      environment: 'node',
      testTimeout: 30000,
      hookTimeout: 120000,
      globalSetup: ['pocketbase/tests/globalSetup.ts'],
      fileParallelism: false,
    },
  }),
  viteConfig({ mode: 'test', command: 'serve', isSsrBuild: false, isPreview: false }),
)
