import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Conta, DespesaCompromisso } from '@/types/domain'
import { despesasService } from './despesas'
import pb from '@/lib/pocketbase/client'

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

  it('gera parcelas em cartão quando a compra é antes do fechamento (cai no ciclo do próprio mês)', async () => {
    const mockContaCartao: Conta = {
      id: 'cartao_nu',
      collectionId: 'contas',
      collectionName: 'contas',
      created: '2026-01-01',
      updated: '2026-01-01',
      nome: 'NuBank',
      tipo: 'cartao',
      saldo_inicial: 0,
      cor: '#8A05BE',
      ativa: true,
      dia_fechamento: 16,
      dia_vencimento: 23,
    }

    const mockCreate = vi.fn().mockResolvedValue({ id: 'ocorr_antes_fech' })
    const mockGetList = vi.fn().mockResolvedValue({ items: [], totalItems: 0 })
    const mockGetOneConta = vi.fn().mockResolvedValue(mockContaCartao)

    vi.mocked(pb.collection).mockImplementation((name: string) => {
      if (name === 'contas') {
        return { getOne: mockGetOneConta } as any
      }
      if (name === 'despesas_ocorrencias') {
        return {
          getList: mockGetList,
          create: mockCreate,
        } as any
      }
      return {} as any
    })

    // Compra em 10/09/2026 (antes de dia 16) -> parcela 1 cai em 2026-09, venc 23/09/2026
    const compromisso: DespesaCompromisso = {
      id: 'comp_antes_1',
      collectionId: 'despesas_compromisso',
      collectionName: 'despesas_compromisso',
      created: '2026-09-10T12:00:00.000Z',
      updated: '2026-09-10T12:00:00.000Z',
      descricao: 'Compra Antes do Fechamento',
      secao: 'cartoes_credito',
      regra_repeticao: 'mensal',
      modalidade_parcelamento: 'parcelado',
      total_parcelas: 2,
      parcela_inicial: 1,
      valor_parcela: 50,
      valor_estimado: 100,
      data_inicio: '2026-09-10 00:00:00.000Z',
      conta_padrao: 'cartao_nu',
      contexto_tipo: 'pessoal',
      ativo: true,
    }

    await despesasService.gerarOcorrenciasParaCompromisso(compromisso)

    expect(mockCreate).toHaveBeenCalledTimes(2)

    const p1 = mockCreate.mock.calls[0][0]
    expect(p1.competencia).toBe('2026-09')
    expect(p1.data_vencimento).toBe('2026-09-23T12:00:00.000Z')

    const p2 = mockCreate.mock.calls[1][0]
    expect(p2.competencia).toBe('2026-10')
    expect(p2.data_vencimento).toBe('2026-10-23T12:00:00.000Z')
  })

  it('gera 12 parcelas corretamente a partir de compra 08/09/2026 com fechamento 16 e vencimento 23 (NuBank)', async () => {
    const mockContaCartao: Conta = {
      id: 'cartao_nu',
      collectionId: 'contas',
      collectionName: 'contas',
      created: '2026-01-01',
      updated: '2026-01-01',
      nome: 'NuBank',
      tipo: 'cartao',
      saldo_inicial: 0,
      cor: '#4C3A8C',
      ativa: true,
      dia_fechamento: 16,
      dia_vencimento: 23,
    }

    const mockCreate = vi.fn().mockResolvedValue({ id: 'ocorr_bp' })
    const mockGetList = vi.fn().mockResolvedValue({ items: [], totalItems: 0 })
    const mockGetOneConta = vi.fn().mockResolvedValue(mockContaCartao)

    vi.mocked(pb.collection).mockImplementation((name: string) => {
      if (name === 'contas') {
        return { getOne: mockGetOneConta } as any
      }
      if (name === 'despesas_ocorrencias') {
        return {
          getList: mockGetList,
          create: mockCreate,
        } as any
      }
      return {} as any
    })

    const compromissoBP: DespesaCompromisso = {
      id: 'comp_bp_12x',
      collectionId: 'despesas_compromisso',
      collectionName: 'despesas_compromisso',
      created: '2026-10-02T12:00:00.000Z',
      updated: '2026-10-02T12:00:00.000Z',
      descricao: 'Assinatura Brasil Paralelo',
      secao: 'cartoes_credito',
      regra_repeticao: 'mensal',
      modalidade_parcelamento: 'parcelado',
      total_parcelas: 12,
      parcela_inicial: 1,
      valor_parcela: 16.6,
      valor_estimado: 199.2,
      data_inicio: '2026-09-08 00:00:00.000Z',
      conta_padrao: 'cartao_nu',
      contexto_tipo: 'pessoal',
      ativo: true,
    }

    await despesasService.gerarOcorrenciasParaCompromisso(compromissoBP)

    expect(mockCreate).toHaveBeenCalledTimes(12)

    // 08/09 <= 16/09 -> Parcela 1 em 2026-09 vencimento 23/09/2026
    const expectedParcelas = [
      { p: 1, comp: '2026-09', venc: '2026-09-23T12:00:00.000Z' },
      { p: 2, comp: '2026-10', venc: '2026-10-23T12:00:00.000Z' },
      { p: 3, comp: '2026-11', venc: '2026-11-23T12:00:00.000Z' },
      { p: 4, comp: '2026-12', venc: '2026-12-23T12:00:00.000Z' },
      { p: 5, comp: '2027-01', venc: '2027-01-23T12:00:00.000Z' }, // virada de ano
      { p: 6, comp: '2027-02', venc: '2027-02-23T12:00:00.000Z' },
      { p: 7, comp: '2027-03', venc: '2027-03-23T12:00:00.000Z' },
      { p: 8, comp: '2027-04', venc: '2027-04-23T12:00:00.000Z' },
      { p: 9, comp: '2027-05', venc: '2027-05-23T12:00:00.000Z' },
      { p: 10, comp: '2027-06', venc: '2027-06-23T12:00:00.000Z' },
      { p: 11, comp: '2027-07', venc: '2027-07-23T12:00:00.000Z' },
      { p: 12, comp: '2027-08', venc: '2027-08-23T12:00:00.000Z' },
    ]

    for (let i = 0; i < 12; i++) {
      const call = mockCreate.mock.calls[i][0]
      const exp = expectedParcelas[i]
      expect(call.numero_parcela).toBe(exp.p)
      expect(call.competencia).toBe(exp.comp)
      expect(call.data_vencimento).toBe(exp.venc)
    }
  })

  it('gera parcelas corretamente para conta não-cartão com virada de ano', async () => {
    const mockCreate = vi.fn().mockResolvedValue({ id: 'ocorr_nao_cartao' })
    const mockGetList = vi.fn().mockResolvedValue({ items: [], totalItems: 0 })

    vi.mocked(pb.collection).mockImplementation((name: string) => {
      if (name === 'despesas_ocorrencias') {
        return {
          getList: mockGetList,
          create: mockCreate,
        } as any
      }
      return {} as any
    })

    const compromissoNaoCartao: DespesaCompromisso = {
      id: 'comp_boleto_4x',
      collectionId: 'despesas_compromisso',
      collectionName: 'despesas_compromisso',
      created: '2026-11-10T12:00:00.000Z',
      updated: '2026-11-10T12:00:00.000Z',
      descricao: 'Curso em 4x',
      secao: 'contas_mensais_pix_boleto',
      regra_repeticao: 'parcelado',
      modalidade_parcelamento: 'parcelado',
      total_parcelas: 4,
      parcela_inicial: 1,
      valor_parcela: 250,
      valor_estimado: 1000,
      data_inicio: '2026-11-15 00:00:00.000Z',
      dia_vencimento: 10,
      contexto_tipo: 'pessoal',
      ativo: true,
    }

    await despesasService.gerarOcorrenciasParaCompromisso(compromissoNaoCartao)

    expect(mockCreate).toHaveBeenCalledTimes(4)

    // Parcela 1: 2026-11, venc 10/11/2026
    const p1 = mockCreate.mock.calls[0][0]
    expect(p1.numero_parcela).toBe(1)
    expect(p1.competencia).toBe('2026-11')
    expect(p1.data_vencimento).toBe('2026-11-10T12:00:00.000Z')

    // Parcela 2: 2026-12, venc 10/12/2026
    const p2 = mockCreate.mock.calls[1][0]
    expect(p2.numero_parcela).toBe(2)
    expect(p2.competencia).toBe('2026-12')
    expect(p2.data_vencimento).toBe('2026-12-10T12:00:00.000Z')

    // Parcela 3: 2027-01, venc 10/01/2027
    const p3 = mockCreate.mock.calls[2][0]
    expect(p3.numero_parcela).toBe(3)
    expect(p3.competencia).toBe('2027-01')
    expect(p3.data_vencimento).toBe('2027-01-10T12:00:00.000Z')

    // Parcela 4: 2027-02, venc 10/02/2027
    const p4 = mockCreate.mock.calls[3][0]
    expect(p4.numero_parcela).toBe(4)
    expect(p4.competencia).toBe('2027-02')
    expect(p4.data_vencimento).toBe('2027-02-10T12:00:00.000Z')
  })

  it('gera ocorrências mensais de cartão a partir do ciclo inicial da fatura até meses futuros', async () => {
    const mockContaCartao: Conta = {
      id: 'cartao_nu',
      collectionId: 'contas',
      collectionName: 'contas',
      created: '2026-01-01',
      updated: '2026-01-01',
      nome: '[CPF]NuBank Cred.',
      tipo: 'cartao',
      saldo_inicial: 0,
      cor: '#8A05BE',
      ativa: true,
      dia_fechamento: 13,
      dia_vencimento: 20,
    }

    const mockCreate = vi.fn().mockResolvedValue({ id: 'ocorr_nova_mensal' })
    const mockGetList = vi.fn().mockResolvedValue({ items: [], totalItems: 0 })
    const mockGetOneConta = vi.fn().mockResolvedValue(mockContaCartao)

    vi.mocked(pb.collection).mockImplementation((name: string) => {
      if (name === 'contas') {
        return { getOne: mockGetOneConta } as any
      }
      if (name === 'despesas_ocorrencias') {
        return {
          getList: mockGetList,
          create: mockCreate,
        } as any
      }
      return {} as any
    })

    const compromissoMensal: DespesaCompromisso = {
      id: 'comp_mensal_nu',
      collectionId: 'despesas_compromisso',
      collectionName: 'despesas_compromisso',
      created: '2026-08-23T12:00:00.000Z',
      updated: '2026-08-23T12:00:00.000Z',
      descricao: 'Nubank Ultravioleta',
      secao: 'cartoes_credito',
      regra_repeticao: 'mensal',
      modalidade_parcelamento: 'a_vista',
      data_inicio: '2026-08-23 00:00:00.000Z',
      dia_vencimento: 20,
      valor_estimado: 49,
      conta_padrao: 'cartao_nu',
      contexto_tipo: 'pessoal',
      ativo: true,
    }

    await despesasService.gerarOcorrenciasParaCompromisso(compromissoMensal)

    // A primeira ocorrência deve ter competência 2026-09 (fechamento 13, compra 23/08)
    expect(mockCreate).toHaveBeenCalled()
    const primeira = mockCreate.mock.calls[0][0]
    expect(primeira.competencia).toBe('2026-09')
    expect(primeira.data_vencimento).toBe('2026-09-20T12:00:00.000Z')
    expect(primeira.valor_previsto).toBe(49)
  })

  it('sincronizarOcorrenciasCompromisso cria ocorrência do ciclo inicial de cartão se faltar', async () => {
    // O serviço nunca cria ocorrência de competência passada: o teste fixa a
    // data de hoje na época do cenário (sem isso ele quebrava com o passar dos meses).
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-08-25T12:00:00.000Z'))
    try {
      const mockContaCartao: Conta = {
        id: 'cartao_nu',
        collectionId: 'contas',
        collectionName: 'contas',
        created: '2026-01-01',
        updated: '2026-01-01',
        nome: '[CPF]NuBank Cred.',
        tipo: 'cartao',
        saldo_inicial: 0,
        cor: '#8A05BE',
        ativa: true,
        dia_fechamento: 13,
        dia_vencimento: 20,
      }

      const mockCreate = vi.fn().mockResolvedValue({ id: 'ocorr_inicial_criada' })
      const mockGetList = vi.fn().mockResolvedValue({ items: [], totalItems: 0 })
      const mockGetOneConta = vi.fn().mockResolvedValue(mockContaCartao)

      vi.mocked(pb.collection).mockImplementation((name: string) => {
        if (name === 'contas') {
          return { getOne: mockGetOneConta } as any
        }
        if (name === 'despesas_ocorrencias') {
          return {
            getList: mockGetList,
            create: mockCreate,
            getFullList: vi.fn().mockResolvedValue([]),
          } as any
        }
        return {} as any
      })

      const compromisso: DespesaCompromisso = {
        id: 'comp_sinc_nu',
        collectionId: 'despesas_compromisso',
        collectionName: 'despesas_compromisso',
        created: '2026-08-23T12:00:00.000Z',
        updated: '2026-08-23T12:00:00.000Z',
        descricao: 'Nubank Ultravioleta',
        secao: 'cartoes_credito',
        regra_repeticao: 'mensal',
        modalidade_parcelamento: 'a_vista',
        data_inicio: '2026-08-23 00:00:00.000Z',
        dia_vencimento: 20,
        valor_estimado: 49,
        conta_padrao: 'cartao_nu',
        contexto_tipo: 'pessoal',
        ativo: true,
      }

      await despesasService.sincronizarOcorrenciasCompromisso(compromisso)

      // Deve ter chamado create para a ocorrência inicial faltante em 2026-09
      expect(mockCreate).toHaveBeenCalledTimes(1)
      const callArg = mockCreate.mock.calls[0][0]
      expect(callArg.competencia).toBe('2026-09')
      expect(callArg.data_vencimento).toBe('2026-09-20T12:00:00.000Z')
      expect(callArg.valor_previsto).toBe(49)
    } finally {
      vi.useRealTimers()
    }
  })

  it('sincronizarOcorrenciasCompromisso atualiza ocorrências previstas de parcelado em cartão para o ciclo da fatura', async () => {
    const mockContaCartao: Conta = {
      id: 'cartao_nu',
      collectionId: 'contas',
      collectionName: 'contas',
      created: '2026-01-01',
      updated: '2026-01-01',
      nome: 'NuBank',
      tipo: 'cartao',
      saldo_inicial: 0,
      cor: '#4C3A8C',
      ativa: true,
      dia_fechamento: 16,
      dia_vencimento: 23,
    }

    const ocorrenciasPrevistas = [
      {
        id: 'oc_p1',
        compromisso: 'fhlmrrnph6hmbh3',
        numero_parcela: 1,
        total_parcelas: 4,
        competencia: '2026-09',
        data_vencimento: '2026-09-19T12:00:00.000Z',
        valor_previsto: 356.75,
        status: 'prevista',
      },
      {
        id: 'oc_p2',
        compromisso: 'fhlmrrnph6hmbh3',
        numero_parcela: 2,
        total_parcelas: 4,
        competencia: '2026-10',
        data_vencimento: '2026-10-19T12:00:00.000Z',
        valor_previsto: 356.75,
        status: 'prevista',
      },
    ]

    const mockUpdate = vi.fn().mockResolvedValue({})
    const mockGetList = vi.fn().mockImplementation((page, perPage, opts) => {
      // checagem jaExisteInicial
      return Promise.resolve({ items: [{ id: 'existente' }], totalItems: 1 })
    })
    const mockGetFullList = vi.fn().mockResolvedValue(ocorrenciasPrevistas)
    const mockGetOneConta = vi.fn().mockResolvedValue(mockContaCartao)

    vi.mocked(pb.collection).mockImplementation((name: string) => {
      if (name === 'contas') {
        return { getOne: mockGetOneConta } as any
      }
      if (name === 'despesas_ocorrencias') {
        return {
          getList: mockGetList,
          getFullList: mockGetFullList,
          update: mockUpdate,
        } as any
      }
      return {} as any
    })

    const compromisso: DespesaCompromisso = {
      id: 'fhlmrrnph6hmbh3',
      collectionId: 'despesas_compromisso',
      collectionName: 'despesas_compromisso',
      created: '2026-09-19T12:00:00.000Z',
      updated: '2026-09-19T12:00:00.000Z',
      descricao: 'Conserto TORO',
      secao: 'cartoes_credito',
      regra_repeticao: 'mensal',
      modalidade_parcelamento: 'parcelado',
      total_parcelas: 4,
      parcela_inicial: 1,
      valor_parcela: 356.75,
      valor_estimado: 356.75,
      data_inicio: '2026-09-19 00:00:00.000Z',
      conta_padrao: 'cartao_nu',
      contexto_tipo: 'pessoal',
      ativo: true,
    }

    await despesasService.sincronizarOcorrenciasCompromisso(compromisso)

    // Compra 19/09 > dia 16 -> parcela 1 vai para ciclo 2026-10 venc 23/10
    // parcela 2 vai para ciclo 2026-11 venc 23/11
    expect(mockUpdate).toHaveBeenCalledWith(
      'oc_p1',
      expect.objectContaining({
        competencia: '2026-10',
        data_vencimento: '2026-10-23T12:00:00.000Z',
      }),
    )
    expect(mockUpdate).toHaveBeenCalledWith(
      'oc_p2',
      expect.objectContaining({
        competencia: '2026-11',
        data_vencimento: '2026-11-23T12:00:00.000Z',
      }),
    )
  })
})
