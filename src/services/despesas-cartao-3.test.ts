import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { Conta, DespesaCompromisso } from '@/types/domain'
import { despesasService } from './despesas'
import { financeService } from './finance'
import pb from '@/lib/pocketbase/client'
import { ClientResponseError } from 'pocketbase'

vi.mock('@/lib/pocketbase/client', () => {
  return {
    default: {
      collection: vi.fn(),
    },
  }
})

describe('despesasService - gerarOcorrenciasParaCompromisso em cartão', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('R25 (16/12/2026): editar a data de compra NÃO recalcula ocorrência paga nem o lançamento vinculado', async () => {
    // Regra do Mario: toda ocorrência paga foi conferida antes de pagar — é definitiva.
    // Caso "Carne" (NuBank fech 16, venc 23): paga no ciclo 2026-09; o compromisso é editado
    // para 16/10. A ocorrência paga e o lançamento dela ficam exatamente como estavam.
    const mockContaCartaoNu: Conta = {
      id: 'sglo7dfsqvgfsni',
      collectionId: 'contas',
      collectionName: 'contas',
      created: '2026-01-01',
      updated: '2026-01-01',
      nome: 'NuBank Cred.',
      tipo: 'cartao',
      saldo_inicial: 0,
      cor: '#8A05BE',
      ativa: true,
      dia_fechamento: 16,
      dia_vencimento: 23,
    }

    const ocorrenciaPaga = {
      id: 'biguqh6vd2qppc0',
      compromisso: 'g4nyxs2v8v4i96g',
      competencia: '2026-09',
      data_vencimento: '2026-09-23T12:00:00.000Z',
      data_pagamento: '2026-09-17T12:00:00.000Z',
      valor_previsto: 87.49,
      valor_pago: 87.49,
      status: 'paga' as const,
      lancamento: 'zytolsrk7f2nd5b',
      numero_parcela: 0,
      total_parcelas: 0,
    }

    const lancamentoVinculado = {
      id: 'zytolsrk7f2nd5b',
      descricao: 'Carne',
      competencia: '2026-09',
      data: '2026-09-17 12:00:00.000Z',
      valor: 87.49,
      status: 'pago',
      tipo: 'despesa',
      conta: 'sglo7dfsqvgfsni',
    }

    const mockUpdateOcorrencia = vi.fn().mockResolvedValue({})
    const mockGetFullListOcorrencias = vi.fn().mockResolvedValue([ocorrenciaPaga])
    const mockGetOneConta = vi.fn().mockResolvedValue(mockContaCartaoNu)
    const mockGetOneLancamento = vi.fn().mockResolvedValue(lancamentoVinculado)
    const mockUpdateLancamento = vi.fn().mockResolvedValue({})

    vi.mocked(pb.collection).mockImplementation((name: string) => {
      if (name === 'contas') {
        return { getOne: mockGetOneConta } as any
      }
      if (name === 'despesas_ocorrencias') {
        return {
          getFullList: mockGetFullListOcorrencias,
          update: mockUpdateOcorrencia,
        } as any
      }
      if (name === 'lancamentos') {
        return {
          getOne: mockGetOneLancamento,
          update: mockUpdateLancamento,
        } as any
      }
      return {} as any
    })

    const compromissoEditado: DespesaCompromisso = {
      id: 'g4nyxs2v8v4i96g',
      collectionId: 'despesas_compromisso',
      collectionName: 'despesas_compromisso',
      created: '2026-10-06T01:34:35.000Z',
      updated: '2026-10-06T12:41:00.000Z',
      descricao: 'Carne',
      secao: 'cartoes_credito',
      regra_repeticao: 'avulso',
      modalidade_parcelamento: 'a_vista',
      valor_estimado: 87.49,
      data_inicio: '2026-10-16 00:00:00.000Z', // Data da compra alterada de 16/09 para 16/10
      conta_padrao: 'sglo7dfsqvgfsni',
      contexto_tipo: 'pessoal',
      ativo: true,
    }

    await despesasService.sincronizarOcorrenciasCompromisso(compromissoEditado)

    expect(mockUpdateOcorrencia).not.toHaveBeenCalled()
    expect(mockGetOneLancamento).not.toHaveBeenCalled()
    expect(mockUpdateLancamento).not.toHaveBeenCalled()
  })

  // Item 4 do quadro (corrigido em 16/12/2026). Antes: com hoje = 10/09/2026 e
  // competências pedidas ['2026-09'], o lote CRIAVA 2026-08 (mês passado) para os dois
  // compromissos e NÃO criava 2026-09 do comp_2 — a barreira "já existe neste mês"
  // olhava ocorrências de QUALQUER compromisso do cache.
  describe('gerarOcorrenciasParaCompromissosLote (item 4 do quadro)', () => {
    const montarMocks = (existentes: any[]) => {
      const mockCreate = vi
        .fn()
        .mockImplementation((payload) =>
          Promise.resolve({ id: `nova_${Math.random()}`, ...payload }),
        )
      const mockGetList = vi.fn().mockResolvedValue({ items: [], totalItems: 0 })
      const mockGetFullList = vi.fn().mockResolvedValue(existentes)
      vi.mocked(pb.collection).mockImplementation((name: string) => {
        if (name === 'despesas_ocorrencias') {
          return {
            getList: mockGetList,
            getFullList: mockGetFullList,
            create: mockCreate,
          } as any
        }
        return {
          getOne: vi.fn().mockRejectedValue(new Error('sem conta')),
        } as any
      })
      return { mockCreate, mockGetList, mockGetFullList }
    }
    const criadas = (mockCreate: ReturnType<typeof vi.fn>) =>
      mockCreate.mock.calls.map((c) => `${c[0].compromisso} ${c[0].competencia}`).sort()

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-09-10T12:00:00-03:00'))
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    const mensal = (id: string, dia: number): DespesaCompromisso =>
      ({
        id,
        descricao: id,
        regra_repeticao: 'mensal',
        modalidade_parcelamento: 'a_vista',
        data_inicio: '2026-08-01',
        dia_vencimento: dia,
        valor_estimado: 100,
        conta_padrao: null,
        contexto_tipo: 'pessoal',
        ativo: true,
      }) as unknown as DespesaCompromisso

    it('não cria mês passado e a ocorrência de OUTRO compromisso não bloqueia a deste', async () => {
      const { mockCreate, mockGetList, mockGetFullList } = montarMocks([
        {
          id: 'ex1',
          compromisso: 'comp_1',
          competencia: '2026-09',
          status: 'prevista',
        },
      ])

      await despesasService.gerarOcorrenciasParaCompromissosLote({
        compromissos: [mensal('comp_1', 10), mensal('comp_2', 15)],
        competencias: ['2026-09'],
        batchSize: 1,
        batchDelayMs: 0,
      })

      expect(mockGetFullList).toHaveBeenCalledTimes(1) // consulta única (sem N+1)
      expect(mockGetList).not.toHaveBeenCalled()
      const lista = criadas(mockCreate)
      expect(lista.some((c) => c.endsWith('2026-08'))).toBe(false) // nada no passado
      expect(lista).toContain('comp_2 2026-09') // não bloqueada pela do comp_1
      expect(lista).not.toContain('comp_1 2026-09') // sem duplicata
      expect(lista).toEqual([
        'comp_1 2026-10',
        'comp_1 2026-11',
        'comp_1 2026-12',
        'comp_2 2026-09',
        'comp_2 2026-10',
        'comp_2 2026-11',
        'comp_2 2026-12',
      ])
    })

    it('parcelado com parcelas passadas: o lote não recria as parcelas de meses anteriores', async () => {
      const { mockCreate } = montarMocks([
        {
          id: 'p3',
          compromisso: 'comp_parc',
          competencia: '2026-09',
          numero_parcela: 3,
          status: 'prevista',
        },
      ])
      const parcelado = {
        ...mensal('comp_parc', 5),
        modalidade_parcelamento: 'parcelado',
        total_parcelas: 4,
        parcela_inicial: 1,
        data_inicio: '2026-07-05',
      } as unknown as DespesaCompromisso

      await despesasService.gerarOcorrenciasParaCompromissosLote({
        compromissos: [parcelado],
        competencias: ['2026-09'],
        batchDelayMs: 0,
      })

      const lista = criadas(mockCreate)
      expect(lista.some((c) => c.endsWith('2026-07') || c.endsWith('2026-08'))).toBe(false)
      expect(lista).not.toContain('comp_parc 2026-09')
      expect(lista).toEqual(['comp_parc 2026-10'])
    })
  })
})

describe('financeService - pagarFaturaCartao idempotência de 404', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('quando um item do lote retorna 404 no update, ignora o erro, prossegue com os demais itens e conclui o pagamento com sucesso', async () => {
    const mockLancamentoPagamento = {
      id: 'pag_fat_123',
      descricao: 'Pagamento: Fatura Agosto — NuBank',
      valor: 500,
      tipo: 'despesa',
      status: 'pago',
    }

    const mockCreate = vi.fn().mockResolvedValue(mockLancamentoPagamento)

    const error404 = new ClientResponseError({
      status: 404,
      response: {
        message: "The requested resource wasn't found",
        code: 404,
        data: {},
      },
    })

    const mockUpdate = vi.fn().mockImplementation((id: string, _data: any) => {
      if (id === 'item_ja_excluido_404') {
        return Promise.reject(error404)
      }
      return Promise.resolve({ id, status: 'pago', fatura_paga: true })
    })

    vi.mocked(pb.collection).mockImplementation((name: string) => {
      if (name === 'lancamentos') {
        return {
          create: mockCreate,
          update: mockUpdate,
        } as any
      }
      return {} as any
    })

    const result = await financeService.pagarFaturaCartao({
      cartaoContaId: 'cartao_nubank',
      competencia: '2026-08',
      valorPago: 500,
      dataPagamento: '2026-08-20',
      contaPagadoraId: 'conta_itau',
      descricaoFatura: 'Fatura Agosto — NuBank',
      itensIds: ['item_valido_1', 'item_ja_excluido_404', 'item_valido_2'],
    })

    // O lançamento de pagamento da fatura foi criado
    expect(mockCreate).toHaveBeenCalledTimes(1)
    expect(result.id).toBe('pag_fat_123')

    // Tentou atualizar todos os 3 itens
    expect(mockUpdate).toHaveBeenCalledTimes(3)
    expect(mockUpdate).toHaveBeenCalledWith('item_valido_1', {
      fatura_paga: true,
      fatura_pagamento_id: 'pag_fat_123',
      status: 'pago',
    })
    expect(mockUpdate).toHaveBeenCalledWith('item_ja_excluido_404', {
      fatura_paga: true,
      fatura_pagamento_id: 'pag_fat_123',
      status: 'pago',
    })
    expect(mockUpdate).toHaveBeenCalledWith('item_valido_2', {
      fatura_paga: true,
      fatura_pagamento_id: 'pag_fat_123',
      status: 'pago',
    })
  })

  it('quando ocorre um erro diferente de 404 (ex: 500 ou 400), o erro é propagado', async () => {
    const mockLancamentoPagamento = {
      id: 'pag_fat_error',
      descricao: 'Pagamento: Fatura Teste',
      valor: 200,
    }

    const mockCreate = vi.fn().mockResolvedValue(mockLancamentoPagamento)

    const error500 = new ClientResponseError({
      status: 500,
      response: { message: 'Internal Server Error', code: 500, data: {} },
    })

    const mockUpdate = vi.fn().mockRejectedValue(error500)

    vi.mocked(pb.collection).mockImplementation((name: string) => {
      if (name === 'lancamentos') {
        return {
          create: mockCreate,
          update: mockUpdate,
        } as any
      }
      return {} as any
    })

    await expect(
      financeService.pagarFaturaCartao({
        cartaoContaId: 'cartao_nubank',
        competencia: '2026-08',
        valorPago: 200,
        dataPagamento: '2026-08-20',
        contaPagadoraId: 'conta_itau',
        descricaoFatura: 'Fatura Teste',
        itensIds: ['item_1'],
      }),
    ).rejects.toThrow()
  })
})

describe('financeService - pagarFaturaCartao com baixa cronológica parcial', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('quando o valor pago é menor que o total, quita as compras em ordem cronológica (mais antigas primeiro)', async () => {
    const mockLancamentoPagamento = {
      id: 'pag_fat_parcial',
      descricao: 'Pagamento: Fatura Setembro — NuBank',
      valor: 150,
      tipo: 'despesa',
      status: 'pago',
    }

    const mockCreate = vi.fn().mockResolvedValue(mockLancamentoPagamento)
    const mockUpdate = vi.fn().mockImplementation((id: string, _data: any) => {
      return Promise.resolve({ id, status: 'pago', fatura_paga: true })
    })

    vi.mocked(pb.collection).mockImplementation((name: string) => {
      if (name === 'lancamentos') {
        return {
          create: mockCreate,
          update: mockUpdate,
        } as any
      }
      return {} as any
    })

    // 3 compras do ciclo:
    // compra_1: 05/08/2026, R$ 50
    // compra_2: 10/08/2026, R$ 100
    // compra_3: 15/08/2026, R$ 200
    // Total = R$ 350. Valor pago = R$ 150.
    // Deve quitar compra_1 (50) + compra_2 (100) = 150. Compra_3 (200) fica em aberto.
    const itens = [
      { id: 'compra_3', valor: 200, data: '2026-08-15' }, // inserida fora de ordem
      { id: 'compra_1', valor: 50, data: '2026-08-05' },
      { id: 'compra_2', valor: 100, data: '2026-08-10' },
    ]

    const result = await financeService.pagarFaturaCartao({
      cartaoContaId: 'cartao_nubank',
      competencia: '2026-09',
      valorPago: 150,
      dataPagamento: '2026-09-20',
      contaPagadoraId: 'conta_cartao_caixa',
      descricaoFatura: 'Fatura Setembro — NuBank',
      itens,
    })

    expect(mockCreate).toHaveBeenCalledTimes(1)
    expect(result.id).toBe('pag_fat_parcial')

    // Deve ter atualizado compra_1 e compra_2, mas NÃO compra_3
    expect(mockUpdate).toHaveBeenCalledTimes(2)
    expect(mockUpdate).toHaveBeenCalledWith('compra_1', {
      fatura_paga: true,
      fatura_pagamento_id: 'pag_fat_parcial',
      status: 'pago',
    })
    expect(mockUpdate).toHaveBeenCalledWith('compra_2', {
      fatura_paga: true,
      fatura_pagamento_id: 'pag_fat_parcial',
      status: 'pago',
    })
    expect(mockUpdate).not.toHaveBeenCalledWith('compra_3', expect.anything())
  })

  it('quando o valor pago cobre o total, quita todas as compras do ciclo', async () => {
    const mockLancamentoPagamento = {
      id: 'pag_fat_total',
      descricao: 'Pagamento: Fatura Total',
      valor: 350,
      tipo: 'despesa',
      status: 'pago',
    }

    const mockCreate = vi.fn().mockResolvedValue(mockLancamentoPagamento)
    const mockUpdate = vi.fn().mockImplementation((id: string, _data: any) => {
      return Promise.resolve({ id, status: 'pago', fatura_paga: true })
    })

    vi.mocked(pb.collection).mockImplementation((name: string) => {
      if (name === 'lancamentos') {
        return {
          create: mockCreate,
          update: mockUpdate,
        } as any
      }
      return {} as any
    })

    const itens = [
      { id: 'item_a', valor: 150, data: '2026-08-01' },
      { id: 'item_b', valor: 200, data: '2026-08-05' },
    ]

    await financeService.pagarFaturaCartao({
      cartaoContaId: 'cartao_nubank',
      competencia: '2026-09',
      valorPago: 350,
      dataPagamento: '2026-09-20',
      contaPagadoraId: 'conta_cartao_caixa',
      descricaoFatura: 'Fatura Total',
      itens,
    })

    expect(mockUpdate).toHaveBeenCalledTimes(2)
    expect(mockUpdate).toHaveBeenCalledWith('item_a', expect.anything())
    expect(mockUpdate).toHaveBeenCalledWith('item_b', expect.anything())
  })

  it('baixa parcial preserva a tolerância a erro 404 em compras já excluídas', async () => {
    const mockLancamentoPagamento = {
      id: 'pag_fat_parcial_404',
      descricao: 'Pagamento Fatura',
      valor: 200,
    }

    const mockCreate = vi.fn().mockResolvedValue(mockLancamentoPagamento)
    const error404 = new ClientResponseError({
      status: 404,
      response: { message: 'Not found', code: 404, data: {} },
    })

    const mockUpdate = vi.fn().mockImplementation((id: string) => {
      if (id === 'item_deletado') return Promise.reject(error404)
      return Promise.resolve({ id, status: 'pago' })
    })

    vi.mocked(pb.collection).mockImplementation((name: string) => {
      if (name === 'lancamentos') {
        return {
          create: mockCreate,
          update: mockUpdate,
        } as any
      }
      return {} as any
    })

    const itens = [
      { id: 'item_deletado', valor: 50, data: '2026-08-01' },
      { id: 'item_valido', valor: 100, data: '2026-08-02' },
    ]

    const res = await financeService.pagarFaturaCartao({
      cartaoContaId: 'cartao_nubank',
      competencia: '2026-09',
      valorPago: 150,
      dataPagamento: '2026-09-20',
      contaPagadoraId: 'conta_qualquer',
      descricaoFatura: 'Fatura Teste 404',
      itens,
    })

    expect(res.id).toBe('pag_fat_parcial_404')
    expect(mockUpdate).toHaveBeenCalledTimes(2)
    expect(mockUpdate).toHaveBeenCalledWith('item_valido', expect.anything())
  })
})
