/**
 * Regras de fatura combinadas com o Mario em 24/12/2026 (funções puras).
 *
 * A mesma conta pode ser cartão E conta do dia a dia (caso do Sicred). Por isso:
 * - só entra na fatura o que foi comprado no CRÉDITO; Pix, boleto e débito ficam fora;
 * - compra no crédito não mexe no saldo: o dinheiro sai uma vez só, no pagamento da fatura.
 */
import type { Conta, Lancamento } from '@/types/domain'
import { isMetodoCredito } from '@/lib/metodoCredito'

const centavos = (v: number) => Math.round(v * 100) / 100
const somar = (lista: Array<{ valor?: number }>) =>
  centavos(lista.reduce((t, l) => t + (Number(l.valor) || 0), 0))

/** Desconto ou estorno do banco que completou a fatura: não é dinheiro que entrou. */
export const ehDescontoFatura = (l: Lancamento) =>
  l.tipo === 'receita' && !!l.cartao_fatura_conta && !l.is_pagamento_fatura

/** Método do compromisso ligado ao lançamento (null quando não há como saber). */
function metodoDoLancamento(l: Lancamento) {
  const via = l.expand?.despesas_ocorrencias_via_lancamento as any
  const compromisso = (Array.isArray(via) ? via[0] : via)?.expand?.compromisso
  return {
    compromisso,
    metodo: compromisso?.expand?.metodo_pagamento || compromisso?.metodo_pagamento || null,
  }
}

/** Pix, boleto, débito…: o dinheiro já saiu na hora, nunca espera a fatura. */
export function pagoForaDoCredito(l: Lancamento): boolean {
  const { metodo } = metodoDoLancamento(l)
  return !!metodo && !isMetodoCredito(metodo)
}

/** Lançamento da conta do cartão que faz parte da fatura (compra no crédito). */
export function ehCompraDaFatura(l: Lancamento): boolean {
  // Pagamento, juros e desconto de fatura apontam para o cartão em cartao_fatura_conta
  if (l.is_pagamento_fatura || l.cartao_fatura_conta || l.tipo === 'receita') return false
  // Antes de 24/12/2026 o pagamento da fatura marcava boleto e Pix como quitados por engano:
  // o método vale mais que a marca.
  if (pagoForaDoCredito(l)) return false
  const { compromisso, metodo } = metodoDoLancamento(l)
  if (l.fatura_paga === true || metodo) return true
  // Sem método no compromisso = crédito (mesma regra da baixa); lançamento avulso já
  // pago saiu do saldo na hora, então não é da fatura.
  return !!compromisso || l.status !== 'pago'
}

/** Lançamento anterior ao "saldo a partir de" da conta: fica no histórico, fora do saldo. */
export const antesDoSaldo = (conta: Pick<Conta, 'saldo_desde'> | undefined, data: string) =>
  !!conta?.saldo_desde && !!data && data.slice(0, 10) < conta.saldo_desde.slice(0, 10)

/** Saldo da conta: inicial + entradas − saídas, sem contar a compra e o pagamento em dobro. */
export function saldoDaConta(
  conta: Pick<Conta, 'id' | 'saldo_inicial' | 'saldo_desde'>,
  lancamentos: Lancamento[],
): number {
  const movimento = lancamentos.reduce((t, l) => {
    if (l.conta !== conta.id || l.status !== 'pago') return t
    if (antesDoSaldo(conta, String(l.data || ''))) return t
    if (ehDescontoFatura(l)) return t
    if (l.fatura_paga === true && ehCompraDaFatura(l)) return t
    return t + (l.tipo === 'receita' ? l.valor : -l.valor)
  }, 0)
  return centavos((conta.saldo_inicial || 0) + movimento)
}

export interface ContasDaFatura {
  total: number
  pago: number
  restante: number
  /** Parte já paga que não coube em nenhuma compra; soma no próximo pagamento. */
  creditoAnterior: number
  semPagamentoRegistrado: boolean
}

/** Total, pago e restante de uma fatura (previsto = compras ainda não lançadas). */
export function contasDaFatura(
  compras: Lancamento[],
  pagamentos: Lancamento[],
  previsto = 0,
): ContasDaFatura {
  const total = centavos(somar(compras) + previsto)
  const quitadas = somar(compras.filter((l) => l.fatura_paga === true))
  const registrado = somar(pagamentos)
  const pago = Math.max(registrado, quitadas)
  return {
    total,
    pago,
    restante: Math.max(0, centavos(total - pago)),
    creditoAnterior: Math.max(0, centavos(registrado - quitadas)),
    semPagamentoRegistrado: total > 0.01 && pago <= 0.01,
  }
}
