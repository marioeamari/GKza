import { describe, expect, it } from 'vitest'
import type {
  PrecCanalModalidadeRecord,
  PrecPrecificacaoRecord,
  PrecProdutoRecord,
  PrecTaxaRecord,
} from '@/types/precificacao'
import { demonstrativoDoCenario } from './demonstrativoCenario'

const produto = {
  id: 'p1',
  sku: 'LIVRE-BLEVE-Q01',
  nome: 'Toalha Leve de Praia',
  tipo: 'revenda',
  custo_aquisicao_unitario: 10.4,
} as unknown as PrecProdutoRecord

const cenario = {
  id: 'c1',
  produto: 'p1',
  canal: 'shopee',
  modalidade: 'm1',
  status: 'aprovada',
  preco_aprovado: 28.8,
} as unknown as PrecPrecificacaoRecord

const taxa = (id: string, tipo_valor: string, valor: number, extra = {}) =>
  ({
    id,
    canal: 'shopee',
    nome: id,
    base_calculo: 'preco_anunciado',
    tipo_valor,
    valor,
    responsavel: 'vendedor',
    tipo_regra: 'comissao',
    financiado_por: 'vendedor',
    ...extra,
  }) as unknown as PrecTaxaRecord

const taxas = [
  taxa('comissao', 'percentual', 20),
  taxa('item', 'fixo', 4.5),
  taxa('ads', 'fixo', 0.5),
]
const modalidade = (tributos_config: object | null) =>
  ({
    id: 'm1',
    nome: 'S/N',
    canal: 'shopee',
    tributos_config,
  }) as unknown as PrecCanalModalidadeRecord

describe('demonstrativoDoCenario (tela Cenários = lucro gravado na aprovação)', () => {
  it('Simples Nacional: não desconta a guia do MEI (regressão: 4,97 em vez de 5,00)', () => {
    const d = demonstrativoDoCenario({
      cenario,
      produto,
      modalidade: modalidade({
        habilitado: true,
        regime_tributario: 'simples_nacional',
        aliquota_das_pct: 6.95,
        aliquota_icms_pct: 2.23,
      }),
      taxas,
    })
    expect(d.total_taxas_retidas_canal).toBe(10.76)
    expect(d.rateio_fixo_imposto_mes).toBe(0)
    expect(d.lucro_liquido).toBe(5)
  })

  it('MEI: rateia a guia e não cobra DAS/ICMS do Simples', () => {
    const d = demonstrativoDoCenario({
      cenario,
      produto,
      modalidade: modalidade({
        habilitado: true,
        regime_tributario: 'mei',
        das_imposto_total_mes: 76.5,
        pedidos_estimados_mes: 3000,
      }),
      taxas,
    })
    expect(d.total_tributos).toBe(0)
    expect(d.rateio_fixo_imposto_mes).toBe(0.03)
  })

  it('kit: soma o custo dos itens (regressão: kit mostrava lucro sem o custo das toalhas)', () => {
    const d = demonstrativoDoCenario({
      cenario: { ...cenario, preco_aprovado: 44.8 },
      produto: { ...produto, tipo: 'kit', custo_aquisicao_unitario: 0 },
      modalidade: modalidade(null),
      taxas,
      kit: {
        itens: [{ produto_id: 'f', nome: 'Folha', qtd_efetiva: 5, custo_unitario: 4.3 }],
        custos_adicionais: [],
      } as unknown as Parameters<typeof demonstrativoDoCenario>[0]['kit'],
    })
    // 44,80 - (20% + 5,00 de taxas) - 21,50 das toalhas
    expect(d.lucro_liquido).toBe(9.34)
  })

  it('usa só as taxas do canal e da modalidade do cenário', () => {
    const d = demonstrativoDoCenario({
      cenario,
      produto,
      modalidade: modalidade(null),
      taxas: [
        ...taxas,
        taxa('outra-modalidade', 'fixo', 9, { modalidade: 'm2' }),
        taxa('outro-canal', 'fixo', 9, { canal: 'kwai' }),
      ],
    })
    expect(d.total_taxas_retidas_canal).toBe(10.76)
  })
})
