import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config'

// Os testes rodam sempre no fuso de São Paulo, o mesmo dos navegadores que
// usam o sistema. Sem isso, testes com datas passam numa máquina em UTC-3 e
// falham no GitHub (UTC). Definido aqui, antes de os workers subirem.
process.env.TZ = 'America/Sao_Paulo'

// Testes de unidade das telas e regras (src/**). NÃO sobe PocketBase: um
// problema no servidor de teste nunca impede estes testes de rodarem.
// Os testes de servidor (pocketbase/tests/**) têm configuração própria:
// vitest.servidor.config.ts (npx vitest run --config vitest.servidor.config.ts).
//
// O alias '@' → './src' é herdado do vite.config.ts via mergeConfig.
export default mergeConfig(
  defineConfig({
    test: {
      include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
      environment: 'node',
      testTimeout: 30000,
      setupFiles: ['src/test/setup.ts'],
    },
  }),
  viteConfig({ mode: 'test', command: 'serve', isSsrBuild: false, isPreview: false }),
)
