import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Undo2 } from 'lucide-react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { useToast } from '@/hooks/use-toast'
import { apiMessage } from '@/lib/api-error'
import { nomeMesCompetencia } from '@/lib/cartaoSituacao'
import { formatCurrency, formatDate } from '@/lib/format'
import { historicoPagamentosFaturas, type PagamentoDeFatura } from '@/services/cartoesFatura'
import { financeService } from '@/services/finance'

/** Histórico dos pagamentos de fatura, com a opção de desfazer (Mario, 24/12/2026). */
export function HistoricoFaturas({
  podeDesfazer,
  onMudou,
}: {
  podeDesfazer: boolean
  onMudou: () => void
}) {
  const { toast } = useToast()
  const { hash } = useLocation()
  const ref = useRef<HTMLElement>(null)
  const [pagamentos, setPagamentos] = useState<PagamentoDeFatura[] | null>(null)
  const [falhou, setFalhou] = useState(false)
  const [desfazer, setDesfazer] = useState<PagamentoDeFatura | null>(null)

  const carregar = useCallback(async () => {
    try {
      setPagamentos(await historicoPagamentosFaturas())
      setFalhou(false)
    } catch {
      setFalhou(true)
    }
  }, [])
  useEffect(() => {
    carregar()
  }, [carregar])
  useEffect(() => {
    if (pagamentos && hash === '#historico-faturas') ref.current?.scrollIntoView()
  }, [pagamentos, hash])

  const confirmar = async () => {
    if (!desfazer) return
    try {
      await financeService.estornarPagamentoFaturaCartao({
        pagamentoLancamentoId: desfazer.id,
        cartaoContaId: desfazer.cartaoId,
        competencia: desfazer.competencia,
      })
      toast({ title: 'Pagamento desfeito', description: 'A fatura voltou a ficar em aberto.' })
      onMudou()
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Não foi possível desfazer',
        description: apiMessage(err),
      })
    } finally {
      setDesfazer(null)
      carregar()
    }
  }

  return (
    <section
      ref={ref}
      id="historico-faturas"
      className="mt-8 scroll-mt-20 rounded-2xl border border-border bg-white p-4 shadow-soft"
    >
      <h2 className="font-bold">Histórico de pagamentos de fatura</h2>
      {falhou ? (
        <p className="mt-2 text-sm text-destructive">
          Não foi possível carregar o histórico.{' '}
          <button type="button" className="font-bold underline" onClick={carregar}>
            Tentar de novo
          </button>
        </p>
      ) : !pagamentos ? (
        <p className="mt-2 text-sm text-muted-foreground">Carregando…</p>
      ) : pagamentos.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">
          Nenhum pagamento registrado. Registre em Despesas, no quadro dos cartões.
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-border">
          {pagamentos.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <span className="text-sm">
                <strong>{p.cartaoNome}</strong> · {nomeMesCompetencia(p.competencia)}/
                {p.competencia.slice(0, 4)}
                <span className="block text-xs text-muted-foreground">
                  Pago em {formatDate(p.data)} · saiu de {p.contaPagadora}
                  {p.juros > 0 && ` · juros ${formatCurrency(p.juros)}`}
                  {p.desconto > 0 && ` · desconto ${formatCurrency(p.desconto)}`}
                </span>
              </span>
              <span className="flex items-center gap-2">
                <span className="font-bold tabular-nums">{formatCurrency(p.valor + p.juros)}</span>
                {podeDesfazer && (
                  <Button size="sm" variant="ghost" onClick={() => setDesfazer(p)}>
                    <Undo2 className="mr-1 h-3.5 w-3.5" /> Desfazer
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}

      <AlertDialog open={!!desfazer} onOpenChange={(aberto) => !aberto && setDesfazer(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Desfazer este pagamento?</AlertDialogTitle>
            <AlertDialogDescription>
              {desfazer &&
                `${formatCurrency(desfazer.valor + desfazer.juros)} voltam para ${desfazer.contaPagadora} e a fatura de ${nomeMesCompetencia(desfazer.competencia)} do ${desfazer.cartaoNome} volta a ficar em aberto.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={confirmar}>Desfazer pagamento</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}
