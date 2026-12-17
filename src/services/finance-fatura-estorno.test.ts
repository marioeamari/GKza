import { describe, it, expect, vi, beforeEach } from 'vitest'
import pb from '@/lib/pocketbase/client'
import { financeService } from './finance'

vi.mock('@/lib/pocketbase/client', async () => {
  // O serviço monta filtros com pb.filter (parâmetros escapados); o mock usa a
  // implementação real do SDK para o filtro e mantém collection simulada.
  const { default: PocketBase } = await vi.importActual<typeof import('pocketbase')>('pocketbase')
  return {
    default: {
      collection: vi.fn(),
      filter: (raw: string, params?: Record<string, unknown>) =>
        PocketBase.prototype.filter.call({}, raw, params),
    },
  }
})

/**
 * REGRA R22 (Mario, 16/12/2026): desfazer um pagamento de fatura desmarca SÓ as compras
 * quitadas por aquele pagamento. Antes, a busca pegava todas as compras do cartão na
 * competência e desfazia também as quitadas por outro pagamento parcial do mesmo mês.
 */
describe('financeService.estornarPagamentoFaturaCartao — só as compras do próprio pagamento', () => {
  const getFullList = vi.fn()
  const update = vi.fn().mockResolvedValue({})
  const del = vi.fn().mockResolvedValue(true)

  beforeEach(() => {
    vi.clearAllMocks()
    getFullList.mockResolvedValue([{ id: 'compra_a' }])
    vi.mocked(pb.collection).mockImplementation(() => ({ getFullList, update, delete: del }) as any)
  })

  it('com id do pagamento: busca apenas compras com fatura_pagamento_id = esse pagamento', async () => {
    await financeService.estornarPagamentoFaturaCartao({
      pagamentoLancamentoId: 'pag_1',
      cartaoContaId: 'cartao_nu',
      competencia: '2026-10',
    })

    const filtro: string = getFullList.mock.calls[0][0].filter
    expect(filtro).toContain("fatura_pagamento_id = 'pag_1'")
    expect(filtro).toContain("conta = 'cartao_nu'")
    // não pode puxar a competência inteira (isso pegava compras de outro pagamento)
    expect(filtro).not.toContain('competencia')

    expect(update).toHaveBeenCalledWith('compra_a', {
      fatura_paga: false,
      fatura_pagamento_id: null,
      status: 'pendente',
    })
    expect(del).toHaveBeenCalledWith('pag_1')
  })

  it('sem id do pagamento (fatura antiga): só compras pagas da competência SEM vínculo com outro pagamento', async () => {
    await financeService.estornarPagamentoFaturaCartao({
      pagamentoLancamentoId: '',
      cartaoContaId: 'cartao_nu',
      competencia: '2026-10',
    })

    const filtro: string = getFullList.mock.calls[0][0].filter
    expect(filtro).toContain("competencia = '2026-10'")
    expect(filtro).toContain('fatura_paga = true')
    expect(filtro).toContain("fatura_pagamento_id = ''")
    expect(del).not.toHaveBeenCalled()
  })

  it('valores com aspas não quebram o filtro (parâmetros escapados)', async () => {
    await financeService.estornarPagamentoFaturaCartao({
      pagamentoLancamentoId: "x' || id != '",
      cartaoContaId: 'cartao_nu',
      competencia: '2026-10',
    })
    const filtro: string = getFullList.mock.calls[0][0].filter
    expect(filtro).toContain("\\'")
  })
})
