import { describe, it, expect, vi, beforeEach } from 'vitest'
import pb from '@/lib/pocketbase/client'
import type { Conta } from '@/types/domain'
import { despesasService } from './despesas'
import {
  baixarComprasDeFaturasFechadas,
  cartaoDaOcorrencia,
  ehContaCartaoCredito,
  resumoFaturasCartoes,
} from './cartoesFatura'

vi.mock('@/lib/pocketbase/client', async () => {
  const { default: PocketBase } = await vi.importActual<typeof import('pocketbase')>('pocketbase')
  return {
    default: {
      collection: vi.fn(),
      filter: (raw: string, params?: Record<string, unknown>) =>
        PocketBase.prototype.filter.call({}, raw, params),
    },
  }
})

const nubank = {
  id: 'nu',
  nome: 'NuBank',
  tipo: 'cartao',
  dia_fechamento: 16,
  dia_vencimento: 23,
  tipos_pagamento: ['credito', 'boletos', 'pix'],
} as unknown as Conta
const sicredi = {
  id: 'sic',
  nome: 'Sicredi',
  tipo: 'corrente',
  tipos_pagamento: ['pix', 'boletos'],
} as unknown as Conta
const contas = [nubank, sicredi]
const credito = { id: 'mcred', nome: 'Crédito', tipo: 'credito' }
const pix = { id: 'mpix', nome: 'Pix', tipo: 'pix' }

const oc = (id: string, competencia: string, extra: Record<string, unknown> = {}) => ({
  id,
  competencia,
  status: 'prevista',
  valor_previsto: 100,
  conta: 'nu',
  numero_parcela: 0,
  total_parcelas: 0,
  expand: {
    compromisso: {
      id: `comp_${id}`,
      descricao: `Compra ${id}`,
      conta_padrao: 'nu',
      metodo_pagamento: 'mcred',
      categoria: 'cat',
      data_inicio: '2026-06-10',
      expand: { metodo_pagamento: credito },
    },
  },
  ...extra,
})

describe('quem é compra no crédito', () => {
  it('conta cartão com fechamento é cartão; conta corrente não', () => {
    expect(ehContaCartaoCredito(nubank)).toBe(true)
    expect(ehContaCartaoCredito(sicredi)).toBe(false)
    expect(ehContaCartaoCredito({ ...nubank, ativa: false } as any)).toBe(false)
  })

  it('Pix ou boleto na conta do cartão NÃO é compra no crédito', () => {
    const mapa = new Map(contas.map((c) => [c.id, c]))
    expect(cartaoDaOcorrencia(oc('a', '2026-12') as any, mapa)?.id).toBe('nu')
    const comPix = oc('b', '2026-12')
    ;(comPix.expand.compromisso as any).metodo_pagamento = 'mpix'
    ;(comPix.expand.compromisso as any).expand = { metodo_pagamento: pix }
    expect(cartaoDaOcorrencia(comPix as any, mapa)).toBeNull()
  })
})

describe('baixarComprasDeFaturasFechadas (baixa automática no fechamento)', () => {
  let baixar: ReturnType<typeof vi.spyOn>
  let getFullList: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.restoreAllMocks()
    getFullList = vi.fn()
    vi.mocked(pb.collection).mockImplementation((() => ({ getFullList })) as any)
    baixar = vi
      .spyOn(despesasService, 'baixarOcorrencia')
      .mockImplementation(async () => ({ lancamento: { id: 'L' }, ocorrencia: {} }) as any)
  })

  it('no dia do fechamento (16/12) dá baixa só nas compras de crédito da fatura de dezembro', async () => {
    const pixNoCartao = oc('pix', '2026-12')
    ;(pixNoCartao.expand.compromisso as any).metodo_pagamento = 'mpix'
    ;(pixNoCartao.expand.compromisso as any).expand = { metodo_pagamento: pix }
    getFullList.mockResolvedValue([
      oc('dez1', '2026-12', { numero_parcela: 7, total_parcelas: 12 }),
      oc('jan1', '2027-01'), // fatura ainda aberta
      pixNoCartao, // Pix na conta do cartão: não é crédito
      { ...oc('sic', '2026-12'), conta: 'sic', expand: { compromisso: { conta_padrao: 'sic' } } },
    ])

    const res = await baixarComprasDeFaturasFechadas({ hoje: '2026-12-16', contas })

    expect(baixar).toHaveBeenCalledTimes(1)
    const args = baixar.mock.calls[0][0] as any
    expect(args.ocorrenciaId).toBe('dez1')
    expect(args.contaId).toBe('nu') // debita no próprio cartão → lançamento pendente na fatura
    expect(args.valorPago).toBe(100)
    expect(args.categoriaId).toBe('cat')
    expect(args.apenasSePrevista).toBe(true)
    expect(args.descricao).toBe('Compra dez1 (7/12)')
    expect(args.dataPagamento).toBe('2026-12-15') // parcela 7: véspera do fechamento
    expect(res).toEqual([
      { contaId: 'nu', contaNome: 'NuBank', quantidade: 1, total: 100, competencias: ['2026-12'] },
    ])

    const filtro: string = getFullList.mock.calls[0][0].filter
    expect(filtro).toContain("status = 'prevista'")
  })

  it('na véspera do fechamento (15/12) não dá baixa em nada da fatura de dezembro', async () => {
    getFullList.mockResolvedValue([oc('dez1', '2026-12')])
    const res = await baixarComprasDeFaturasFechadas({ hoje: '2026-12-15', contas })
    expect(baixar).not.toHaveBeenCalled()
    expect(res).toEqual([])
  })

  it('compras antigas de faturas já fechadas (ex.: Curso IA atrasado) também recebem baixa', async () => {
    getFullList.mockResolvedValue([oc('out', '2026-10'), oc('nov', '2026-11')])
    await baixarComprasDeFaturasFechadas({ hoje: '2026-12-10', contas })
    expect(baixar.mock.calls.map((c) => (c[0] as any).ocorrenciaId)).toEqual(['out', 'nov'])
  })

  it('ocorrência que outra tela já baixou (baixa devolve sem lançamento) não entra no total', async () => {
    getFullList.mockResolvedValue([oc('dez1', '2026-12')])
    baixar.mockImplementation(async () => ({ lancamento: null, ocorrencia: {} }) as any)
    const res = await baixarComprasDeFaturasFechadas({ hoje: '2026-12-20', contas })
    expect(res).toEqual([])
  })

  it('sem cartão de crédito cadastrado não consulta nada', async () => {
    const res = await baixarComprasDeFaturasFechadas({ hoje: '2026-12-20', contas: [sicredi] })
    expect(res).toEqual([])
    expect(getFullList).not.toHaveBeenCalled()
  })

  it('respeita o limite por execução', async () => {
    getFullList.mockResolvedValue([oc('a', '2026-10'), oc('b', '2026-10'), oc('c', '2026-10')])
    await baixarComprasDeFaturasFechadas({ hoje: '2026-12-20', contas, limite: 2 })
    expect(baixar).toHaveBeenCalledTimes(2)
  })
})

describe('resumoFaturasCartoes (faixa de cartões)', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  const montar = (compras: any[], pagamentos: any[], previstas: any[]) => {
    const chamadas: string[] = []
    vi.mocked(pb.collection).mockImplementation(((nome: string) => ({
      getFullList: vi.fn().mockImplementation(async (opts: any) => {
        chamadas.push(`${nome}: ${opts.filter}`)
        if (nome === 'despesas_ocorrencias') return previstas
        if (String(opts.filter).startsWith('(is_pagamento_fatura = true')) return pagamentos
        return compras
      }),
    })) as any)
    return chamadas
  }

  it('dia do fechamento: fatura de dezembro "Fechou hoje" com o total das compras', async () => {
    const chamadas = montar(
      [
        { id: 'l1', conta: 'nu', competencia: '2026-12', valor: 3000, fatura_paga: false },
        { id: 'l2', conta: 'nu', competencia: '2026-12', valor: 126.96, fatura_paga: false },
        { id: 'l3', conta: 'nu', competencia: '2027-01', valor: 50, fatura_paga: false },
      ],
      [],
      [oc('jan', '2027-01')],
    )

    const [r] = await resumoFaturasCartoes({ hoje: '2026-12-16', contas })

    expect(r.conta.id).toBe('nu')
    expect(r.situacao.tipo).toBe('fechou_hoje')
    expect(r.situacao.valor).toBe(3126.96)
    expect(r.fechada.competencia).toBe('2026-12')
    expect(r.fechada.itens.map((i) => i.id)).toEqual(['l1', 'l2'])
    expect(r.aberta.competencia).toBe('2027-01')
    expect(r.aberta.total).toBe(150) // 50 lançado + 100 previsto
    expect(chamadas).toHaveLength(3) // 3 consultas, sem uma por cartão
    expect(chamadas.join(' ')).toContain("conta = 'nu'")
    expect(chamadas.join(' ')).not.toContain("conta = 'sic'")
  })

  it('fatura paga mostra "Paga" com a data do último pagamento', async () => {
    montar(
      [{ id: 'l1', conta: 'nu', competencia: '2026-12', valor: 500, fatura_paga: true }],
      [
        {
          id: 'p1',
          cartao_fatura_conta: 'nu',
          competencia: '2026-12',
          valor: 500,
          data: '2026-12-18 12:00:00',
        },
      ],
      [],
    )
    const [r] = await resumoFaturasCartoes({ hoje: '2026-12-19', contas })
    expect(r.situacao.tipo).toBe('paga')
    expect(r.situacao.detalhe).toBe('Fatura de dezembro paga em 18/12')
    expect(r.fechada.itens).toEqual([])
    expect(r.fechada.pagamentoLancamentoId).toBe('p1')
  })

  it('sem cartão de crédito não consulta nada', async () => {
    const chamadas = montar([], [], [])
    expect(await resumoFaturasCartoes({ hoje: '2026-12-19', contas: [sicredi] })).toEqual([])
    expect(chamadas).toHaveLength(0)
  })
})
