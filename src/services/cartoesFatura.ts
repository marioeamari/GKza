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
  somarMesesCompetencia,
  type SituacaoCartao,
} from '@/lib/cartaoSituacao'
import type { CartaoFaturaCiclo } from '@/lib/cartao-fatura'
import { contasDaFatura, ehCompraDaFatura } from '@/lib/faturas'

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

export interface FaturaDoCartao {
  competencia: string
  ciclo: CartaoFaturaCiclo
  total: number
  pago: number
  restante: number
  creditoAnterior: number
  semPagamentoRegistrado: boolean
  ultimoPagamento: string | null
  pagamentoLancamentoId: string | null
  /** Compras (lançamentos) ainda não quitadas, para o pagamento. */
  itens: Lancamento[]
}

export interface ResumoFaturaCartao {
  conta: Conta
  situacao: SituacaoCartao
  fechada: FaturaDoCartao
  aberta: FaturaDoCartao
}

const filtroOu = (campo: string, valores: string[], prefixo: string) => ({
  expr: `(${valores.map((_, i) => `${campo} = {:${prefixo}${i}}`).join(' || ')})`,
  params: Object.fromEntries(valores.map((v, i) => [`${prefixo}${i}`, v])),
})

const EXPAND_METODO = 'despesas_ocorrencias_via_lancamento.compromisso.metodo_pagamento'
const CAMPOS_COMPRA =
  'id,conta,competencia,valor,status,fatura_paga,fatura_pagamento_id,data,descricao,tipo,' +
  'is_pagamento_fatura,cartao_fatura_conta,created,updated,expand'

/** Compras no crédito e pagamentos (com descontos) dos cartões num conjunto de meses. */
async function lerFaturas(ids: string[], filtroMeses: { expr: string; params: any }) {
  const fContas = filtroOu('conta', ids, 'c')
  const fCartao = filtroOu('cartao_fatura_conta', ids, 'k')
  const [compras, pagamentos] = await Promise.all([
    pb.collection<Lancamento>('lancamentos').getFullList({
      filter: pb.filter(
        `${fContas.expr} && ${filtroMeses.expr} && is_pagamento_fatura != true && cartao_fatura_conta = ''`,
        { ...fContas.params, ...filtroMeses.params },
      ),
      expand: EXPAND_METODO,
      fields: CAMPOS_COMPRA,
    }),
    pb.collection<Lancamento>('lancamentos').getFullList({
      filter: pb.filter(
        `(is_pagamento_fatura = true || tipo = 'receita') && ${fCartao.expr} && ${filtroMeses.expr}`,
        { ...fCartao.params, ...filtroMeses.params },
      ),
      fields: 'id,cartao_fatura_conta,competencia,valor,data,is_pagamento_fatura,tipo',
      sort: 'data',
    }),
  ])
  return { compras: compras.filter(ehCompraDaFatura), pagamentos }
}

function montarFatura(
  conta: Conta,
  competencia: string,
  dados: { compras: Lancamento[]; pagamentos: Lancamento[] },
  previstas: DespesaOcorrencia[] = [],
): FaturaDoCartao {
  const compras = dados.compras.filter((l) => l.conta === conta.id && l.competencia === competencia)
  const pagamentos = dados.pagamentos.filter(
    (p) => p.cartao_fatura_conta === conta.id && p.competencia === competencia,
  )
  const previsto = previstas
    .filter((o) => o.competencia === competencia)
    .reduce((t, o) => t + (Number(o.valor_previsto) || 0), 0)
  // Desconto completa a fatura, mas a data e o vínculo são do pagamento de verdade
  const ultimo = pagamentos.filter((p) => p.tipo !== 'receita').at(-1)
  return {
    competencia,
    ciclo: cicloDaCompetencia(conta, competencia),
    ...contasDaFatura(compras, pagamentos, previsto),
    ultimoPagamento: ultimo ? String(ultimo.data).slice(0, 10) : null,
    pagamentoLancamentoId: ultimo?.id || null,
    itens: compras.filter((l) => l.fatura_paga !== true),
  }
}

/** Resumo da última fatura fechada e da aberta de cada cartão de crédito. */
export async function resumoFaturasCartoes(params: {
  hoje: string
  contas: Conta[]
}): Promise<ResumoFaturaCartao[]> {
  const cartoes = params.contas.filter(ehContaCartaoCredito)
  if (cartoes.length === 0) return []
  const contasPorId = new Map(params.contas.map((c) => [c.id, c]))
  const base = cartoes.map((conta) => ({
    conta,
    compAberta: competenciaAberta(conta, params.hoje),
    compFechada: competenciaUltimaFechada(conta, params.hoje),
  }))
  const meses = [...new Set(base.flatMap((b) => [b.compAberta, b.compFechada]))]
  const fMeses = filtroOu('competencia', meses, 'm')

  const [dados, previstas] = await Promise.all([
    lerFaturas(
      cartoes.map((c) => c.id),
      fMeses,
    ),
    pb.collection<DespesaOcorrencia>('despesas_ocorrencias').getFullList({
      filter: pb.filter(`status = 'prevista' && ${fMeses.expr}`, fMeses.params),
      expand: 'compromisso,compromisso.metodo_pagamento',
    }),
  ])

  return base.map(({ conta, compAberta, compFechada }) => {
    const previstasDoCartao = previstas.filter(
      (oc) => cartaoDaOcorrencia(oc, contasPorId)?.id === conta.id,
    )
    const fechada = montarFatura(conta, compFechada, dados, previstasDoCartao)
    const aberta = montarFatura(conta, compAberta, dados, previstasDoCartao)
    return {
      conta,
      fechada,
      aberta,
      situacao: situacaoCartao({
        hoje: params.hoje,
        fechada: {
          ...fechada,
          dataFechamento: fechada.ciclo.dataFechamento,
          dataVencimento: fechada.ciclo.dataVencimento,
        },
        aberta: { ...aberta, dataFechamento: aberta.ciclo.dataFechamento },
      }),
    }
  })
}

export interface FaturaAntiga {
  conta: Conta
  fatura: FaturaDoCartao
}

/**
 * Faturas anteriores à última fechada que ainda têm valor em aberto (últimos 12 meses).
 * Sem isto, a fatura sumia do quadro quando a seguinte fechava.
 */
export async function faturasAntigasEmAberto(params: {
  hoje: string
  contas: Conta[]
}): Promise<FaturaAntiga[]> {
  const cartoes = params.contas.filter(ehContaCartaoCredito)
  if (cartoes.length === 0) return []
  const mes = params.hoje.slice(0, 7)
  const dados = await lerFaturas(
    cartoes.map((c) => c.id),
    {
      expr: '(competencia >= {:de} && competencia < {:ate})',
      params: { de: somarMesesCompetencia(mes, -12), ate: mes },
    },
  )
  return cartoes
    .flatMap((conta) => {
      const ultima = competenciaUltimaFechada(conta, params.hoje)
      const meses = new Set(
        dados.compras
          .filter((l) => l.conta === conta.id && l.competencia && l.competencia < ultima)
          .map((l) => l.competencia as string),
      )
      return [...meses].map((m) => ({ conta, fatura: montarFatura(conta, m, dados) }))
    })
    .filter(({ fatura }) => fatura.restante > 0.01)
    .sort((a, b) => b.fatura.competencia.localeCompare(a.fatura.competencia))
}

/**
 * Fatura já paga por inteiro com compra ainda pendente (paga adiantada, ou em duas partes):
 * marca a compra como quitada. Não mexe em saldo.
 */
export async function quitarComprasDeFaturasPagas(resumos: ResumoFaturaCartao[]) {
  let quitadas = 0
  for (const { fechada } of resumos) {
    if (!fechada.pagamentoLancamentoId || fechada.restante > 0.01) continue
    for (const item of fechada.itens) {
      await pb.collection('lancamentos').update(item.id, {
        fatura_paga: true,
        fatura_pagamento_id: fechada.pagamentoLancamentoId,
        status: 'pago',
      })
      quitadas++
    }
  }
  return quitadas
}

export interface PagamentoDeFatura {
  id: string
  cartaoId: string
  cartaoNome: string
  contaPagadora: string
  competencia: string
  data: string
  valor: number
  juros: number
  desconto: number
}

/** Histórico dos pagamentos de fatura, do mais novo para o mais antigo. */
export async function historicoPagamentosFaturas(): Promise<PagamentoDeFatura[]> {
  const registros = await pb.collection<Lancamento>('lancamentos').getFullList({
    filter: "cartao_fatura_conta != ''",
    expand: 'conta,cartao_fatura_conta',
    sort: '-data,-created',
  })
  const doPagamento = (id: string, tipo: string) =>
    registros
      .filter((r) => !r.is_pagamento_fatura && r.fatura_pagamento_id === id && r.tipo === tipo)
      .reduce((t, r) => t + r.valor, 0)
  return registros
    .filter((r) => r.is_pagamento_fatura)
    .map((r) => ({
      id: r.id,
      cartaoId: r.cartao_fatura_conta || '',
      cartaoNome: r.expand?.cartao_fatura_conta?.nome || 'Cartão',
      contaPagadora: r.expand?.conta?.nome || '—',
      competencia: r.competencia || '',
      data: String(r.data).slice(0, 10),
      valor: r.valor,
      juros: doPagamento(r.id, 'despesa'),
      desconto: doPagamento(r.id, 'receita'),
    }))
}
