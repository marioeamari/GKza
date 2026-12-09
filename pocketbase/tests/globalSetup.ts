// Global setup do vitest para os testes de servidor: sobe UM PocketBase de
// teste antes de todos os arquivos (sem corrida de download do binário) e o
// desliga ao final. Os arquivos recebem a URL e o token pelo ambiente.
//
// PB_TEST_OBRIGATORIO=1 (CI): servidor fora do ar é falha (throw).
// Sem a variável (uso local): a falha também é erro — não há skip silencioso.

import { iniciarServidor } from './setup'

export default async function globalSetup(): Promise<() => void> {
  const servidor = await iniciarServidor()
  process.env.PB_TEST_BASE_URL = servidor.baseUrl
  process.env.PB_TEST_SUPER_TOKEN = servidor.superToken
  return () => {
    servidor.parar()
    delete process.env.PB_TEST_BASE_URL
    delete process.env.PB_TEST_SUPER_TOKEN
  }
}
