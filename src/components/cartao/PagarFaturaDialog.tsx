import { useEffect, useState } from 'react'
import { CheckCircle2, CreditCard, LoaderCircle } from 'lucide-react'

import { MoneyInput } from '@/components/MoneyInput'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useToast } from '@/hooks/use-toast'
import { apiMessage } from '@/lib/api-error'
import { calcularEstadoCicloFatura, type FaturaCartaoGroup } from '@/lib/cartao-fatura'
import { formatCurrency, formatDate, getLocalDateStr } from '@/lib/format'
import { financeService } from '@/services/finance'
import { ContaContextoWarning } from '@/components/ContaContextoWarning'
import type { Categoria, Conta } from '@/types/domain'

interface PagarFaturaDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  fatura: FaturaCartaoGroup | null
  contas: Conta[]
  categorias: Categoria[]
  /** Recebe o resumo do pagamento para a confirmação na tela (17/12/2026). */
  onSuccess?: (info?: {
    valor: number
    data: string
    contaPagadoraId: string
    parcial: boolean
    restante: number
  }) => void
}

export function PagarFaturaDialog({
  open,
  onOpenChange,
  fatura,
  contas,
  categorias,
  onSuccess,
}: PagarFaturaDialogProps) {
  const { toast } = useToast()
  const [submitting, setSubmitting] = useState(false)
  const [valorPago, setValorPago] = useState<number>(0)
  const [dataPagamento, setDataPagamento] = useState<string>('')
  const [contaPagadoraId, setContaPagadoraId] = useState<string>('')
  const [categoriaId, setCategoriaId] = useState<string>('')
  const [observacao, setObservacao] = useState<string>('')
  const [juros, setJuros] = useState<number>(0)
  const [darPorQuitada, setDarPorQuitada] = useState(false)

  const estado = fatura
    ? fatura.estadoCiclo ||
      calcularEstadoCicloFatura({
        totalFatura: fatura.totalFatura,
        ocorrencias: fatura.itens,
      })
    : null

  const isJaQuitada = estado?.status === 'pago'
  const valorRestanteSugerido = estado ? estado.valorRestante : fatura?.totalFatura || 0

  useEffect(() => {
    if (open && fatura) {
      // Sugere o valor RESTANTE quando há pagamento prévio, ou o total se nada foi pago
      const valorInicial =
        estado && estado.totalPago > 0 ? estado.valorRestante : fatura.totalFatura
      setValorPago(valorInicial)
      setObservacao('')
      setJuros(0)
      setDarPorQuitada(false)

      // Sugere a data de vencimento da fatura ou hoje
      const hoje = getLocalDateStr()
      const dataSugerida =
        fatura.dataVencimento && fatura.dataVencimento <= hoje ? fatura.dataVencimento : hoje
      setDataPagamento(dataSugerida)

      // Conta em branco de propósito: o Mario escolhe sempre (24/12/2026)
      setContaPagadoraId('')

      // Sugere categoria de despesa relacionada a cartão ou utilitários
      const cat =
        categorias.find(
          (c) =>
            c.tipo === 'despesa' &&
            (c.nome.toLowerCase().includes('cart') ||
              c.nome.toLowerCase().includes('fatura') ||
              c.nome.toLowerCase().includes('utilit')),
        )?.id ||
        categorias.find((c) => c.tipo === 'despesa')?.id ||
        ''
      setCategoriaId(cat)
    }
  }, [open, fatura, categorias])

  if (!fatura) return null

  // Contas pagadoras universais: qualquer conta ativa pode pagar (bancária, caixa, cartão, marketplace)
  const contasPagadoras = contas.filter((c) => c.ativa || c.id === contaPagadoraId)
  const semContasAtivas = contasPagadoras.length === 0

  // O valor pago é o que saiu do banco; os juros são uma parte dele
  const restanteAtual = estado ? estado.valorRestante : fatura.totalFatura
  const principal = Math.round((valorPago - juros) * 100) / 100
  const diferencaValor = Math.round((restanteAtual - principal) * 100) / 100
  const isPagamentoParcial = diferencaValor > 0.009
  const isPagamentoMaior = diferencaValor < -0.009
  const desconto = darPorQuitada && isPagamentoParcial ? diferencaValor : 0

  const handlePagar = async (e: React.FormEvent) => {
    e.preventDefault()

    if (isJaQuitada) {
      toast({
        variant: 'destructive',
        title: 'Fatura já liquidada',
        description:
          'Esta fatura já se encontra liquidada. Para alterar, desfaça o pagamento em Contas & Cartões → Histórico de pagamentos.',
      })
      return
    }

    const valorEfetivo = valorPago

    if (valorEfetivo <= 0) {
      toast({
        variant: 'destructive',
        title: 'Valor inválido',
        description: 'Informe o valor real pago da fatura.',
      })
      return
    }

    if (principal <= 0) {
      toast({
        variant: 'destructive',
        title: 'Juros maiores que o pagamento',
        description: 'Os juros fazem parte do valor pago e precisam ser menores que ele.',
      })
      return
    }

    if (!contaPagadoraId) {
      toast({
        variant: 'destructive',
        title: 'Selecione a conta pagadora',
        description: 'Escolha de qual conta saiu o recurso para o pagamento.',
      })
      return
    }

    if (!dataPagamento) {
      toast({
        variant: 'destructive',
        title: 'Data obrigatória',
        description: 'Informe a data efetiva em que o pagamento foi realizado.',
      })
      return
    }

    setSubmitting(true)
    try {
      const dateObj = new Date(fatura.dataFechamento + 'T12:00:00')
      const mesExtenso = dateObj.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
      const descricaoFatura = `Fatura ${mesExtenso} — ${fatura.conta.nome}`

      await financeService.pagarFaturaCartao({
        cartaoContaId: fatura.conta.id,
        competencia: fatura.competencia,
        valorPago: principal,
        juros,
        desconto,
        creditoAnterior: fatura.creditoAnterior,
        dataPagamento,
        contaPagadoraId,
        descricaoFatura,
        categoriaId: categoriaId || undefined,
        observacoes: observacao.trim() || undefined,
        itens: fatura.itens.map((it) => ({
          id: it.id,
          valor: it.valor,
          data: it.data,
          created: it.created,
        })),
        itensIds: fatura.itens.map((it) => it.id),
      })

      const novoTotalPago = (estado?.totalPago || 0) + principal + desconto
      const diferenca = Math.max(0, fatura.totalFatura - novoTotalPago)
      const isParcial = diferenca > 0.009

      toast({
        title: isParcial ? 'Pagamento parcial registrado!' : 'Fatura quitada com sucesso!',
        description: isParcial
          ? `Pagamento de ${formatCurrency(valorEfetivo)} registrado na data ${formatDate(dataPagamento)}. Restam ${formatCurrency(diferenca)} em aberto no ciclo.`
          : `Saída de ${formatCurrency(valorEfetivo)} registrada no caixa na data ${formatDate(dataPagamento)}.`,
      })

      onOpenChange(false)
      onSuccess?.({
        valor: valorEfetivo,
        data: dataPagamento,
        contaPagadoraId,
        parcial: isParcial,
        restante: diferenca,
      })
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Erro ao pagar fatura',
        description: apiMessage(err),
      })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CreditCard className="h-5 w-5 text-primary" />
            {isJaQuitada
              ? 'Fatura Liquidada'
              : estado && estado.totalPago > 0
                ? 'Pagar restante da fatura'
                : 'Gerar pagamento da fatura'}
          </DialogTitle>
          <DialogDescription>
            {isJaQuitada
              ? 'Esta fatura já está integralmente liquidada no ciclo.'
              : 'Gere o pagamento total ou parcial da fatura. Pagamentos parciais quitam as compras mais antigas primeiro.'}
          </DialogDescription>
        </DialogHeader>

        {/* ALERTA DE FATURA JÁ QUITADA */}
        {isJaQuitada ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-xs text-emerald-950 space-y-2">
              <div className="flex items-center gap-2 font-bold text-emerald-800 text-sm">
                <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                <span>Esta fatura já se encontra liquidada.</span>
              </div>
              <p className="text-[11px] text-emerald-900 leading-relaxed">
                Total da fatura ({formatCurrency(fatura.totalFatura)}) já foi quitado
                {estado?.dataUltimoPagamento && (
                  <>
                    {' '}
                    em <strong>{formatDate(estado.dataUltimoPagamento)}</strong>
                  </>
                )}
                {estado && estado.pagamentosCount > 1 && (
                  <> através de {estado.pagamentosCount} pagamentos</>
                )}
                .
              </p>
              {estado && estado.excedente > 0 && (
                <p className="text-[11px] text-emerald-800 font-medium">
                  Excedente registrado: {formatCurrency(estado.excedente)}.
                </p>
              )}
              <p className="text-[11px] text-muted-foreground pt-1 border-t border-emerald-200">
                Para alterar, desfaça o pagamento em Contas & Cartões → Histórico de pagamentos.
              </p>
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Fechar
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handlePagar} className="space-y-4">
            {/* Aviso no topo se houver pagamento parcial prévio */}
            {estado && estado.totalPago > 0 && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 space-y-1">
                <div className="flex items-center justify-between font-bold text-amber-900">
                  <span>Pagamentos parciais registrados</span>
                  <span className="text-[11px] font-semibold text-amber-800">
                    {estado.pagamentosCount}{' '}
                    {estado.pagamentosCount === 1 ? 'pagamento' : 'pagamentos'}
                  </span>
                </div>
                <p className="text-[11px] text-amber-900">
                  Esta fatura já recebeu <strong>{formatCurrency(estado.totalPago)}</strong> em
                  pagamentos
                  {estado.dataUltimoPagamento && (
                    <> (último em {formatDate(estado.dataUltimoPagamento)})</>
                  )}
                  . Restante: <strong>{formatCurrency(estado.valorRestante)}</strong>.
                </p>
              </div>
            )}

            {/* Card Resumo do Ciclo */}
            <div className="rounded-xl border border-border bg-secondary/30 p-3.5 text-xs space-y-1">
              <div className="flex justify-between items-center font-bold text-foreground">
                <span className="truncate pr-2">{fatura.conta.nome}</span>
                <span className="text-primary font-extrabold text-sm whitespace-nowrap">
                  {formatCurrency(fatura.totalFatura)}
                </span>
              </div>
              <p className="text-muted-foreground">
                Fechamento: <strong>{formatDate(fatura.dataFechamento)}</strong> · Vencimento:{' '}
                <strong>{formatDate(fatura.dataVencimento)}</strong>
              </p>
              <p className="text-muted-foreground text-[11px]">
                {fatura.itens.length}{' '}
                {fatura.itens.length === 1 ? 'compra agrupada' : 'compras agrupadas'} neste ciclo (
                {fatura.competencia}).
              </p>
            </div>

            {/* Valor pago, juros e diferença */}
            <div className="space-y-2">
              <div className="flex justify-between items-center">
                <Label htmlFor="valor-pago-fatura">
                  {estado && estado.totalPago > 0 ? 'Valor a pagar agora' : 'Valor pago da fatura'}
                </Label>
                <div className="flex items-center gap-2 text-[11px]">
                  {estado && estado.totalPago > 0 && valorPago !== valorRestanteSugerido && (
                    <button
                      type="button"
                      onClick={() => setValorPago(valorRestanteSugerido)}
                      className="font-semibold text-primary hover:underline"
                    >
                      Sugerir restante ({formatCurrency(valorRestanteSugerido)})
                    </button>
                  )}
                  {valorPago !== fatura.totalFatura && (
                    <button
                      type="button"
                      onClick={() => setValorPago(fatura.totalFatura)}
                      className="font-semibold text-muted-foreground hover:underline"
                    >
                      Restaurar total ({formatCurrency(fatura.totalFatura)})
                    </button>
                  )}
                </div>
              </div>
              <MoneyInput id="valor-pago-fatura" value={valorPago} onChange={setValorPago} />

              {isPagamentoMaior && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900">
                  <p>
                    São <strong>{formatCurrency(-diferencaValor)}</strong> a mais que o valor em
                    aberto ({formatCurrency(restanteAtual)}).
                  </p>
                  <button
                    type="button"
                    onClick={() => setJuros(Math.round((valorPago - restanteAtual) * 100) / 100)}
                    className="mt-1 font-bold text-primary hover:underline"
                  >
                    Registrar a diferença como juros e multa
                  </button>
                </div>
              )}

              <Label htmlFor="juros-fatura" className="block pt-1">
                Juros e multa incluídos no valor (se houver)
              </Label>
              <MoneyInput id="juros-fatura" value={juros} onChange={setJuros} />

              {isPagamentoParcial && principal > 0 && (
                <div className="space-y-1.5 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900">
                  <p className="font-bold">
                    {darPorQuitada
                      ? `A diferença de ${formatCurrency(diferencaValor)} será registrada como desconto.`
                      : `Pagamento parcial: faltarão ${formatCurrency(diferencaValor)}.`}
                  </p>
                  <label className="flex items-center gap-2 font-semibold">
                    <input
                      type="checkbox"
                      checked={darPorQuitada}
                      onChange={(e) => setDarPorQuitada(e.target.checked)}
                    />
                    Dar a fatura por quitada (o banco cobrou menos)
                  </label>
                </div>
              )}
            </div>

            {/* Data efetiva do pagamento */}
            <div className="space-y-1.5">
              <Label htmlFor="data-pagamento-fatura">Data efetiva do pagamento</Label>
              <Input
                id="data-pagamento-fatura"
                type="date"
                value={dataPagamento}
                onChange={(e) => setDataPagamento(e.target.value)}
                required
              />
              <p className="text-[11px] text-muted-foreground">
                Data em que o dinheiro saiu da conta pagadora (impacto real no caixa nesta data).
              </p>
            </div>

            {/* Conta pagadora universal */}
            <div className="space-y-1.5">
              <Label>Conta pagadora (saída de caixa)</Label>
              {semContasAtivas ? (
                <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-2.5 text-xs text-destructive">
                  Nenhuma conta ativa disponível como pagadora — cadastre ou ative em /contas.
                </div>
              ) : (
                <Select value={contaPagadoraId} onValueChange={setContaPagadoraId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Selecione a conta que pagou a fatura" />
                  </SelectTrigger>
                  <SelectContent>
                    {contasPagadoras.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.nome} ({c.tipo}) {!c.ativa ? '— inativa' : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {contaPagadoraId && (
                <ContaContextoWarning contaId={contaPagadoraId} contas={contas} className="mt-1" />
              )}
              <p className="text-[11px] text-muted-foreground">
                Qualquer conta ativa pode ser usada (bancária, caixa ou cartão com saldo em caixa).
              </p>
            </div>

            <div className="space-y-1.5">
              <Label>Categoria financeira (opcional)</Label>
              <Select value={categoriaId} onValueChange={setCategoriaId}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione uma categoria de despesa" />
                </SelectTrigger>
                <SelectContent>
                  {categorias
                    .filter((c) => c.tipo === 'despesa')
                    .map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.nome}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="obs-pagamento-fatura">Observação (opcional)</Label>
              <Input
                id="obs-pagamento-fatura"
                placeholder="Ex.: Pago via débito em conta, Pix ou boleto"
                value={observacao}
                onChange={(e) => setObservacao(e.target.value)}
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={submitting}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={submitting || semContasAtivas}
                className="bg-primary hover:bg-primary/90 text-white"
              >
                {submitting ? (
                  <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="mr-2 h-4 w-4" />
                )}
                Confirmar pagamento da fatura
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
