/**
 * "Meu dia" (pedido do Mario, 24/12/2026): ao abrir o sistema, ver as contas a pagar
 * (atrasadas e de hoje) e a agenda. Dá para adiar o aviso por 1 ou 3 horas, mas ele
 * volta NO MESMO DIA enquanto houver conta pendente.
 */
import { dataOcorrenciaDeEvento, isOcorrenciaExcluida } from '@/lib/agendaRecorrencia'
import type { AgendaEvento, DespesaOcorrencia } from '@/types/domain'

/** Contas que o Mario paga à mão. Compra no crédito fica de fora: quem vence é a fatura. */
export function separarContas(
  ocorrencias: DespesaOcorrencia[],
  hoje: string,
  ehCompraNoCredito: (oc: DespesaOcorrencia) => boolean,
): { atrasadas: DespesaOcorrencia[]; deHoje: DespesaOcorrencia[] } {
  const abertas = ocorrencias
    .filter((oc) => oc.status === 'prevista' && oc.data_vencimento && !ehCompraNoCredito(oc))
    .sort((a, b) => a.data_vencimento.localeCompare(b.data_vencimento))
  return {
    atrasadas: abertas.filter((oc) => oc.data_vencimento.slice(0, 10) < hoje),
    deHoje: abertas.filter((oc) => oc.data_vencimento.slice(0, 10) === hoje),
  }
}

const partes = (dia: string) => dia.split('-').map(Number)
const diaDaSemana = (dia: string) => {
  const [a, m, d] = partes(dia)
  return new Date(Date.UTC(a, m - 1, d)).getUTCDay()
}

/** Hora local 'HH:mm' (São Paulo) de um evento; vazio quando é de dia inteiro. */
export function horaDoEvento(ev: Pick<AgendaEvento, 'data_inicio' | 'dia_inteiro'>): string {
  if (ev.dia_inteiro || !/[T ]/.test(ev.data_inicio)) return ''
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ev.data_inicio.replace(' ', 'T')))
}

/** Eventos ativos que acontecem no dia, inclusive séries e eventos de vários dias. */
export function eventosDoDia(eventos: AgendaEvento[], dia: string): AgendaEvento[] {
  return eventos
    .filter((ev) => {
      if (!ev.data_inicio || ev.status === 'cancelado') return false
      const inicio = dataOcorrenciaDeEvento(ev.data_inicio, ev.data_inicio.slice(0, 10))
      if (inicio > dia) return false
      const rec = ev.recorrencia && ev.recorrencia !== 'nenhuma' ? ev.recorrencia : null
      if (!rec) {
        if (inicio === dia) return true
        const fim = ev.data_fim ? dataOcorrenciaDeEvento(ev.data_fim, inicio) : inicio
        // Evento que acaba à meia-noite em ponto não ocupa o dia seguinte.
        const viraNoZero =
          !ev.dia_inteiro && !!ev.data_fim && horaDoEvento({ data_inicio: ev.data_fim }) === '00:00'
        return viraNoZero ? fim > dia : fim >= dia
      }
      if (isOcorrenciaExcluida(ev.recorrencia_excecoes, dia)) return false
      if (rec === 'diaria') return true
      if (rec === 'semanal') return diaDaSemana(inicio) === diaDaSemana(dia)
      if (rec === 'mensal') return inicio.slice(8) === dia.slice(8)
      return inicio.slice(5) === dia.slice(5)
    })
    .sort((a, b) => horaDoEvento(a).localeCompare(horaDoEvento(b)))
}

export interface Adiamento {
  dia: string // 'YYYY-MM-DD' em que foi adiado
  ate: number // instante do próximo aviso (ms)
}

/** Fim do dia de avisos, em São Paulo (UTC-3, sem horário de verão). */
const instante = (dia: string, hora: string) => new Date(`${dia}T${hora}:00-03:00`).getTime()

/**
 * Próximo aviso, sempre no mesmo dia: se 1h ou 3h passariam das 22h, avisa às 22h;
 * depois das 21h30, avisa no máximo às 23h30.
 */
export function adiar(agora: number, hoje: string, horas: number): Adiamento {
  const limite = instante(hoje, agora < instante(hoje, '21:30') ? '22:00' : '23:30')
  return { dia: hoje, ate: Math.min(agora + horas * 3600_000, Math.max(limite, agora + 600_000)) }
}

/** O aviso aparece se há algo a mostrar e não está adiado HOJE (adiamento de ontem não vale). */
export function deveAvisar(params: {
  agora: number
  hoje: string
  adiamento: Adiamento | null
  temContas: boolean
  temEventos: boolean
  eventosVistos: boolean
}): boolean {
  const { agora, hoje, adiamento, temContas, temEventos, eventosVistos } = params
  if (!temContas && (!temEventos || eventosVistos)) return false
  return !adiamento || adiamento.dia !== hoje || agora >= adiamento.ate
}

const CHAVE = 'gkza_meu_dia_adiado'
const CHAVE_VISTO = 'gkza_meu_dia_eventos_vistos'

export function lerAdiamento(): Adiamento | null {
  try {
    const a = JSON.parse(localStorage.getItem(CHAVE) || 'null')
    return a && typeof a.dia === 'string' && typeof a.ate === 'number' ? a : null
  } catch {
    return null
  }
}
export function salvarAdiamento(a: Adiamento) {
  try {
    localStorage.setItem(CHAVE, JSON.stringify(a))
  } catch {
    /* sem armazenamento: o aviso volta na próxima abertura */
  }
}
export function lerEventosVistos(hoje: string): boolean {
  try {
    return localStorage.getItem(CHAVE_VISTO) === hoje
  } catch {
    return false
  }
}
export function salvarEventosVistos(hoje: string) {
  try {
    localStorage.setItem(CHAVE_VISTO, hoje)
  } catch {
    /* ignora */
  }
}
