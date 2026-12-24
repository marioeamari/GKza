import { CalendarDays, CheckCircle2 } from 'lucide-react'
import { Link } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { formatCurrency, formatShortDate } from '@/lib/format'
import { horaDoEvento } from '@/lib/meuDia'
import { cn } from '@/lib/utils'
import type { MeuDia } from '@/services/meuDia'
import type { AgendaEvento, DespesaOcorrencia } from '@/types/domain'

const soma = (lista: DespesaOcorrencia[]) =>
  lista.reduce((t, oc) => t + (Number(oc.valor_previsto) || 0), 0)

function Grupo({
  titulo,
  contas,
  atrasado,
  onBaixar,
  maximo = Infinity,
}: {
  titulo: string
  contas: DespesaOcorrencia[]
  atrasado?: boolean
  onBaixar: (oc: DespesaOcorrencia) => void
  maximo?: number
}) {
  if (contas.length === 0) return null
  return (
    <section aria-label={titulo}>
      <div
        className={cn(
          'flex items-center justify-between text-sm font-bold',
          atrasado ? 'text-destructive' : 'text-foreground',
        )}
      >
        <h3>
          {titulo} ({contas.length})
        </h3>
        <span className="tabular-nums">{formatCurrency(soma(contas))}</span>
      </div>
      <ul className="mt-1 divide-y divide-border">
        {contas.slice(0, maximo).map((oc) => {
          const comp = oc.expand?.compromisso
          const metodo = (comp?.expand as { metodo_pagamento?: { nome?: string } } | undefined)
            ?.metodo_pagamento?.nome
          return (
            <li key={oc.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="min-w-0">
                <span className="block truncate font-semibold">
                  {comp?.descricao || oc.observacoes || 'Despesa'}
                  {oc.numero_parcela ? ` (${oc.numero_parcela}/${oc.total_parcelas})` : ''}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {[atrasado ? `venceu ${formatShortDate(oc.data_vencimento)}` : '', metodo]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <span className="font-bold tabular-nums">
                  {formatCurrency(Number(oc.valor_previsto) || 0)}
                </span>
                <Button size="sm" variant="outline" className="h-8" onClick={() => onBaixar(oc)}>
                  Baixar
                </Button>
              </span>
            </li>
          )
        })}
      </ul>
      {contas.length > maximo && (
        <Link to="/" className="text-sm font-semibold text-primary hover:underline">
          mais {contas.length - maximo} na tela Início
        </Link>
      )}
    </section>
  )
}

export function temContasPendentes(d: MeuDia | null) {
  return !!d && d.atrasadas.length + d.deHoje.length + d.faturas.length > 0
}

export function ContasDoDia({
  dados,
  onBaixar,
  maximo,
}: {
  dados: MeuDia
  onBaixar: (oc: DespesaOcorrencia) => void
  maximo?: number
}) {
  if (!temContasPendentes(dados))
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <CheckCircle2 className="h-5 w-5 text-emerald-600" /> Nada para pagar hoje.
      </p>
    )
  return (
    <div className="space-y-4">
      <Grupo
        titulo="Atrasadas"
        atrasado
        contas={dados.atrasadas}
        onBaixar={onBaixar}
        maximo={maximo}
      />
      <Grupo titulo="Vencem hoje" contas={dados.deHoje} onBaixar={onBaixar} maximo={maximo} />
      {dados.faturas.length > 0 && (
        <section aria-label="Faturas de cartão">
          <h3 className="text-sm font-bold">Faturas de cartão</h3>
          <ul className="mt-1 divide-y divide-border">
            {dados.faturas.map((f) => (
              <li key={f.conta.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{f.conta.nome}</span>
                  <span className="block text-xs text-destructive">{f.situacao.rotulo}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="font-bold tabular-nums">
                    {formatCurrency(f.situacao.restante)}
                  </span>
                  <Button asChild size="sm" variant="outline" className="h-8">
                    <Link to="/despesas">Pagar</Link>
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

export function AgendaDoDia({ eventos, vazio }: { eventos: AgendaEvento[]; vazio: string }) {
  if (eventos.length === 0)
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <CalendarDays className="h-5 w-5" /> {vazio}
      </p>
    )
  return (
    <ul className="divide-y divide-border">
      {eventos.map((ev) => (
        <li key={ev.id} className="flex gap-3 py-2 text-sm">
          <span className="w-14 shrink-0 font-bold tabular-nums">
            {horaDoEvento(ev) || 'Dia todo'}
          </span>
          <span className="min-w-0">
            <span className="block truncate font-semibold">{ev.titulo}</span>
            {ev.local && (
              <span className="block truncate text-xs text-muted-foreground">{ev.local}</span>
            )}
          </span>
        </li>
      ))}
    </ul>
  )
}
