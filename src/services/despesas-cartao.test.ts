import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Conta, DespesaCompromisso } from '@/types/domain'
import { calcularFaturaCartao } from '@/lib/cartao-fatura'
import { despesasService } from './despesas'
import pb from '@/lib/pocketbase/client'

vi.mock('@/lib/pocketbase/client', () => {
  return {
    default: {
      collection: vi.fn(),
    },
  }
})

describe('calcularFaturaCartao & ciclo de faturas de cartão de crédito', () => {
  const contaNuBank: Conta = {
    id: 'conta_nubank',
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
    bandeira: 'Mastercard',
  }

  const contaOutroCartao: Conta = {
    id: 'conta_outro',
    collectionId: 'contas',
    collectionName: 'contas',
    created: '2026-01-01',
    updated: '2026-01-01',
    nome: 'Cartão Fech25 Venc05',
    tipo: 'cartao',
    saldo_inicial: 0,
    cor: '#000000',
    ativa: true,
    dia_fechamento: 25,
    dia_vencimento: 5,
  }

  it('16/08/2026 fech.13 -> competencia 2026-09, vencimento 2026-09-20', () => {
    const ciclo = calcularFaturaCartao(contaNuBank, '2026-08-16')
    expect(ciclo.competencia).toBe('2026-09')
    expect(ciclo.dataVencimento).toBe('2026-09-20')
  })

  it('10/08/2026 -> competencia 2026-08, vencimento 2026-08-20', () => {
    const ciclo = calcularFaturaCartao(contaNuBank, '2026-08-10')
    expect(ciclo.competencia).toBe('2026-08')
    expect(ciclo.dataVencimento).toBe('2026-08-20')
  })

  it('13/08/2026 (dia exato do fechamento) -> já é a fatura seguinte: competencia 2026-09, vencimento 2026-09-20', () => {
    const ciclo = calcularFaturaCartao(contaNuBank, '2026-08-13')
    expect(ciclo.competencia).toBe('2026-09')
    expect(ciclo.dataVencimento).toBe('2026-09-20')
  })

  it('12/08/2026 (véspera do fechamento) -> ainda na fatura de agosto (competencia 2026-08, venc 2026-08-20)', () => {
    const ciclo = calcularFaturaCartao(contaNuBank, '2026-08-12')
    expect(ciclo.competencia).toBe('2026-08')
    expect(ciclo.dataVencimento).toBe('2026-08-20')
  })

  it('cartão fech.25/venc.05, compra 26/08 -> competencia 2026-09, vencimento 2026-10-05', () => {
    const ciclo = calcularFaturaCartao(contaOutroCartao, '2026-08-26')
    expect(ciclo.competencia).toBe('2026-09')
    expect(ciclo.dataVencimento).toBe('2026-10-05')
  })
})

describe('despesasService - gerarOcorrenciasParaCompromisso em cartão', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('gera ocorrência avulsa com ciclo da fatura correspondente', async () => {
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
      dia_fechamento: 13,
      dia_vencimento: 20,
    }

    const mockCreate = vi.fn().mockResolvedValue({ id: 'ocorr_nova_1' })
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

    const compromissoAvulso: DespesaCompromisso = {
      id: 'comp_avulso_1',
      collectionId: 'despesas_compromisso',
      collectionName: 'despesas_compromisso',
      created: '2026-08-16T12:00:00.000Z',
      updated: '2026-08-16T12:00:00.000Z',
      descricao: 'Almoço Restaurante',
      secao: 'cartoes_credito',
      regra_repeticao: 'avulso',
      modalidade_parcelamento: 'a_vista',
      data_inicio: '2026-08-16 00:00:00.000Z',
      valor_estimado: 23.15,
      conta_padrao: 'cartao_nu',
      contexto_tipo: 'pessoal',
      ativo: true,
    }

    await despesasService.gerarOcorrenciasParaCompromisso(compromissoAvulso)

    expect(mockCreate).toHaveBeenCalledTimes(1)
    const payload = mockCreate.mock.calls[0][0]
    expect(payload.competencia).toBe('2026-09')
    expect(payload.data_vencimento).toBe('2026-09-20T12:00:00.000Z')
    expect(payload.valor_previsto).toBe(23.15)
  })

  it('compra avulsa em cartão após fechamento vai para a fatura do mês seguinte (ex: Multi Carnes 22/09 -> fatura outubro, venc 23/10)', async () => {
    const mockContaNuBank: Conta = {
      id: 'cartao_nubank_multi',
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

    const mockCreate = vi.fn().mockResolvedValue({ id: 'ocorr_carne_67' })
    const mockGetList = vi.fn().mockResolvedValue({ items: [], totalItems: 0 })
    const mockGetOneConta = vi.fn().mockResolvedValue(mockContaNuBank)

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

    const compromissoCarne: DespesaCompromisso = {
      id: 'comp_carne_multi',
      collectionId: 'despesas_compromisso',
      collectionName: 'despesas_compromisso',
      created: '2026-10-05T12:00:00.000Z',
      updated: '2026-10-05T12:00:00.000Z',
      descricao: 'Carne',
      secao: 'cartoes_credito',
      regra_repeticao: 'avulso',
      modalidade_parcelamento: 'a_vista',
      data_inicio: '2026-09-22 00:00:00.000Z',
      valor_estimado: 67.79,
      conta_padrao: 'cartao_nubank_multi',
      contexto_tipo: 'pessoal',
      ativo: true,
    }

    await despesasService.gerarOcorrenciasParaCompromisso(compromissoCarne)

    expect(mockCreate).toHaveBeenCalledTimes(1)
    const payload = mockCreate.mock.calls[0][0]
    expect(payload.competencia).toBe('2026-10')
    expect(payload.data_vencimento).toBe('2026-10-23T12:00:00.000Z')
    expect(payload.valor_previsto).toBe(67.79)
  })

  it('registro criado em 17/10 para compra de 17/09 preserva a fatura da COMPRA (2026-10), sem deslocamento para 2026-11 por compromisso.created', async () => {
    const mockContaNuBank: Conta = {
      id: 'sglo7dfsqvgfsni',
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

    const mockCreate = vi.fn().mockResolvedValue({ id: 'ocorr_orlando_test' })
    const mockGetList = vi.fn().mockResolvedValue({ items: [], totalItems: 0 })
    const mockGetOneConta = vi.fn().mockResolvedValue(mockContaNuBank)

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

    // Caso real relatado: compra realizada em 17/09, mas o registro foi criado em 17/10 (ou 24/10) via Telegram
    // Fechamento 16, Vencimento 23.
    // 17/09 > 16/09 => ciclo da fatura da compra é 2026-10, vencimento 23/10/2026.
    // O created (17/10) NÃO PODE deslocar a competência para 2026-11.
    const compromissoTelegram: DespesaCompromisso = {
      id: '35bppxoohbrkxyp',
      collectionId: 'despesas_compromisso',
      collectionName: 'despesas_compromisso',
      created: '2026-10-17T14:30:00.000Z', // Criado em 17/10
      updated: '2026-10-17T14:30:00.000Z',
      descricao: 'Orlando de Souza',
      secao: 'cartoes_credito',
      regra_repeticao: 'avulso',
      modalidade_parcelamento: 'a_vista',
      data_inicio: '2026-09-17 00:00:00.000Z', // Compra em 17/09
      valor_estimado: 12.0,
      conta_padrao: 'sglo7dfsqvgfsni',
      contexto_tipo: 'pessoal',
      ativo: true,
    }

    await despesasService.gerarOcorrenciasParaCompromisso(compromissoTelegram)

    expect(mockCreate).toHaveBeenCalledTimes(1)
    const payload = mockCreate.mock.calls[0][0]
    expect(payload.competencia).toBe('2026-10')
    expect(payload.data_vencimento).toBe('2026-10-23T12:00:00.000Z')
    expect(payload.valor_previsto).toBe(12.0)
  })

  it('compromisso recorrente no cartão criado em data posterior preserva a competência do ciclo inicial da data de compra', async () => {
    const mockContaNuBank: Conta = {
      id: 'sglo7dfsqvgfsni',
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

    const mockCreate = vi.fn().mockResolvedValue({ id: 'ocorr_recorrente_test' })
    const mockGetList = vi.fn().mockResolvedValue({ items: [], totalItems: 0 })
    const mockGetOneConta = vi.fn().mockResolvedValue(mockContaNuBank)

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

    // Recorrente com data_inicio 17/09 (ciclo 2026-10), criado em 20/10
    const compromissoRecorrente: DespesaCompromisso = {
      id: 'comp_recorr_post',
      collectionId: 'despesas_compromisso',
      collectionName: 'despesas_compromisso',
      created: '2026-10-20T10:00:00.000Z',
      updated: '2026-10-20T10:00:00.000Z',
      descricao: 'Assinatura Software',
      secao: 'cartoes_credito',
      regra_repeticao: 'mensal',
      modalidade_parcelamento: 'a_vista',
      data_inicio: '2026-09-17 00:00:00.000Z',
      valor_estimado: 45.0,
      conta_padrao: 'sglo7dfsqvgfsni',
      contexto_tipo: 'pessoal',
      ativo: true,
    }

    await despesasService.gerarOcorrenciasParaCompromisso(compromissoRecorrente, ['2026-10'])

    expect(mockCreate).toHaveBeenCalled()
    const payload = mockCreate.mock.calls[0][0]
    expect(payload.competencia).toBe('2026-10')
    expect(payload.data_vencimento).toBe('2026-10-23T12:00:00.000Z')
  })

  it('compra avulsa em cartão antes ou no fechamento permanece na fatura do próprio mês', async () => {
    const mockContaNuBank: Conta = {
      id: 'cartao_nubank_multi',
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

    const mockCreate = vi.fn().mockResolvedValue({ id: 'ocorr_carne_antes' })
    const mockGetList = vi.fn().mockResolvedValue({ items: [], totalItems: 0 })
    const mockGetOneConta = vi.fn().mockResolvedValue(mockContaNuBank)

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

    const compromissoAntes: DespesaCompromisso = {
      id: 'comp_carne_antes',
      collectionId: 'despesas_compromisso',
      collectionName: 'despesas_compromisso',
      created: '2026-09-15T12:00:00.000Z',
      updated: '2026-09-15T12:00:00.000Z',
      descricao: 'Carne Antes Fechamento',
      secao: 'cartoes_credito',
      regra_repeticao: 'avulso',
      modalidade_parcelamento: 'a_vista',
      data_inicio: '2026-09-15 00:00:00.000Z',
      valor_estimado: 50.0,
      conta_padrao: 'cartao_nubank_multi',
      contexto_tipo: 'pessoal',
      ativo: true,
    }

    await despesasService.gerarOcorrenciasParaCompromisso(compromissoAntes)

    expect(mockCreate).toHaveBeenCalledTimes(1)
    const payload = mockCreate.mock.calls[0][0]
    expect(payload.competencia).toBe('2026-09')
    expect(payload.data_vencimento).toBe('2026-09-23T12:00:00.000Z')
    expect(payload.valor_previsto).toBe(50.0)
  })

  it('gera ocorrências parceladas cada uma em seu ciclo de fatura (compra após fechamento pula ciclo)', async () => {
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

    const mockCreate = vi.fn().mockResolvedValue({ id: 'ocorr_nova_p' })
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

    // Compra em 19/09/2026 (após dia 16) -> cai no ciclo 2026-10 com vencimento em 23/10/2026
    const compromissoParcelado: DespesaCompromisso = {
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

    await despesasService.gerarOcorrenciasParaCompromisso(compromissoParcelado)

    expect(mockCreate).toHaveBeenCalledTimes(4)

    // Parcela 1: ciclo 2026-10, venc 2026-10-23
    const p1 = mockCreate.mock.calls[0][0]
    expect(p1.numero_parcela).toBe(1)
    expect(p1.competencia).toBe('2026-10')
    expect(p1.data_vencimento).toBe('2026-10-23T12:00:00.000Z')

    // Parcela 2: ciclo 2026-11, venc 2026-11-23
    const p2 = mockCreate.mock.calls[1][0]
    expect(p2.numero_parcela).toBe(2)
    expect(p2.competencia).toBe('2026-11')
    expect(p2.data_vencimento).toBe('2026-11-23T12:00:00.000Z')

    // Parcela 3: ciclo 2026-12, venc 2026-12-23
    const p3 = mockCreate.mock.calls[2][0]
    expect(p3.numero_parcela).toBe(3)
    expect(p3.competencia).toBe('2026-12')
    expect(p3.data_vencimento).toBe('2026-12-23T12:00:00.000Z')

    // Parcela 4: ciclo 2027-01, venc 2027-01-23 (virada de ano)
    const p4 = mockCreate.mock.calls[3][0]
    expect(p4.numero_parcela).toBe(4)
    expect(p4.competencia).toBe('2027-01')
    expect(p4.data_vencimento).toBe('2027-01-23T12:00:00.000Z')
  })
})
