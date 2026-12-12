import { describe, expect, it } from 'vitest'
import {
  agruparPendencias,
  calcularPeriodo,
  filtroPeriodo,
  lerVendasPlanilha,
  normalizarDataPlanilha,
  resumirVendas,
  type VendaLucro,
} from './lucroVendas'

// Lucro por venda — ETAPA 6, fase 2 (tela). O cálculo do lucro de cada venda é
// do servidor e está testado em pocketbase/tests/lucro-vendas.test.ts.

function venda(p: Partial<VendaLucro>): VendaLucro {
  return {
    id: 'v',
    data_venda: '2026-12-10 12:00:00.000Z',
    canal: 'shopee',
    canal_nome: 'Shopee',
    pedido: 'P1',
    sku_canal: 'B122',
    quantidade: 1,
    produto: 'bts',
    preco_unitario: 29.9,
    lucro_unitario: 4,
    lucro_total: 4,
    situacao: 'ok',
    ...p,
  }
}

describe('calcularPeriodo', () => {
  const sabado = new Date(2026, 11, 12) // 12/12/2026, sábado

  it('hoje e ontem', () => {
    expect(calcularPeriodo('hoje', sabado)).toEqual({ inicio: '2026-12-12', fim: '2026-12-12' })
    expect(calcularPeriodo('ontem', sabado)).toEqual({ inicio: '2026-12-11', fim: '2026-12-11' })
  })

  it('semana de segunda a domingo', () => {
    expect(calcularPeriodo('semana', sabado)).toEqual({ inicio: '2026-12-07', fim: '2026-12-13' })
    const domingo = new Date(2026, 11, 13)
    expect(calcularPeriodo('semana', domingo)).toEqual({ inicio: '2026-12-07', fim: '2026-12-13' })
    const segunda = new Date(2026, 11, 14)
    expect(calcularPeriodo('semana', segunda)).toEqual({ inicio: '2026-12-14', fim: '2026-12-20' })
  })

  it('mês inteiro, inclusive fevereiro', () => {
    expect(calcularPeriodo('mes', sabado)).toEqual({ inicio: '2026-12-01', fim: '2026-12-31' })
    expect(calcularPeriodo('mes', new Date(2028, 1, 10))).toEqual({
      inicio: '2028-02-01',
      fim: '2028-02-29',
    })
  })

  it('intervalo informado (corrige ordem invertida)', () => {
    expect(
      calcularPeriodo('intervalo', sabado, { inicio: '2026-12-20', fim: '2026-12-01' }),
    ).toEqual({
      inicio: '2026-12-01',
      fim: '2026-12-20',
    })
  })

  it('filtroPeriodo cobre o dia inteiro', () => {
    expect(filtroPeriodo({ inicio: '2026-12-01', fim: '2026-12-07' }).params).toEqual({
      ini: '2026-12-01 00:00:00.000Z',
      fim: '2026-12-07 23:59:59.999Z',
    })
  })
})

describe('resumirVendas', () => {
  it('totais por canal e por produto; pendentes só contam unidades', () => {
    const r = resumirVendas([
      venda({ pedido: 'P1', quantidade: 2, lucro_total: 8 }),
      venda({
        pedido: 'P2',
        canal: 'tiktok',
        canal_nome: 'TikTok Shop',
        quantidade: 3,
        lucro_unitario: 5,
        lucro_total: 15,
      }),
      venda({
        pedido: 'P2',
        canal: 'tiktok',
        canal_nome: 'TikTok Shop',
        sku_canal: 'X',
        produto: '',
        quantidade: 1,
        lucro_total: 0,
        situacao: 'sem_vinculo',
      }),
    ])
    expect(r.total).toEqual({ pedidos: 2, unidades: 6, receita: 149.5, lucro: 23, pendentes: 1 })
    expect(r.porCanal.map((c) => [c.canalNome, c.lucro, c.pedidos, c.pendentes])).toEqual([
      ['TikTok Shop', 15, 1, 1],
      ['Shopee', 8, 1, 0],
    ])
    expect(r.porProduto).toHaveLength(1)
    expect(r.porProduto[0]).toMatchObject({ produto: 'bts', unidades: 5, lucro: 23 })
    expect(r.porProduto[0].porCanal).toEqual({
      shopee: { unidades: 2, lucro: 8 },
      tiktok: { unidades: 3, lucro: 15 },
    })
  })

  it('canal desconhecido agrupa pelo nome', () => {
    const r = resumirVendas([
      venda({ canal: '', canal_nome: 'Kwai', situacao: 'canal_desconhecido', produto: '' }),
    ])
    expect(r.porCanal[0]).toMatchObject({ canalNome: 'Kwai', pendentes: 1, lucro: 0 })
  })
})

describe('agruparPendencias', () => {
  it('agrupa por tipo e ordena por unidades', () => {
    const p = agruparPendencias([
      venda({ situacao: 'sem_vinculo', sku_canal: 'B122', produto: '', quantidade: 1 }),
      venda({
        situacao: 'sem_vinculo',
        sku_canal: 'b122',
        produto: '',
        quantidade: 4,
        pedido: 'P9',
      }),
      venda({
        situacao: 'sem_vinculo',
        sku_canal: 'B122',
        canal: 'tiktok',
        canal_nome: 'TikTok Shop',
        produto: '',
        quantidade: 1,
      }),
      venda({ situacao: 'sem_preco', quantidade: 2 }),
      venda({ situacao: 'escolher_modalidade', quantidade: 1 }),
      venda({ situacao: 'canal_desconhecido', canal: '', canal_nome: 'Kwai', produto: '' }),
      venda({ situacao: 'ok', quantidade: 50 }),
    ])
    expect(p.map((x) => [x.situacao, x.unidades, x.vendas])).toEqual([
      ['sem_vinculo', 5, 2],
      ['sem_preco', 2, 1],
      ['sem_vinculo', 1, 1],
      ['escolher_modalidade', 1, 1],
      ['canal_desconhecido', 1, 1],
    ])
  })
})

describe('lerVendasPlanilha', () => {
  it('aceita os nomes de coluna do modelo, soma linhas repetidas e aponta as inválidas', () => {
    const r = lerVendasPlanilha([
      {
        'Data da venda': '10/12/2026',
        Canal: 'Shopee',
        'Nº do pedido': '251210ABC',
        SKU: 'B122',
        Quantidade: 2,
      },
      {
        'Data da venda': '2026-12-10',
        Canal: 'shopee',
        'Nº do pedido': '251210ABC',
        SKU: 'b122',
        Quantidade: '1',
      },
      { 'Data da venda': '', Canal: 'Shopee', 'Nº do pedido': 'X', SKU: 'Y', Quantidade: 1 },
      { 'Data da venda': '', Canal: '', 'Nº do pedido': '', SKU: '', Quantidade: '' },
      { Data: 46001, Loja: 'SHEIN', Pedido: 'S1', Codigo: 'Z9', Qtd: 1 },
    ])
    expect(r.vendas).toEqual([
      {
        data_venda: '2026-12-10',
        canal: 'Shopee',
        pedido: '251210ABC',
        sku: 'B122',
        quantidade: 3,
      },
      { data_venda: '2025-12-10', canal: 'SHEIN', pedido: 'S1', sku: 'Z9', quantidade: 1 },
    ])
    expect(r.ignoradas).toEqual([4])
  })

  it('normalizarDataPlanilha', () => {
    expect(normalizarDataPlanilha('2026-12-10T08:00:00')).toBe('2026-12-10')
    expect(normalizarDataPlanilha('1/2/2026')).toBe('2026-02-01')
    expect(normalizarDataPlanilha('ontem')).toBe('')
  })
})
