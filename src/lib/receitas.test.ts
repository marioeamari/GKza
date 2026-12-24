import { describe, expect, it } from 'vitest'
import {
  categoriaSugerida,
  dadosLancamentoReceita,
  descricaoReceita,
  origemDaDescricao,
  receitaVazia,
  validarReceita,
  type ReceitaForm,
} from './receitas'
import type { Categoria } from '@/types/domain'

const form = (p: Partial<ReceitaForm> = {}): ReceitaForm => ({
  ...receitaVazia('2026-12-24', 'c1'),
  valor: 100,
  origem: 'Shopee',
  categoria: 'k1',
  ...p,
})

describe('receitas', () => {
  it('é sempre dinheiro que já entrou: paga, no mês da data', () => {
    const d = dadosLancamentoReceita(form({ data: '2026-10-30', valor: 10.005 }))
    expect(d).toMatchObject({
      status: 'pago',
      tipo: 'receita',
      competencia: '2026-10',
      descricao: 'Saque Shopee',
      data: '2026-10-30 12:00:00.000Z',
    })
  })

  it('descrição e origem vão e voltam sem perder nada', () => {
    for (const [t, o] of [
      ['canal', 'Mercado Livre'],
      ['cliente', 'Ana Souza'],
      ['cliente', ''],
      ['outro', 'Repasse Shopee · conta 0'],
    ] as const)
      expect(origemDaDescricao(descricaoReceita(t, o))).toEqual({ tipoOrigem: t, origem: o })
  })

  it('avisa o que falta, em português simples', () => {
    expect(validarReceita(form())).toBeNull()
    expect(validarReceita(form({ valor: 0 }))).toMatch('valor')
    expect(validarReceita(form({ origem: ' ' }))).toMatch('canal')
    expect(validarReceita(form({ tipoOrigem: 'cliente', origem: '' }))).toBeNull()
    expect(validarReceita(form({ tipoOrigem: 'outro', origem: '' }))).toMatch('do que é')
    expect(validarReceita(form({ conta: '' }))).toMatch('conta')
    expect(validarReceita(form({ data: '' }))).toMatch('data')
    expect(validarReceita(form({ categoria: '' }))).toMatch('categoria')
    expect(validarReceita(form({ categoria: '' }), false)).toBeNull()
  })

  it('sugere só categoria de receita', () => {
    const cats = [
      { id: 'd', nome: 'Vendas Marketplace', tipo: 'despesa' },
      { id: 'v', nome: 'Vendas Diretas', tipo: 'receita' },
      { id: 'm', nome: 'Vendas Marketplace', tipo: 'receita' },
    ] as Categoria[]
    expect(categoriaSugerida('canal', cats)).toBe('m')
    expect(categoriaSugerida('cliente', cats)).toBe('v')
    expect(categoriaSugerida('outro', cats)).toBe('')
  })
})
