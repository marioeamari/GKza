import { describe, it, expect, vi, beforeEach } from 'vitest'
import pb from '@/lib/pocketbase/client'
import { despesasService } from './despesas'

vi.mock('@/lib/pocketbase/client', () => ({ default: { collection: vi.fn() } }))

/**
 * DEFEITO 1 da revisão de 16/12/2026 (regressão):
 * a baixa de uma despesa MENSAL ou ANUAL em conta comum (Pix, boleto, débito)
 * recalculava competência e vencimento a partir da data de INÍCIO do compromisso
 * (sem offset de parcela) e movia a ocorrência paga — e o lançamento — para o
 * primeiro mês da série. Ex.: internet mensal desde 05/08, a de dezembro paga em
 * 09/12 ia para agosto (venc. 10/08) e sumia de dezembro.
 * Regra vigente mantida: não-cartão usa o mês do pagamento real.
 */
describe('Baixa de despesa que se repete em conta comum não volta para o mês de início', () => {
  const conta = { id: 'banco', nome: 'Banco', tipo: 'bancaria', tipos_pagamento: ['pix'] }
  const metodoPix = { id: 'mpix', nome: 'Pix', tipo: 'pix' }
  let updOcorr: ReturnType<typeof vi.fn>
  let createLanc: ReturnType<typeof vi.fn>

  const montar = (comp: Record<string, unknown>, ocorrencia: Record<string, unknown>) => {
    updOcorr = vi.fn().mockImplementation((id, data) => Promise.resolve({ id, ...data }))
    createLanc = vi.fn().mockResolvedValue({ id: 'L1' })
    const createOcorr = vi
      .fn()
      .mockImplementation((data) => Promise.resolve({ id: 'novaOc', ...data }))
    vi.mocked(pb.collection).mockImplementation(
      ((nome: string) =>
        ({
          contas: { getOne: vi.fn().mockResolvedValue(conta) },
          despesas_ocorrencias: {
            getOne: vi.fn().mockResolvedValue(ocorrencia),
            getFullList: vi.fn().mockResolvedValue([ocorrencia]),
            update: updOcorr,
            create: createOcorr,
          },
          despesas_compromisso: { getOne: vi.fn().mockResolvedValue(comp) },
          metodos_pagamento: { getOne: vi.fn().mockResolvedValue(metodoPix) },
          lancamentos: { create: createLanc },
          categorias: { getOne: vi.fn().mockResolvedValue({ id: 'cat' }) },
        })[nome] as any) as any,
    )
  }

  beforeEach(() => vi.clearAllMocks())

  it('mensal: pagar a de dezembro em 09/12 mantém dezembro (venc. 10/12) na ocorrência e no lançamento', async () => {
    montar(
      {
        id: 'comp',
        regra_repeticao: 'mensal',
        modalidade_parcelamento: 'a_vista',
        data_inicio: '2026-08-05 00:00:00.000Z',
        dia_vencimento: 10,
        conta_padrao: 'banco',
        metodo_pagamento: 'mpix',
        categoria: 'cat',
      },
      {
        id: 'oc',
        compromisso: 'comp',
        competencia: '2026-12',
        data_vencimento: '2026-12-10T12:00:00.000Z',
        numero_parcela: 0,
        total_parcelas: 0,
        valor_previsto: 100,
        status: 'prevista',
      },
    )

    await despesasService.baixarOcorrencia({
      ocorrenciaId: 'oc',
      valorPago: 100,
      dataPagamento: '2026-12-09',
      contaId: 'banco',
      categoriaId: 'cat',
      descricao: 'Internet',
    })

    const oc = updOcorr.mock.calls[0][1]
    expect(oc.status).toBe('paga')
    expect(oc.competencia).toBe('2026-12')
    expect(oc.data_vencimento.slice(0, 10)).toBe('2026-12-10')
    const lanc = createLanc.mock.calls[0][0]
    expect(lanc.competencia).toBe('2026-12')
    expect(lanc.status).toBe('pago')
  })

  it('anual: pagar a de 2027 em 03/2027 fica em 2027, não no ano de início', async () => {
    montar(
      {
        id: 'comp_anual',
        regra_repeticao: 'anual',
        modalidade_parcelamento: 'a_vista',
        data_inicio: '2026-03-15 00:00:00.000Z',
        dia_vencimento: 15,
        conta_padrao: 'banco',
        metodo_pagamento: 'mpix',
        categoria: 'cat',
      },
      {
        id: 'oc_anual',
        compromisso: 'comp_anual',
        competencia: '2027-03',
        data_vencimento: '2027-03-15T12:00:00.000Z',
        numero_parcela: 0,
        total_parcelas: 0,
        valor_previsto: 40,
        status: 'prevista',
      },
    )

    await despesasService.baixarOcorrencia({
      ocorrenciaId: 'oc_anual',
      valorPago: 40,
      dataPagamento: '2027-03-14',
      contaId: 'banco',
      categoriaId: 'cat',
      descricao: 'Domínio',
    })

    const oc = updOcorr.mock.calls[0][1]
    expect(oc.competencia).toBe('2027-03')
    expect(oc.data_vencimento.slice(0, 10)).toBe('2027-03-15')
  })

  it('parcelado em conta comum continua no mês da própria parcela (data da compra + parcela)', async () => {
    montar(
      {
        id: 'comp_parc',
        regra_repeticao: 'mensal',
        modalidade_parcelamento: 'parcelado',
        total_parcelas: 5,
        parcela_inicial: 1,
        data_inicio: '2026-08-05 00:00:00.000Z',
        dia_vencimento: 10,
        conta_padrao: 'banco',
        metodo_pagamento: 'mpix',
        categoria: 'cat',
      },
      {
        id: 'oc_p3',
        compromisso: 'comp_parc',
        competencia: '2026-10',
        data_vencimento: '2026-10-10T12:00:00.000Z',
        numero_parcela: 3,
        total_parcelas: 5,
        valor_previsto: 50,
        status: 'prevista',
      },
    )

    await despesasService.baixarOcorrencia({
      ocorrenciaId: 'oc_p3',
      valorPago: 50,
      dataPagamento: '2026-10-09',
      contaId: 'banco',
      categoriaId: 'cat',
      descricao: 'Curso',
    })

    expect(updOcorr.mock.calls[0][1].competencia).toBe('2026-10')
  })

  it('registrar pagamento direto de compromisso anual usa o mês do pagamento, não o ano de início', async () => {
    montar(
      {
        id: 'comp_anual2',
        descricao: 'Anuidade',
        regra_repeticao: 'anual',
        modalidade_parcelamento: 'a_vista',
        data_inicio: '2025-06-20 00:00:00.000Z',
        dia_vencimento: 20,
        conta_padrao: 'banco',
        metodo_pagamento: 'mpix',
        categoria: 'cat',
        secao: 'assinaturas_anuais',
      },
      {
        id: 'oc_prev',
        compromisso: 'comp_anual2',
        competencia: '2026-06',
        status: 'prevista',
        valor_previsto: 300,
      },
    )

    await despesasService.registrarPagamentoCompromisso({
      compromissoId: 'comp_anual2',
      contaId: 'banco',
      categoriaId: 'cat',
      descricao: 'Anuidade',
      valorPago: 300,
      dataPagamento: '2026-06-18',
    })

    const lanc = createLanc.mock.calls[0][0]
    expect(lanc.competencia).toBe('2026-06')
  })
})
