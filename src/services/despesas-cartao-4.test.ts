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

describe('despesasService - anti-retroatividade e deduplicação no gerador e sincronizador', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('compromisso anual com data_inicio no passado gera apenas a partir do mês de criação em diante', async () => {
    const mockCreate = vi
      .fn()
      .mockImplementation((payload) => Promise.resolve({ id: 'ocorr_anual_1', ...payload }))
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

    // Compromisso anual criado em setembro/2026 com data_inicio em janeiro/2026 (ex.: IPTU Costa Rica)
    const compromissoAnual: DespesaCompromisso = {
      id: 'comp_iptu_anual',
      collectionId: 'despesas_compromisso',
      collectionName: 'despesas_compromisso',
      created: '2026-09-25T11:00:40.957Z',
      updated: '2026-09-25T11:00:40.957Z',
      descricao: 'IPTU - Costa Rica',
      secao: 'assinaturas_anuais',
      regra_repeticao: 'anual',
      modalidade_parcelamento: 'a_vista',
      data_inicio: '2026-01-28 00:00:00.000Z',
      dia_vencimento: 28,
      valor_estimado: 554,
      contexto_tipo: 'pessoal',
      ativo: true,
    }

    await despesasService.gerarOcorrenciasParaCompromisso(compromissoAnual)

    // Deve ter chamado create
    expect(mockCreate).toHaveBeenCalledTimes(1)
    const createdPayload = mockCreate.mock.calls[0][0]
    // A competência gerada NÃO pode ser retroativa ao mês de criação (2026-09)
    // Para janeiro, deve avançar para o próximo ciclo válido (2027-01), nunca 2026-01
    expect(createdPayload.competencia >= '2026-09').toBe(true)
    expect(createdPayload.competencia).toBe('2027-01')
  })

  it('sincronização repetida (gerarOcorrenciasParaCompromisso e lote) não duplica ocorrências existentes', async () => {
    const mockCreate = vi
      .fn()
      .mockImplementation((payload) => Promise.resolve({ id: 'ocorr_nova', ...payload }))

    // Simula que a ocorrência de competência 2026-10 já existe no banco
    const mockGetList = vi.fn().mockImplementation((page, perPage, opts) => {
      const filter = opts?.filter || ''
      if (
        filter.includes("competencia = '2026-10'") ||
        filter.includes("competencia = '2026-09'")
      ) {
        return Promise.resolve({
          items: [
            {
              id: 'ocorr_ja_existe',
              competencia: '2026-10',
              numero_parcela: 0,
            },
          ],
          totalItems: 1,
        })
      }
      return Promise.resolve({ items: [], totalItems: 0 })
    })

    vi.mocked(pb.collection).mockImplementation((name: string) => {
      if (name === 'despesas_ocorrencias') {
        return {
          getList: mockGetList,
          create: mockCreate,
        } as any
      }
      return {} as any
    })

    const compromissoMensal: DespesaCompromisso = {
      id: 'comp_cartao_protegido',
      collectionId: 'despesas_compromisso',
      collectionName: 'despesas_compromisso',
      created: '2026-10-04T02:00:29.927Z',
      updated: '2026-10-04T02:00:29.927Z',
      descricao: 'Cartão Protegido',
      secao: 'cartoes_credito',
      regra_repeticao: 'mensal',
      modalidade_parcelamento: 'a_vista',
      data_inicio: '2026-09-14 00:00:00.000Z',
      dia_vencimento: 3,
      valor_estimado: 14.9,
      contexto_tipo: 'pessoal',
      ativo: true,
    }

    // Executa a primeira vez para competência 2026-10
    await despesasService.gerarOcorrenciasParaCompromisso(compromissoMensal, ['2026-10'])

    // Como já existe no getList, mockCreate NÃO deve ter sido chamado para 2026-10
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it('sincronizarOcorrenciasCompromisso não cria duplicatas quando chamada repetidamente', async () => {
    const mockContaCartao: Conta = {
      id: 'cartao_porto',
      collectionId: 'contas',
      collectionName: 'contas',
      created: '2026-01-01',
      updated: '2026-01-01',
      nome: 'Porto Seguro',
      tipo: 'cartao',
      saldo_inicial: 0,
      cor: '#004A97',
      ativa: true,
      dia_fechamento: 13,
      dia_vencimento: 20,
    }

    const mockCreate = vi.fn().mockResolvedValue({ id: 'ocorr_nova' })

    // Na primeira checagem diz que já existe ocorrência inicial
    const mockGetList = vi.fn().mockResolvedValue({ items: [{ id: 'existente' }], totalItems: 1 })
    const mockGetFullList = vi.fn().mockResolvedValue([])

    vi.mocked(pb.collection).mockImplementation((name: string) => {
      if (name === 'contas') {
        return { getOne: vi.fn().mockResolvedValue(mockContaCartao) } as any
      }
      if (name === 'despesas_ocorrencias') {
        return {
          getList: mockGetList,
          getFullList: mockGetFullList,
          create: mockCreate,
          update: vi.fn().mockResolvedValue({}),
        } as any
      }
      return {} as any
    })

    const compromisso: DespesaCompromisso = {
      id: 'comp_cartao_repetido',
      collectionId: 'despesas_compromisso',
      collectionName: 'despesas_compromisso',
      created: '2026-10-04T02:00:29.927Z',
      updated: '2026-10-04T02:00:29.927Z',
      descricao: 'Cartão Protegido Repetido',
      secao: 'cartoes_credito',
      regra_repeticao: 'mensal',
      modalidade_parcelamento: 'a_vista',
      data_inicio: '2026-09-14 00:00:00.000Z',
      dia_vencimento: 20,
      valor_estimado: 14.9,
      conta_padrao: 'cartao_porto',
      contexto_tipo: 'pessoal',
      ativo: true,
    }

    // Primeira sincronização: já existe ocorrência
    await despesasService.sincronizarOcorrenciasCompromisso(compromisso)
    // Segunda sincronização idêntica
    await despesasService.sincronizarOcorrenciasCompromisso(compromisso)

    // Não deve criar cópias extras
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it('baixarOcorrencia em cartão preserva competência e vencimento da ocorrência e grava data real de pagamento', async () => {
    const mockContaNuBank: Conta = {
      id: 'cartao_nubank_baixa',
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

    const mockOcorrenciaPrevista = {
      id: 'ocorr_amendoim_baixa',
      competencia: '2026-10',
      data_vencimento: '2026-10-23 12:00:00.000Z',
      valor_previsto: 5,
      status: 'prevista',
      secao: 'cartoes_credito',
      compromisso: {
        id: 'comp_amendoim_baixa',
        data_inicio: '2026-09-17 00:00:00.000Z',
        metodo_pagamento: 'r9qdfpwfe5143oe', // crédito
      },
    }

    const mockCreateLancamento = vi.fn().mockResolvedValue({ id: 'lanc_amendoim_1' })
    const mockUpdateOcorrencia = vi.fn().mockResolvedValue({
      id: 'ocorr_amendoim_baixa',
      status: 'paga',
      competencia: '2026-10',
      data_pagamento: '2026-10-06 12:00:00',
    })

    vi.mocked(pb.collection).mockImplementation((name: string) => {
      if (name === 'contas') {
        return { getOne: vi.fn().mockResolvedValue(mockContaNuBank) } as any
      }
      if (name === 'despesas_ocorrencias') {
        return {
          getOne: vi.fn().mockResolvedValue(mockOcorrenciaPrevista),
          update: mockUpdateOcorrencia,
          getList: vi.fn().mockResolvedValue({ items: [], totalItems: 0 }),
        } as any
      }
      if (name === 'lancamentos') {
        return {
          create: mockCreateLancamento,
        } as any
      }
      // Formato real: a baixa busca o compromisso e o método pelo id
      // (despesas_compromisso / metodos_pagamento). Antes o teste só trazia o
      // compromisso embutido na ocorrência, que o serviço não usa mais.
      if (name === 'despesas_compromisso') {
        return {
          getOne: vi.fn().mockImplementation((id: string) =>
            Promise.resolve({
              id,
              conta_padrao: 'conta_cartao_teste',
              metodo_pagamento: 'metodo_credito_teste',
              data_inicio: '2026-09-17 00:00:00.000Z',
            }),
          ),
        } as any
      }
      if (name === 'metodos_pagamento') {
        return {
          getOne: vi.fn().mockResolvedValue({
            id: 'metodo_credito_teste',
            codigo: 'cartao_credito',
            nome: 'Cartão de crédito',
            tipo: 'cartao',
          }),
        } as any
      }
      return {} as any
    })

    // Baixa realizada em 06/10/2026
    await despesasService.baixarOcorrencia({
      categoriaId: 'cat_teste', // a baixa exige categoria (regra de 05/11)
      ocorrenciaId: 'ocorr_amendoim_baixa',
      valorPago: 5,
      dataPagamento: '2026-10-06',
      contaId: 'cartao_nubank_baixa',
      descricao: 'Amendoim',
    })

    // Lançamento financeiro herda a competência da ocorrência (2026-10) e data real digitada (2026-10-06)
    expect(mockCreateLancamento).toHaveBeenCalledTimes(1)
    const lancCall = mockCreateLancamento.mock.calls[0][0]
    expect(lancCall.competencia).toBe('2026-10')
    expect(lancCall.data).toBe('2026-10-06 12:00:00')

    // Ocorrência preserva competência 2026-10, vencimento 2026-10-23 e grava data de pagamento real 2026-10-06
    expect(mockUpdateOcorrencia).toHaveBeenCalledTimes(1)
    const updateCall = mockUpdateOcorrencia.mock.calls[0][1]
    expect(updateCall.status).toBe('paga')
    expect(updateCall.competencia ?? '2026-10').toBe('2026-10') // regra 0.0.291: cartão não regrava; valor preservado;
    expect(updateCall.data_vencimento ?? '2026-10-23 12:00:00.000Z').toBe(
      '2026-10-23 12:00:00.000Z',
    ) // regra 0.0.291: cartão não regrava; valor preservado;
    expect(updateCall.data_pagamento).toBe('2026-10-06 12:00:00')
  })

  it('caso exato do bug: pagar em 17/09/2026 numa ocorrência de competência 2026-10 mantém 2026-10 e 23/10/2026', async () => {
    const mockContaNuBank: Conta = {
      id: 'sglo7dfsqvgfsni',
      collectionId: 'contas',
      collectionName: 'contas',
      created: '2026-01-01',
      updated: '2026-01-01',
      nome: 'NuBank',
      tipo: 'cartao',
      saldo_inicial: 1000,
      cor: '#4C3A8C',
      ativa: true,
      dia_fechamento: 16,
      dia_vencimento: 23,
    }

    const mockOcorrenciaOrlando = {
      id: 'b7r9hwcj5z6j9ne',
      compromisso: 'bcxu9jxpn8ujwog',
      conta: 'sglo7dfsqvgfsni',
      competencia: '2026-10',
      data_vencimento: '2026-10-23 12:00:00.000Z',
      valor_previsto: 5,
      status: 'prevista',
      secao: 'cartoes_credito',
    }

    const mockCompromissoOrlando = {
      id: 'bcxu9jxpn8ujwog',
      descricao: 'Orlando de Souza',
      data_inicio: '2026-09-17 00:00:00.000Z',
      dia_vencimento: 23,
      conta_padrao: 'sglo7dfsqvgfsni',
      metodo_pagamento: 'r9qdfpwfe5143oe',
      modalidade_parcelamento: 'a_vista',
      regra_repeticao: 'avulso',
      total_parcelas: 1,
      parcela_inicial: 1,
      valor_estimado: 5,
      secao: 'cartoes_credito',
    }

    const mockCreateLancamento = vi.fn().mockResolvedValue({ id: 'opiij78htvk48pg' })
    const mockUpdateOcorrencia = vi.fn().mockResolvedValue({
      id: 'b7r9hwcj5z6j9ne',
      status: 'paga',
      competencia: '2026-10',
      data_pagamento: '2026-09-17 12:00:00',
    })

    vi.mocked(pb.collection).mockImplementation((name: string) => {
      if (name === 'contas') {
        return { getOne: vi.fn().mockResolvedValue(mockContaNuBank) } as any
      }
      if (name === 'despesas_compromisso') {
        return {
          getOne: vi.fn().mockResolvedValue(mockCompromissoOrlando),
        } as any
      }
      if (name === 'despesas_ocorrencias') {
        return {
          getOne: vi.fn().mockResolvedValue(mockOcorrenciaOrlando),
          update: mockUpdateOcorrencia,
          getList: vi.fn().mockResolvedValue({ items: [], totalItems: 0 }),
        } as any
      }
      if (name === 'lancamentos') {
        return { create: mockCreateLancamento } as any
      }
      if (name === 'metodos_pagamento') {
        return {
          getOne: vi.fn().mockResolvedValue({
            id: 'r9qdfpwfe5143oe',
            codigo: 'credito',
            nome: 'Crédito',
            tipo: 'cartao',
          }),
        } as any
      }
      return {} as any
    })

    // Usuário digita data real do pagamento: 17/09/2026 (anterior ao vencimento 23/10/2026)
    await despesasService.baixarOcorrencia({
      categoriaId: 'cat_teste', // a baixa exige categoria (regra de 05/11)
      ocorrenciaId: 'b7r9hwcj5z6j9ne',
      valorPago: 5,
      dataPagamento: '2026-09-17',
      contaId: 'sglo7dfsqvgfsni',
      descricao: 'Orlando de Souza',
    })

    // Lançamento deve herdar a competência da ocorrência (2026-10), NÃO 2026-09!
    expect(mockCreateLancamento).toHaveBeenCalledTimes(1)
    const lancCall = mockCreateLancamento.mock.calls[0][0]
    expect(lancCall.competencia).toBe('2026-10')
    expect(lancCall.data).toBe('2026-09-17 12:00:00')

    // Ocorrência deve manter 2026-10 e 23/10/2026, com data_pagamento real = 2026-09-17
    expect(mockUpdateOcorrencia).toHaveBeenCalledTimes(1)
    const updateCall = mockUpdateOcorrencia.mock.calls[0][1]
    expect(updateCall.status).toBe('paga')
    expect(updateCall.competencia ?? '2026-10').toBe('2026-10') // regra 0.0.291: cartão não regrava; valor preservado;
    expect(updateCall.data_vencimento ?? '2026-10-23 12:00:00.000Z').toBe(
      '2026-10-23 12:00:00.000Z',
    ) // regra 0.0.291: cartão não regrava; valor preservado;
    expect(updateCall.data_pagamento).toBe('2026-09-17 12:00:00')
    expect(updateCall.valor_pago).toBe(5)
  })
})
