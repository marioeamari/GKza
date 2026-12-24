import { CheckCircle2, CreditCard, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { formatCurrency } from '@/lib/format'
import type { FaturaAntiga, FaturaDoCartao, ResumoFaturaCartao } from '@/services/cartoesFatura'
import { nomeMesCompetencia, type SituacaoCartao } from '@/lib/cartaoSituacao'
import type { Conta } from '@/types/domain'

/** Confirmação mostrada logo depois de pagar uma fatura. */
export interface ConfirmacaoPagamentoFatura {
  cartaoNome: string
  mes: string // 'dezembro'
  valor: number
  contaPagadoraNome: string
  data: string // 'YYYY-MM-DD'
  parcial: boolean
  restante: number
}

const TOM: Record<SituacaoCartao['tom'], { caixa: string; selo: string; valor: string }> = {
  neutro: {
    caixa: 'border-border bg-white',
    selo: 'bg-muted text-muted-foreground',
    valor: 'text-foreground',
  },
  aviso: {
    caixa: 'border-amber-300 bg-amber-50',
    selo: 'bg-amber-500 text-white',
    valor: 'text-amber-900',
  },
  perigo: {
    caixa: 'border-destructive/40 bg-destructive/5',
    selo: 'bg-destructive text-white',
    valor: 'text-destructive',
  },
  sucesso: {
    caixa: 'border-emerald-300 bg-success-subtle',
    selo: 'bg-success text-white',
    valor: 'text-success',
  },
}

const fmtDataCurta = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`

/**
 * Faixa no topo de Despesas com a situação de cada cartão de crédito
 * (pedido do Mario, 17/12/2026): aberta, fechou hoje, vence em X dias, vence hoje,
 * atrasada ou paga — e o botão para pagar a fatura fechada.
 */
export function CartoesSituacaoFaixa({
  resumos,
  antigas = [],
  podeRegistrar = true,
  onPagar,
  confirmacao,
  onFecharConfirmacao,
}: {
  resumos: ResumoFaturaCartao[]
  /** Faturas anteriores que ainda têm valor em aberto. */
  antigas?: FaturaAntiga[]
  podeRegistrar?: boolean
  onPagar: (conta: Conta, fatura: FaturaDoCartao) => void
  confirmacao?: ConfirmacaoPagamentoFatura | null
  onFecharConfirmacao?: () => void
}) {
  if (resumos.length === 0 && antigas.length === 0 && !confirmacao) return null

  return (
    <section className="space-y-3" aria-label="Situação dos cartões de crédito">
      {confirmacao && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-2xl border border-emerald-300 bg-success-subtle p-4"
        >
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-success text-white">
            <CheckCircle2 className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-bold text-success">
              {confirmacao.parcial
                ? `Pagamento da fatura de ${confirmacao.mes} do ${confirmacao.cartaoNome} registrado`
                : `Fatura de ${confirmacao.mes} do ${confirmacao.cartaoNome} paga`}
            </p>
            <p className="text-sm text-success">
              {formatCurrency(confirmacao.valor)} saiu do {confirmacao.contaPagadoraNome} em{' '}
              {fmtDataCurta(confirmacao.data)}
              {confirmacao.parcial
                ? ` · faltam ${formatCurrency(confirmacao.restante)}`
                : ' · compras quitadas'}
            </p>
          </div>
          {onFecharConfirmacao && (
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-success"
              onClick={onFecharConfirmacao}
              aria-label="Fechar aviso"
            >
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      )}

      {resumos.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {resumos.map((r) => {
            const s = r.situacao
            const tom = TOM[s.tom]
            return (
              <div
                key={r.conta.id}
                data-testid={`cartao-situacao-${r.conta.id}`}
                className={`rounded-2xl border p-4 shadow-soft ${tom.caixa}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2 font-bold text-foreground">
                    <CreditCard className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <span className="truncate">{r.conta.nome}</span>
                  </span>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-xs font-bold ${tom.selo}`}
                  >
                    {s.tipo === 'paga' && <CheckCircle2 className="h-3.5 w-3.5" />}
                    {s.rotulo}
                  </span>
                </div>
                <p className={`mt-2 text-xl font-extrabold tabular-nums ${tom.valor}`}>
                  {formatCurrency(s.valor)}
                </p>
                <p className="text-xs text-muted-foreground">{s.detalhe}</p>
                {podeRegistrar && s.tipo === 'aberta' && r.aberta.restante > 0.01 && (
                  <button
                    type="button"
                    className="mt-2 text-xs font-semibold text-muted-foreground hover:text-primary hover:underline"
                    onClick={() => onPagar(r.conta, r.aberta)}
                  >
                    Pagar adiantado
                  </button>
                )}
                {podeRegistrar && s.podePagar && (
                  <Button
                    size="sm"
                    className="mt-3 w-full"
                    variant={s.tom === 'perigo' ? 'destructive' : 'default'}
                    onClick={() => onPagar(r.conta, r.fechada)}
                  >
                    Pagar fatura
                  </Button>
                )}
              </div>
            )
          })}
        </div>
      )}

      {antigas.length > 0 && (
        <details className="rounded-2xl border border-border bg-white p-4 shadow-soft">
          <summary className="cursor-pointer text-sm font-bold">
            Faturas anteriores em aberto ({antigas.length})
          </summary>
          <ul className="mt-2 divide-y divide-border">
            {antigas.map(({ conta, fatura }) => (
              <li
                key={`${conta.id}_${fatura.competencia}`}
                className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
              >
                <span>
                  <strong>{conta.nome}</strong> · {nomeMesCompetencia(fatura.competencia)}/
                  {fatura.competencia.slice(0, 4)}
                  <span className="block text-xs text-muted-foreground">
                    {fatura.semPagamentoRegistrado
                      ? 'Sem pagamento registrado'
                      : `Pago ${formatCurrency(fatura.pago)} de ${formatCurrency(fatura.total)}`}
                  </span>
                </span>
                <span className="flex items-center gap-3">
                  <span className="font-bold tabular-nums">{formatCurrency(fatura.restante)}</span>
                  {podeRegistrar && (
                    <Button size="sm" variant="outline" onClick={() => onPagar(conta, fatura)}>
                      Registrar pagamento
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}

      <Link
        to="/contas#historico-faturas"
        className="inline-block text-xs font-semibold text-primary hover:underline"
      >
        Ver histórico de pagamentos
      </Link>
    </section>
  )
}
