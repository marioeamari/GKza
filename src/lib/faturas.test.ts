import { describe, expect, it } from 'vitest'
import type { Lancamento } from '@/types/domain'
import { contasDaFatura, ehCompraDaFatura, saldoDaConta } from './faturas'

const l = (x: Record<string, unknown>) =>
  ({ conta: 'sic', tipo: 'despesa', status: 'pago', valor: 100, ...x }) as unknown as Lancamento
const comMetodo = (metodo: object | undefined, x: Record<string, unknown> = {}) =>
  l({
    expand: {
      despesas_ocorrencias_via_lancamento: [
        { expand: { compromisso: { id: 'c', expand: { metodo_pagamento: metodo } } } },
      ],
    },
    ...x,
  })

describe('o que entra na fatura (24/12/2026)', () => {
  it('crédito entra, mesmo gravado como pago; Pix e boleto não', () => {
    expect(ehCompraDaFatura(comMetodo({ nome: 'Crédito', tipo: 'cartao' }))).toBe(true)
    expect(ehCompraDaFatura(comMetodo({ nome: 'Pix', tipo: 'pix' }))).toBe(false)
    expect(ehCompraDaFatura(comMetodo({ nome: 'Boleto', tipo: 'boleto' }))).toBe(false)
    expect(ehCompraDaFatura(comMetodo(undefined))).toBe(true)
  })
  it('boleto marcado como quitado por engano não vira compra e desconta uma vez do saldo', () => {
    const boleto = comMetodo({ nome: 'Boleto', tipo: 'boleto' }, { fatura_paga: true })
    expect(ehCompraDaFatura(boleto)).toBe(false)
    expect(saldoDaConta({ id: 'sic', saldo_inicial: 1000 }, [boleto])).toBe(900)
  })
  it('avulso: pendente entra; já pago saiu do saldo na hora e não entra', () => {
    expect(ehCompraDaFatura(l({ status: 'pendente' }))).toBe(true)
    expect(ehCompraDaFatura(l({}))).toBe(false)
  })
  it('pagamento, juros, desconto e receita não são compra', () => {
    expect(ehCompraDaFatura(l({ is_pagamento_fatura: true, status: 'pendente' }))).toBe(false)
    expect(ehCompraDaFatura(l({ cartao_fatura_conta: 'nu', status: 'pendente' }))).toBe(false)
    expect(ehCompraDaFatura(l({ tipo: 'receita', status: 'pendente' }))).toBe(false)
  })
})

describe('saldo da conta', () => {
  it('compra quitada pela fatura não desconta de novo; pagamento, juros e Pix descontam', () => {
    const saldo = saldoDaConta({ id: 'sic', saldo_inicial: 1000 }, [
      l({ valor: 300, fatura_paga: true }),
      l({ valor: 300, is_pagamento_fatura: true, cartao_fatura_conta: 'sic' }),
      l({ valor: 10, cartao_fatura_conta: 'sic' }),
      l({ valor: 50 }),
      l({ valor: 20, tipo: 'receita', cartao_fatura_conta: 'sic' }),
      l({ valor: 200, tipo: 'receita' }),
      l({ valor: 999, status: 'pendente' }),
      l({ valor: 999, conta: 'outra' }),
    ])
    expect(saldo).toBe(840)
  })
})

describe('total, pago e restante da fatura', () => {
  it('sem pagamento, parcial com sobra e paga a mais', () => {
    const compras = [l({ valor: 100, fatura_paga: true }), l({ valor: 200 })]
    expect(contasDaFatura([l({ valor: 200 })], [])).toMatchObject({
      restante: 200,
      semPagamentoRegistrado: true,
    })
    expect(contasDaFatura(compras, [l({ valor: 150 })])).toMatchObject({
      restante: 150,
      creditoAnterior: 50,
      semPagamentoRegistrado: false,
    })
    expect(contasDaFatura(compras, [l({ valor: 310 })]).restante).toBe(0)
  })
})
