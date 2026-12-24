// "Saldo a partir de" (Mario, 24/12/2026): recomeçar em 01/01/2027 sem apagar o histórico.
import { describe, expect, it } from 'vitest'
import type { Lancamento } from '@/types/domain'
import { saldoDaConta } from './faturas'

const l = (data: string, valor: number, x: Record<string, unknown> = {}) =>
  ({ conta: 'c', tipo: 'despesa', status: 'pago', data, valor, ...x }) as unknown as Lancamento

describe('saldo a partir de', () => {
  const historico = [
    l('2026-10-05 12:00:00.000Z', 10000, { tipo: 'receita' }),
    l('2026-12-31 23:59:59.000Z', 300),
    l('2027-01-01 00:00:00.000Z', 50),
    l('2027-01-02 12:00:00.000Z', 200, { tipo: 'receita' }),
  ]
  it('conta do próprio dia em diante e ignora o que veio antes', () => {
    const conta = { id: 'c', saldo_inicial: 1000, saldo_desde: '2027-01-01 12:00:00.000Z' }
    expect(saldoDaConta(conta, historico)).toBe(1150)
  })
  it('sem data, soma tudo como antes', () => {
    expect(saldoDaConta({ id: 'c', saldo_inicial: 1000 }, historico)).toBe(10850)
    expect(saldoDaConta({ id: 'c', saldo_inicial: 1000, saldo_desde: '' }, historico)).toBe(10850)
  })
  it('compra de dezembro no crédito: só o pagamento da fatura em janeiro desconta', () => {
    const conta = { id: 'c', saldo_inicial: 1000, saldo_desde: '2027-01-01 12:00:00.000Z' }
    const compra = l('2026-12-20 12:00:00.000Z', 80, {
      fatura_paga: true,
      expand: {
        despesas_ocorrencias_via_lancamento: [
          {
            expand: {
              compromisso: {
                id: 'x',
                expand: { metodo_pagamento: { nome: 'Crédito', tipo: 'cartao' } },
              },
            },
          },
        ],
      },
    })
    const pagamento = l('2027-01-13 12:00:00.000Z', 80, {
      is_pagamento_fatura: true,
      cartao_fatura_conta: 'c',
    })
    expect(saldoDaConta(conta, [compra, pagamento])).toBe(920)
  })
})
