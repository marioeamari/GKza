import { Clock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { formatCurrency } from '@/lib/format'
import { diasEntre } from '@/lib/cartaoSituacao'
import type { DespesaOcorrencia } from '@/types/domain'

export const OPCOES_DIAS_PROXIMAS = [1, 3, 5, 7, 10, 15, 30]
export const DIAS_PROXIMAS_PADRAO = 7
const CHAVE_DIAS = 'despesas_dias_proximas'

/** Dias do quadro amarelo, guardados NESTE aparelho (escolha do Mario, 17/12/2026). */
export function lerDiasProximas(): number {
  try {
    const v = Number(localStorage.getItem(CHAVE_DIAS))
    return OPCOES_DIAS_PROXIMAS.includes(v) ? v : DIAS_PROXIMAS_PADRAO
  } catch {
    return DIAS_PROXIMAS_PADRAO
  }
}

export function salvarDiasProximas(dias: number) {
  try {
    localStorage.setItem(CHAVE_DIAS, String(dias))
  } catch {
    /* navegador sem armazenamento: vale só nesta visita */
  }
}

/**
 * Despesas que vencem de hoje até hoje + N dias, ainda não pagas.
 * Compras no crédito ficam de fora: quem vence é a fatura (faixa de cartões).
 */
export function filtrarProximasDespesas(
  ocorrencias: DespesaOcorrencia[],
  hoje: string,
  dias: number,
  ehCompraNoCredito: (oc: DespesaOcorrencia) => boolean,
): DespesaOcorrencia[] {
  return ocorrencias
    .filter((oc) => {
      if (oc.status !== 'prevista' || !oc.data_vencimento) return false
      const d = diasEntre(hoje, oc.data_vencimento.slice(0, 10))
      return d >= 0 && d <= dias && !ehCompraNoCredito(oc)
    })
    .sort((a, b) => (a.data_vencimento || '').localeCompare(b.data_vencimento || ''))
}

export function prazoVencimento(hoje: string, vencimento: string): string {
  const d = diasEntre(hoje, vencimento.slice(0, 10))
  if (d <= 0) return 'vence hoje'
  if (d === 1) return 'vence amanhã'
  return `vence em ${d} dias`
}

/** Quadro amarelo "Vencem nos próximos N dias", acima do quadro de atrasadas. */
export function ProximasDespesasQuadro({
  ocorrencias,
  hoje,
  dias,
  onDiasChange,
  onBaixar,
}: {
  ocorrencias: DespesaOcorrencia[]
  hoje: string
  dias: number
  onDiasChange: (dias: number) => void
  onBaixar: (oc: DespesaOcorrencia) => void
}) {
  const total = ocorrencias.reduce((t, oc) => t + (Number(oc.valor_previsto) || 0), 0)

  return (
    <section
      aria-label="Próximas despesas"
      className="mt-6 rounded-2xl border border-amber-300 bg-amber-50 p-4 shadow-soft"
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-bold text-amber-900">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-amber-500 text-white">
            <Clock className="h-4 w-4" />
          </span>
          <label htmlFor="dias-proximas">Vencem nos próximos</label>
          <select
            id="dias-proximas"
            value={dias}
            onChange={(e) => onDiasChange(Number(e.target.value))}
            className="h-8 rounded-md border border-amber-300 bg-white px-2 text-sm font-bold text-amber-900"
          >
            {OPCOES_DIAS_PROXIMAS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <span>{dias === 1 ? 'dia' : 'dias'}</span>
        </div>
        <span className="text-sm font-bold text-amber-900">
          {ocorrencias.length} {ocorrencias.length === 1 ? 'despesa' : 'despesas'} ·{' '}
          {formatCurrency(total)}
        </span>
      </div>

      {ocorrencias.length === 0 ? (
        <p className="py-2 text-sm text-amber-900/80">Nada vence neste período.</p>
      ) : (
        <ul className="divide-y divide-amber-200">
          {ocorrencias.map((oc) => {
            const comp: any = (oc as any).expand?.compromisso
            const metodo: any = comp?.expand?.metodo_pagamento
            return (
              <li
                key={oc.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
              >
                <span className="min-w-0">
                  <span className="font-semibold text-foreground">
                    {comp?.descricao || 'Despesa'}
                    {oc.numero_parcela ? ` (${oc.numero_parcela}/${oc.total_parcelas})` : ''}
                  </span>
                  <span className="text-xs text-amber-900/80">
                    {metodo?.nome ? ` · ${metodo.nome}` : ''} ·{' '}
                    {prazoVencimento(hoje, oc.data_vencimento || hoje)}
                  </span>
                </span>
                <span className="flex items-center gap-3">
                  <span className="font-bold tabular-nums text-amber-900">
                    {formatCurrency(Number(oc.valor_previsto) || 0)}
                  </span>
                  <Button size="sm" variant="outline" className="h-7" onClick={() => onBaixar(oc)}>
                    Baixar
                  </Button>
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
