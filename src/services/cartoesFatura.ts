/**
 * Faturas de cartão: baixa automática no fechamento e resumo da situação de cada cartão.
 * Pedido do Mario (17/12/2026):
 * - Compra no crédito já foi paga ao vendedor na hora da compra. Ninguém dá baixa uma por
 *   uma: quando a fatura FECHA, as compras previstas daquele ciclo viram pagas sozinhas e o
 *   lançamento fica PENDENTE na fatura (o dinheiro só sai quando a fatura é paga).
 * - A tela Despesas mostra, no topo, a situação de cada cartão (aberta, fechou hoje,
 *   vence em X dias, vence hoje, atrasada, paga).
 */
import pb from '@/lib/pocketbase/client'
import type { Conta, DespesaOcorrencia, Lancamento } from '@/types/domain'
import { contaAceitaCredito, despesasService, isMetodoCredito } from './despesas'
import {
  cicloDaCompetencia,
  competenciaAberta,
  competenciaUltimaFechada,
  dataBaixaAutomaticaCredito,
  faturaJaFechou,
  situacaoCartao,
  somarDias,
  type SituacaoCartao,
} from '@/lib/cartaoSituacao'
import type { CartaoFaturaCiclo } from '@/lib/cartao-fatura'

/** Conta que funciona como cartão de crédito (aceita crédito e tem dia de fechamento). */
export function ehContaCartaoCredito(conta?: Conta | null): boolean {
  if (!conta) return false
  if ((conta as any).ativa === false) return false
  const fech = Number((conta as any).dia_fechamento)
  return !isNaN(fech) && fech > 0 && (conta.tipo === 'cartao' || contaAceitaCredito(conta))
}

/**
 * Cartão de crédito em que a ocorrência cai, ou null se ela não é compra no crédito.
 * Sem método de pagamento no compromisso conta como crédito (mesma regra da baixa).
 */
export function cartaoDaOcorrencia(
  oc: DespesaOcorrencia,
  contasPorId: Map<string, Conta>,
): Conta | null {
  const comp: any = (oc as any).expand?.compromisso
  const contaId = (oc as any).conta || comp?.conta_padrao
  const conta = contaId ? contasPorId.get(contaId) : undefined
  if (!conta || !ehContaCartaoCredito(conta)) return null
  const metodoId = comp?.metodo_pagamento
  if (metodoId) {
    const metodoObj = comp?.expand?.metodo_pagamento
    if (!isMetodoCredito(metodoObj || metodoId)) return null
  }
  return conta
}

export interface ResultadoBaixaAutomatica {
  contaId: string
  contaNome: string
  quantidade: number
  total: number
  competencias: string[]
}

/**
 * Dá baixa automática nas compras no crédito cujas faturas já fecharam.
 * Usa a MESMA baixa da tela (despesasService.baixarOcorrencia) debitando no próprio
 * cartão: ocorrência paga + lançamento pendente na fatura. Ocorrência que já não está
 * prevista (outra tela/aparelho deu baixa antes) é ignorada.
 */
export async function baixarComprasDeFaturasFechadas(params: {
  hoje: string
  contas: Conta[]
  limite?: number
}): Promise<ResultadoBaixaAutomatica[]> {
  const contasPorId = new Map(params.contas.map((c) => [c.id, c]))
  if (!params.contas.some(ehContaCartaoCredito)) return []

  // A fatura vence no máximo ~40 dias depois do fechamento; tudo que pode ter fechado
  // até hoje tem vencimento até hoje + 45 dias.
  const ate = `${somarDias(params.hoje, 45)} 23:59:59`
  const previstas = await pb.collection<DespesaOcorrencia>('despesas_ocorrencias').getFullList({
    filter: pb.filter("status = 'prevista' && data_vencimento <= {:ate}", { ate }),
    sort: 'data_vencimento',
    expand: 'compromisso,compromisso.metodo_pagamento',
  })

  const limite = params.limite ?? 150
  const porConta = new Map<string, ResultadoBaixaAutomatica>()
  let feitas = 0
  for (const oc of previstas) {
    if (feitas >= limite) break
    const cartao = cartaoDaOcorrencia(oc, contasPorId)
    if (!cartao || !oc.competencia) continue
    if (!faturaJaFechou(cartao, oc.competencia, params.hoje)) continue

    const comp: any = (oc as any).expand?.compromisso || {}
    const valor = Number(oc.valor_previsto) || 0
    const descricao = `${comp.descricao || 'Despesa'}${
      oc.numero_parcela ? ` (${oc.numero_parcela}/${oc.total_parcelas})` : ''
    }`
    const resultado = await despesasService.baixarOcorrencia({
      ocorrenciaId: oc.id,
      valorPago: valor,
      dataPagamento: dataBaixaAutomaticaCredito({
        conta: cartao,
        competencia: oc.competencia,
        dataCompra: comp.data_inicio,
        numeroParcela: oc.numero_parcela,
      }),
      contaId: cartao.id,
      categoriaId:
        typeof comp.categoria === 'string' ? comp.categoria : comp.categoria?.id || undefined,
      empresaId: (oc as any).empresa || comp.empresa || undefined,
      pessoaId: comp.pessoa || undefined,
      descricao,
      observacoes: `Baixa automática no fechamento da fatura ${oc.competencia} — ${cartao.nome}`,
      apenasSePrevista: true,
    })
    if (!resultado || !resultado.lancamento) continue
    feitas++
    const atual = porConta.get(cartao.id) || {
      contaId: cartao.id,
      contaNome: cartao.nome,
      quantidade: 0,
      total: 0,
      competencias: [],
    }
    atual.quantidade++
    atual.total = Math.round((atual.total + valor) * 100) / 100
    if (!atual.competencias.includes(oc.competencia)) atual.competencias.push(oc.competencia)
    porConta.set(cartao.id, atual)
  }
  return [...porConta.values()]
}

export interface ResumoFaturaCartao {
  conta: Conta
  situacao: SituacaoCartao
  fechada: {
    competencia: string
    ciclo: CartaoFaturaCiclo
    total: number
    pago: number
    ultimoPagamento: string | null
    pagamentoLancamentoId: string | null
    /** Compras (lançamentos) da fatura fechada, para o pagamento. */
    itens: Lancamento[]
  }
  aberta: { competencia: string; ciclo: CartaoFaturaCiclo; total: number }
}

/** Resumo da última fatura fechada e da aberta de cada cartão de crédito. */
export async function resumoFaturasCartoes(params: {
  hoje: string
  contas: Conta[]
}): Promise<ResumoFaturaCartao[]> {
  const cartoes = params.contas.filter(ehContaCartaoCredito)
  if (cartoes.length === 0) return []
  const contasPorId = new Map(params.contas.map((c) => [c.id, c]))

  const base = cartoes.map((conta) => {
    const compAberta = competenciaAberta(conta, params.hoje)
    const compFechada = competenciaUltimaFechada(conta, params.hoje)
    return { conta, compAberta, compFechada }
  })
  const competencias = [...new Set(base.flatMap((b) => [b.compAberta, b.compFechada]))]
  const ids = cartoes.map((c) => c.id)

  const filtroOu = (campo: string, valores: string[], prefixo: string) => {
    const partes = valores.map((_, i) => `${campo} = {:${prefixo}${i}}`)
    const p: Record<string, string> = {}
    valores.forEach((v, i) => (p[`${prefixo}${i}`] = v))
    return { expr: `(${partes.join(' || ')})`, params: p }
  }
  const fContas = filtroOu('conta', ids, 'c')
  const fCartaoPag = filtroOu('cartao_fatura_conta', ids, 'k')
  const fComps = filtroOu('competencia', competencias, 'm')

  const [compras, pagamentos, previstas] = await Promise.all([
    pb.collection<Lancamento>('lancamentos').getFullList({
      filter: pb.filter(`${fContas.expr} && ${fComps.expr} && is_pagamento_fatura != true`, {
        ...fContas.params,
        ...fComps.params,
      }),
      fields:
        'id,conta,competencia,valor,status,fatura_paga,fatura_pagamento_id,data,descricao,tipo,created,updated',
    }),
    pb.collection<Lancamento>('lancamentos').getFullList({
      filter: pb.filter(`is_pagamento_fatura = true && ${fCartaoPag.expr} && ${fComps.expr}`, {
        ...fCartaoPag.params,
        ...fComps.params,
      }),
      fields: 'id,cartao_fatura_conta,competencia,valor,data',
      sort: 'data',
    }),
    pb.collection<DespesaOcorrencia>('despesas_ocorrencias').getFullList({
      filter: pb.filter(`status = 'prevista' && ${fComps.expr}`, fComps.params),
      expand: 'compromisso,compromisso.metodo_pagamento',
    }),
  ])

  const soma = (lista: Array<{ valor?: number; valor_previsto?: number }>) =>
    Math.round(lista.reduce((t, x) => t + (Number(x.valor ?? x.valor_previsto) || 0), 0) * 100) /
    100

  return base.map(({ conta, compAberta, compFechada }) => {
    const previstasDoCartao = previstas.filter(
      (oc) => cartaoDaOcorrencia(oc, contasPorId)?.id === conta.id,
    )
    const comprasFechada = compras.filter(
      (l) => l.conta === conta.id && l.competencia === compFechada,
    )
    const comprasAberta = compras.filter(
      (l) => l.conta === conta.id && l.competencia === compAberta,
    )
    const pagFechada = pagamentos.filter(
      (p) => (p as any).cartao_fatura_conta === conta.id && p.competencia === compFechada,
    )
    const totalFechada =
      soma(comprasFechada) + soma(previstasDoCartao.filter((o) => o.competencia === compFechada))
    const pagoPorPagamentos = soma(pagFechada)
    // Faturas antigas (sem lançamento de pagamento): vale o que está marcado como pago
    const pagoPorItens = soma(comprasFechada.filter((l) => (l as any).fatura_paga === true))
    const pago = Math.max(pagoPorPagamentos, pagoPorItens)
    const ultimo = pagFechada.length
      ? String(pagFechada[pagFechada.length - 1].data).slice(0, 10)
      : null
    const cicloFechada = cicloDaCompetencia(conta, compFechada)
    const cicloAberta = cicloDaCompetencia(conta, compAberta)
    const totalAberta =
      soma(comprasAberta) + soma(previstasDoCartao.filter((o) => o.competencia === compAberta))

    return {
      conta,
      situacao: situacaoCartao({
        hoje: params.hoje,
        fechada: {
          competencia: compFechada,
          dataFechamento: cicloFechada.dataFechamento,
          dataVencimento: cicloFechada.dataVencimento,
          total: totalFechada,
          pago,
          ultimoPagamento: ultimo,
        },
        aberta: {
          competencia: compAberta,
          dataFechamento: cicloAberta.dataFechamento,
          total: totalAberta,
        },
      }),
      fechada: {
        competencia: compFechada,
        ciclo: cicloFechada,
        total: totalFechada,
        pago,
        ultimoPagamento: ultimo,
        pagamentoLancamentoId: pagFechada.length ? pagFechada[pagFechada.length - 1].id : null,
        itens: comprasFechada.filter((l) => (l as any).fatura_paga !== true),
      },
      aberta: { competencia: compAberta, ciclo: cicloAberta, total: totalAberta },
    }
  })
}
