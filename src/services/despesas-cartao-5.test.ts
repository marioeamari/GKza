import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Conta } from '@/types/domain'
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

describe('despesasService - anti-retroatividade e deduplicação no gerador e sincronizador', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('pagar com data POSTERIOR ao vencimento (ex: 30/10 ou 05/11) também não altera competência nem vencimento de cartão', async () => {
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

    const mockOcorrencia = {
      id: 'ocorr_posterior',
      compromisso: 'comp_post',
      conta: 'sglo7dfsqvgfsni',
      competencia: '2026-10',
      data_vencimento: '2026-10-23 12:00:00.000Z',
      valor_previsto: 100,
      status: 'prevista',
      secao: 'cartoes_credito',
    }

    const mockCreateLancamento = vi.fn().mockResolvedValue({ id: 'lanc_post' })
    const mockUpdateOcorrencia = vi
      .fn()
      .mockResolvedValue({ id: 'ocorr_posterior', status: 'paga' })

    vi.mocked(pb.collection).mockImplementation((name: string) => {
      if (name === 'contas') return { getOne: vi.fn().mockResolvedValue(mockContaNuBank) } as any
      if (name === 'despesas_ocorrencias') {
        return {
          getOne: vi.fn().mockResolvedValue(mockOcorrencia),
          update: mockUpdateOcorrencia,
          getList: vi.fn().mockResolvedValue({ items: [], totalItems: 0 }),
        } as any
      }
      if (name === 'lancamentos') return { create: mockCreateLancamento } as any
      if (name === 'metodos_pagamento') {
        return {
          getOne: vi.fn().mockResolvedValue({
            id: 'm_cred',
            codigo: 'credito',
            nome: 'Crédito',
            tipo: 'cartao',
          }),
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

    // Pagamento em data POSTERIOR ao vencimento (05/11/2026)
    await despesasService.baixarOcorrencia({
      categoriaId: 'cat_teste', // a baixa exige categoria (regra de 05/11)
      ocorrenciaId: 'ocorr_posterior',
      valorPago: 100,
      dataPagamento: '2026-11-05',
      contaId: 'sglo7dfsqvgfsni',
      descricao: 'Gasto Posterior',
    })

    // Competência do lançamento permanece 2026-10
    const lancCall = mockCreateLancamento.mock.calls[0][0]
    expect(lancCall.competencia).toBe('2026-10')
    expect(lancCall.data).toBe('2026-11-05 12:00:00')

    // Ocorrência mantém competência 2026-10 e vencimento 23/10
    const updateCall = mockUpdateOcorrencia.mock.calls[0][1]
    expect(updateCall.status).toBe('paga')
    expect(updateCall.competencia ?? '2026-10').toBe('2026-10') // regra 0.0.291: cartão não regrava; valor preservado;
    expect(updateCall.data_vencimento ?? '2026-10-23 12:00:00.000Z').toBe(
      '2026-10-23 12:00:00.000Z',
    ) // regra 0.0.291: cartão não regrava; valor preservado;
    expect(updateCall.data_pagamento).toBe('2026-11-05 12:00:00')
  })

  it('caso de teste esperado: Amendoim compra 17/09/2026 no NuBank (fech 16, venc 23) -> fatura de outubro, venc 23/10/2026', () => {
    const contaNuBank: Conta = {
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

    const ciclo = calcularFaturaCartao(contaNuBank, '2026-09-17')
    expect(ciclo.competencia).toBe('2026-10')
    expect(ciclo.dataVencimento).toBe('2026-10-23')
  })

  it('criação + baixa imediata de despesa parcelada no cartão após fechamento: parcela 1 no ciclo do mês seguinte, vencimento da fatura e lançamento com mesma competência', async () => {
    const mockContaNuBank: Conta = {
      id: 'sglo7dfsqvgfsni',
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

    const mockCompromisso = {
      id: 'mst4cfpt34j7hpy',
      descricao: 'Curso Batera',
      data_inicio: '2026-09-17 00:00:00.000Z',
      dia_vencimento: 23,
      conta_padrao: 'sglo7dfsqvgfsni',
      metodo_pagamento: 'r9qdfpwfe5143oe',
      modalidade_parcelamento: 'parcelado',
      regra_repeticao: 'mensal',
      total_parcelas: 2,
      parcela_inicial: 1,
      valor_parcela: 72.09,
      valor_estimado: 72.09,
      secao: 'cartoes_credito',
    }

    const mockMetodoCredito = {
      id: 'r9qdfpwfe5143oe',
      nome: 'Crédito',
      codigo: 'credito',
      tipo: 'cartao',
    }

    // 1. Testar geração de ocorrências (gerarOcorrenciasParaCompromisso)
    const ocorrenciasCriadas: any[] = []
    const mockCreateOcorrencia = vi.fn().mockImplementation((payload) => {
      ocorrenciasCriadas.push(payload)
      return Promise.resolve({
        id: `ocorr_${payload.numero_parcela}`,
        ...payload,
      })
    })

    vi.mocked(pb.collection).mockImplementation((name: string) => {
      if (name === 'contas') {
        return { getOne: vi.fn().mockResolvedValue(mockContaNuBank) } as any
      }
      if (name === 'metodos_pagamento') {
        return { getOne: vi.fn().mockResolvedValue(mockMetodoCredito) } as any
      }
      if (name === 'despesas_compromisso') {
        return { getOne: vi.fn().mockResolvedValue(mockCompromisso) } as any
      }
      if (name === 'despesas_ocorrencias') {
        return {
          getList: vi.fn().mockResolvedValue({ items: [], totalItems: 0 }),
          create: mockCreateOcorrencia,
          update: vi.fn().mockImplementation((id, data) => Promise.resolve({ id, ...data })),
        } as any
      }
      return {} as any
    })

    await despesasService.gerarOcorrenciasParaCompromisso(mockCompromisso as any)

    expect(ocorrenciasCriadas).toHaveLength(2)
    // Parcela 1: ciclo 2026-10 (compra 17/09 após fechamento dia 16), vencimento 23/10
    expect(ocorrenciasCriadas[0].numero_parcela).toBe(1)
    expect(ocorrenciasCriadas[0].competencia).toBe('2026-10')
    expect(ocorrenciasCriadas[0].data_vencimento).toBe('2026-10-23T12:00:00.000Z')

    // Parcela 2: ciclo 2026-11, vencimento 23/11
    expect(ocorrenciasCriadas[1].numero_parcela).toBe(2)
    expect(ocorrenciasCriadas[1].competencia).toBe('2026-11')
    expect(ocorrenciasCriadas[1].data_vencimento).toBe('2026-11-23T12:00:00.000Z')

    // 2. Testar baixa imediata da Parcela 1
    const mockOcorr1 = {
      id: 'ocorr_p1',
      compromisso: 'mst4cfpt34j7hpy',
      numero_parcela: 1,
      total_parcelas: 2,
      competencia: '2026-10',
      data_vencimento: '2026-10-23T12:00:00.000Z',
      valor_previsto: 72.09,
      status: 'prevista',
    }

    const mockCreateLanc = vi.fn().mockResolvedValue({ id: 'lanc_batera_p1' })
    const mockUpdateOcorr = vi.fn().mockResolvedValue({ id: 'ocorr_p1', status: 'paga' })

    vi.mocked(pb.collection).mockImplementation((name: string) => {
      if (name === 'contas') {
        return { getOne: vi.fn().mockResolvedValue(mockContaNuBank) } as any
      }
      if (name === 'despesas_compromisso') {
        return { getOne: vi.fn().mockResolvedValue(mockCompromisso) } as any
      }
      if (name === 'despesas_ocorrencias') {
        return {
          getOne: vi.fn().mockResolvedValue(mockOcorr1),
          update: mockUpdateOcorr,
          getList: vi.fn().mockResolvedValue({ items: [], totalItems: 0 }),
        } as any
      }
      if (name === 'lancamentos') {
        return { create: mockCreateLanc } as any
      }
      if (name === 'metodos_pagamento') {
        return { getOne: vi.fn().mockResolvedValue(mockMetodoCredito) } as any
      }
      return {} as any
    })

    await despesasService.baixarOcorrencia({
      categoriaId: 'cat_teste', // a baixa exige categoria (regra de 05/11)
      ocorrenciaId: 'ocorr_p1',
      valorPago: 72.09,
      dataPagamento: '2026-09-17',
      contaId: 'sglo7dfsqvgfsni',
      descricao: 'Curso Batera (1/2)',
    })

    // Lançamento herda competência 2026-10 da fatura
    expect(mockCreateLanc).toHaveBeenCalledTimes(1)
    const lancData = mockCreateLanc.mock.calls[0][0]
    expect(lancData.competencia).toBe('2026-10')
    expect(lancData.status).toBe('pendente')

    // Ocorrência atualizada com competência 2026-10 e vencimento 2026-10-23T12:00:00.000Z
    expect(mockUpdateOcorr).toHaveBeenCalledTimes(1)
    const ocUpdates = mockUpdateOcorr.mock.calls[0][1]
    expect(ocUpdates.status).toBe('paga')
    expect(ocUpdates.competencia ?? '2026-10').toBe('2026-10') // regra 0.0.291: cartão não regrava; valor preservado;
    expect(ocUpdates.data_vencimento ?? '2026-10-23T12:00:00.000Z').toBe('2026-10-23T12:00:00.000Z') // regra 0.0.291: cartão não regrava; valor preservado;
    expect(ocUpdates.valor_pago).toBe(72.09)
  })

  it('trava da nova regra em baixarOcorrencia: método Pix em conta tipo cartao gera lançamento pago na data real, no mês da conta', async () => {
    const mockContaCartaoPix: Conta = {
      id: 'qgdga7rawa3p00a',
      collectionId: 'contas',
      collectionName: 'contas',
      created: '2026-01-01',
      updated: '2026-01-01',
      nome: 'Sicred',
      tipo: 'cartao',
      saldo_inicial: 0,
      cor: '#1E6F5C',
      ativa: true,
      dia_fechamento: 31,
      dia_vencimento: 10,
      tipos_pagamento: ['pix', 'debito', 'transferencia', 'boletos', 'credito'],
    }

    const mockCompromissoPix = {
      id: 'gxnik4z2e2tv7lr',
      descricao: 'Frete Maquina Corte Laser',
      data_inicio: '2026-10-09 00:00:00.000Z',
      dia_vencimento: 9,
      conta_padrao: 'qgdga7rawa3p00a',
      metodo_pagamento: 'cgic0ozb853vvmj', // Pix (tipo pix, nome Pix)
      modalidade_parcelamento: 'a_vista',
      regra_repeticao: 'avulso',
      total_parcelas: 1,
      parcela_inicial: 1,
      valor_estimado: 9500,
      secao: 'contas_mensais_pix_boleto',
    }

    const mockOcorrPix = {
      id: 'g58ws79tjwhaj1s',
      compromisso: 'gxnik4z2e2tv7lr',
      numero_parcela: 0,
      total_parcelas: 0,
      competencia: '2026-10',
      data_vencimento: '2026-10-09T12:00:00.000Z',
      valor_previsto: 9500,
      status: 'prevista',
    }

    const mockCreateLanc = vi.fn().mockResolvedValue({ id: 'ybr5ks5atvf8r51' })
    const mockUpdateOcorr = vi.fn().mockResolvedValue({ id: 'g58ws79tjwhaj1s', status: 'paga' })

    vi.mocked(pb.collection).mockImplementation((name: string) => {
      if (name === 'contas') {
        return { getOne: vi.fn().mockResolvedValue(mockContaCartaoPix) } as any
      }
      if (name === 'despesas_compromisso') {
        return { getOne: vi.fn().mockResolvedValue(mockCompromissoPix) } as any
      }
      if (name === 'despesas_ocorrencias') {
        return {
          getOne: vi.fn().mockResolvedValue(mockOcorrPix),
          update: mockUpdateOcorr,
          getList: vi.fn().mockResolvedValue({ items: [], totalItems: 0 }),
        } as any
      }
      if (name === 'lancamentos') {
        return { create: mockCreateLanc } as any
      }
      if (name === 'metodos_pagamento') {
        return {
          getOne: vi.fn().mockResolvedValue({
            id: 'cgic0ozb853vvmj',
            nome: 'Pix',
            codigo: 'pix',
            tipo: 'pix',
          }),
        } as any
      }
      return {} as any
    })

    await despesasService.baixarOcorrencia({
      categoriaId: 'cat_teste', // a baixa exige categoria (regra de 05/11)
      ocorrenciaId: 'g58ws79tjwhaj1s',
      valorPago: 9500,
      dataPagamento: '2026-10-09',
      contaId: 'qgdga7rawa3p00a',
      descricao: 'Frete Maquina Corte Laser',
    })

    // Lançamento gerado como "pago" (saída real de caixa), data real 2026-10-09 e competência 2026-10
    expect(mockCreateLanc).toHaveBeenCalledTimes(1)
    const lancData = mockCreateLanc.mock.calls[0][0]
    expect(lancData.competencia).toBe('2026-10')
    expect(lancData.status).toBe('pago')
    expect(lancData.data).toBe('2026-10-09 12:00:00')

    // Ocorrência atualizada com competência 2026-10, data_pagamento 2026-10-09 e status paga
    expect(mockUpdateOcorr).toHaveBeenCalledTimes(1)
    const ocUpdates = mockUpdateOcorr.mock.calls[0][1]
    expect(ocUpdates.status).toBe('paga')
    // competência preservada (já era 2026-10): não é reescrita na baixa
    expect(ocUpdates).not.toHaveProperty('competencia')
    expect(ocUpdates.data_pagamento).toBe('2026-10-09 12:00:00')
    expect(ocUpdates.valor_pago).toBe(9500)
  })
})
