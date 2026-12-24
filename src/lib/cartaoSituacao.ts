/**
 * Situação das faturas de cartão (pedido do Mario, 17/12/2026).
 *
 * Funções puras: datas de fechamento/vencimento de uma competência, qual fatura está
 * aberta e qual fechou por último, se uma compra no crédito já pode ter baixa automática
 * e o rótulo que a faixa de cartões mostra (aberta, fechou hoje, vence em X dias,
 * vence hoje, atrasada, paga).
 *
 * Regra da fatura (16/12/2026): compra antes do dia do fechamento fica na fatura do mês;
 * no dia do fechamento ou depois, vai para a seguinte. Ou seja, no DIA do fechamento a
 * fatura daquela competência já está FECHADA.
 */
import type { Conta } from '@/types/domain'
import { calcularFaturaCartao, type CartaoFaturaCiclo } from '@/lib/cartao-fatura'

/** Soma (ou subtrai) meses de uma competência 'YYYY-MM'. */
export function somarMesesCompetencia(competencia: string, meses: number): string {
  const [y, m] = competencia.split('-').map(Number)
  const d = new Date(y, m - 1 + meses, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

/** Soma dias a uma data 'YYYY-MM-DD' (sem fuso). */
export function somarDias(dataStr: string, dias: number): string {
  const [y, m, d] = dataStr.slice(0, 10).split('-').map(Number)
  const dt = new Date(y, m - 1, d + dias)
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
}

/** Diferença em dias inteiros (b - a) entre duas datas 'YYYY-MM-DD'. */
export function diasEntre(a: string, b: string): number {
  const [ya, ma, da] = a.slice(0, 10).split('-').map(Number)
  const [yb, mb, db] = b.slice(0, 10).split('-').map(Number)
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86400000)
}

/** Data de fechamento real de uma competência (dia que não existe no mês = último dia). */
export function dataFechamentoCompetencia(diaFechamento: number, competencia: string): string {
  const [y, m] = competencia.split('-').map(Number)
  const ultimoDia = new Date(y, m, 0).getDate()
  const dia = Math.min(Math.max(1, Math.floor(diaFechamento)), ultimoDia)
  return `${competencia}-${String(dia).padStart(2, '0')}`
}

/**
 * Ciclo completo (fechamento, vencimento, início) de uma competência de fatura.
 * Usa a véspera do fechamento, que sempre pertence a esse ciclo.
 */
export function cicloDaCompetencia(conta: Conta, competencia: string): CartaoFaturaCiclo {
  const fech = Number(conta.dia_fechamento) || 0
  const vespera = somarDias(dataFechamentoCompetencia(fech, competencia), -1)
  return calcularFaturaCartao(conta, vespera)
}

/** Competência da fatura ABERTA hoje (a que recebe uma compra feita hoje). */
export function competenciaAberta(conta: Conta, hoje: string): string {
  return calcularFaturaCartao(conta, hoje.slice(0, 10)).competencia
}

/** Competência da última fatura FECHADA até hoje (a anterior à aberta). */
export function competenciaUltimaFechada(conta: Conta, hoje: string): string {
  return somarMesesCompetencia(competenciaAberta(conta, hoje), -1)
}

/** A fatura dessa competência já fechou (hoje é o dia do fechamento ou depois)? */
export function faturaJaFechou(conta: Conta, competencia: string, hoje: string): boolean {
  const fech = Number(conta.dia_fechamento) || 0
  if (fech <= 0) return false
  return hoje.slice(0, 10) >= dataFechamentoCompetencia(fech, competencia)
}

/**
 * Data a gravar como "data da compra" na baixa automática de uma compra no crédito.
 * Parcela 1 (ou avulsa) com data de compra dentro do ciclo → a própria data da compra.
 * Demais (parcelas seguintes, assinaturas) → véspera do fechamento (último dia do ciclo),
 * que mantém o lançamento dentro da fatura certa também para telas que agrupam pela data.
 */
export function dataBaixaAutomaticaCredito(params: {
  conta: Conta
  competencia: string
  dataCompra?: string | null
  numeroParcela?: number | null
}): string {
  const ciclo = cicloDaCompetencia(params.conta, params.competencia)
  const vespera = somarDias(ciclo.dataFechamento, -1)
  const compra = params.dataCompra ? String(params.dataCompra).slice(0, 10) : ''
  const parcela = Number(params.numeroParcela) || 0
  if (compra && parcela <= 1 && compra >= ciclo.dataInicioCiclo && compra <= vespera) {
    return compra
  }
  return vespera
}

export type TipoSituacaoCartao =
  | 'aberta'
  | 'fechou_hoje'
  | 'vence_em'
  | 'vence_hoje'
  | 'atrasada'
  | 'paga'

export interface SituacaoCartao {
  tipo: TipoSituacaoCartao
  /** Tom visual: neutro, aviso (amarelo), perigo (vermelho) ou sucesso (verde). */
  tom: 'neutro' | 'aviso' | 'perigo' | 'sucesso'
  rotulo: string
  /** Linha de detalhe (datas, prazo, pagamento). */
  detalhe: string
  /** Valor principal mostrado no cartão. */
  valor: number
  /** Competência da fatura a que o rótulo se refere. */
  competencia: string
  /** Pode pagar agora (fatura fechada com saldo em aberto). */
  podePagar: boolean
  /** Quanto falta pagar da fatura fechada (0 quando paga). */
  restante: number
}

const fmtData = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`
const fmtValor = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 })
const MESES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
]
/** 'YYYY-MM' → 'dezembro' */
export const nomeMesCompetencia = (competencia: string) =>
  MESES[Number(competencia.slice(5, 7)) - 1] || competencia
const prazo = (dias: number) => (dias === 1 ? 'amanhã' : `em ${dias} dias`)
const TOLERANCIA = 0.01

/**
 * Rótulo da faixa de cartões. Regras:
 * - Fatura fechada com saldo em aberto: fechou hoje → vence em X dias → vence hoje → atrasada.
 * - Fatura fechada e paga: "Paga" (verde) até o dia do vencimento dela.
 * - Depois disso, ou se a fechada estava zerada: mostra a fatura aberta (fecha em X dias).
 */
export function situacaoCartao(params: {
  hoje: string
  fechada: {
    competencia: string
    dataFechamento: string
    dataVencimento: string
    total: number
    pago: number
    ultimoPagamento?: string | null
  }
  aberta: { competencia: string; dataFechamento: string; total: number; pago?: number }
}): SituacaoCartao {
  const hoje = params.hoje.slice(0, 10)
  const f = params.fechada
  const total = Math.round(f.total * 100) / 100
  const pago = Math.round(f.pago * 100) / 100
  const restante = Math.max(0, Math.round((total - pago) * 100) / 100)
  const venc = f.dataVencimento.slice(0, 10)

  if (total > TOLERANCIA && restante > TOLERANCIA) {
    const parcial = pago > TOLERANCIA ? ` · pago ${fmtValor(pago)} de ${fmtValor(total)}` : ''
    const base = {
      valor: restante,
      competencia: f.competencia,
      podePagar: true,
      restante,
    }
    const diasVenc = diasEntre(hoje, venc)
    if (hoje === f.dataFechamento.slice(0, 10)) {
      return {
        ...base,
        tipo: 'fechou_hoje',
        tom: 'aviso',
        rotulo: 'Fechou hoje',
        detalhe: `Vence ${fmtData(venc)} · ${diasVenc === 0 ? 'hoje' : `faltam ${diasVenc} ${diasVenc === 1 ? 'dia' : 'dias'}`}${parcial}`,
      }
    }
    if (diasVenc > 0) {
      return {
        ...base,
        tipo: 'vence_em',
        tom: 'aviso',
        rotulo: `Vence ${prazo(diasVenc)}`,
        detalhe: `Fechou ${fmtData(f.dataFechamento)} · vence ${fmtData(venc)}${parcial}`,
      }
    }
    if (diasVenc === 0) {
      return {
        ...base,
        tipo: 'vence_hoje',
        tom: 'perigo',
        rotulo: 'Vence hoje',
        detalhe: `Fechou ${fmtData(f.dataFechamento)}${parcial}`,
      }
    }
    return {
      ...base,
      tipo: 'atrasada',
      tom: 'perigo',
      rotulo: 'Atrasada',
      detalhe: `Venceu ${fmtData(venc)} · há ${-diasVenc} ${-diasVenc === 1 ? 'dia' : 'dias'}${parcial}`,
    }
  }

  if (total > TOLERANCIA && hoje <= venc) {
    return {
      tipo: 'paga',
      tom: 'sucesso',
      rotulo: 'Paga',
      detalhe: f.ultimoPagamento
        ? `Fatura de ${nomeMesCompetencia(f.competencia)} paga em ${fmtData(f.ultimoPagamento)}`
        : `Fatura de ${nomeMesCompetencia(f.competencia)} paga`,
      valor: total,
      competencia: f.competencia,
      podePagar: false,
      restante: 0,
    }
  }

  const a = params.aberta
  const diasFech = diasEntre(hoje, a.dataFechamento)
  return {
    tipo: 'aberta',
    tom: 'neutro',
    rotulo: 'Aberta',
    detalhe: `Fecha ${fmtData(a.dataFechamento)} · ${diasFech <= 0 ? 'hoje' : prazo(diasFech).replace('em ', 'faltam ')}${(a.pago || 0) > TOLERANCIA ? ` · já pago ${fmtValor(a.pago || 0)}` : ''}`,
    valor: Math.round(a.total * 100) / 100,
    competencia: a.competencia,
    podePagar: false,
    restante: 0,
  }
}
