import { describe, expect, it } from 'vitest'

const BASE = `http://127.0.0.1:${process.env.PB_TEST_PORT || '8090'}`
const cache = async (caminho: string) =>
  (await fetch(BASE + caminho)).headers.get('cache-control') ?? ''

describe('cache das páginas', () => {
  it('páginas são sempre conferidas com o servidor', async () => {
    expect(await cache('/')).toContain('no-cache')
    expect(await cache('/despesas')).toContain('no-cache')
  })

  it('API e arquivos com versão no nome não são afetados', async () => {
    expect(await cache('/api/health')).not.toContain('no-cache')
    expect(await cache('/assets/index-abc.js')).not.toContain('no-cache')
  })
})
