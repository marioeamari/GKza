import { describe, expect, it } from 'vitest'
import { can, rotaPermitida } from './permissions'

describe('perfil Orçamentos', () => {
  it('só abre as telas de orçamento', () => {
    for (const r of ['', '/novo', '/abc123', '/abc123/editar'])
      expect(rotaPermitida('orcamentos', `/precificacao/orcamentos${r}`)).toBe(true)
    for (const r of ['/', '/despesas', '/contas', '/precificacao', '/precificacao/canais', '/m'])
      expect(rotaPermitida('orcamentos', r)).toBe(false)
    expect(rotaPermitida('orcamentos', '/precificacao/orcamentosx')).toBe(false)
  })
  it('os outros perfis seguem abrindo tudo', () => {
    for (const p of ['admin', 'gestor', 'financeiro', 'visualizador'])
      expect(rotaPermitida(p, '/despesas')).toBe(true)
  })
  it('não ganha nenhuma permissão de gravação', () => {
    for (const a of [
      'writeFinance',
      'deleteFinance',
      'writeRegistry',
      'writeMarketplace',
      'manageUsers',
    ] as const)
      expect(can('orcamentos', a)).toBe(false)
  })
})
