/**
 * Estado dos Badges da tela de Ponto (funcionário) — cores por estado e por
 * tipo de batida, com pequenos ícones ilustrativos.
 */
import { Coffee, LogIn, LogOut, PauseCircle, PlayCircle } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

export function BadgeEstadoBatida({
  emTrabalho,
  emPausa,
}: {
  emTrabalho: boolean
  emPausa: boolean
}) {
  if (emPausa) {
    return (
      <Badge variant="outline" className="gap-1 border-amber-300 bg-amber-50 text-amber-700">
        <Coffee className="h-3 w-3" />
        Em pausa
      </Badge>
    )
  }
  if (emTrabalho) {
    return (
      <Badge variant="outline" className="gap-1 border-emerald-300 bg-emerald-50 text-emerald-700">
        <PlayCircle className="h-3 w-3" />
        Trabalhando
      </Badge>
    )
  }
  return (
    <Badge variant="outline" className="gap-1 border-slate-300 bg-slate-50 text-slate-600">
      <LogOut className="h-3 w-3" />
      Fora
    </Badge>
  )
}

const CLASSES_TIPO: Record<string, string> = {
  entrada: 'border-emerald-300 bg-emerald-50 text-emerald-700',
  saida: 'border-slate-300 bg-slate-50 text-slate-600',
  pausa: 'border-amber-300 bg-amber-50 text-amber-700',
  retomar: 'border-sky-300 bg-sky-50 text-sky-700',
}

const ICONES_TIPO: Record<string, typeof LogIn> = {
  entrada: LogIn,
  saida: LogOut,
  pausa: Coffee,
  retomar: PlayCircle,
}

export function BadgeTipoPonto({ tipo }: { tipo: string }) {
  const Icon = ICONES_TIPO[tipo] ?? LogIn
  const classes = CLASSES_TIPO[tipo] ?? 'border-slate-300 bg-slate-50 text-slate-600'
  const label =
    tipo === 'entrada'
      ? 'Entrada'
      : tipo === 'saida'
        ? 'Saída'
        : tipo === 'pausa'
          ? 'Pausa'
          : tipo === 'retomar'
            ? 'Retomada'
            : tipo
  return (
    <Badge variant="outline" className={cn('gap-1', classes)}>
      <Icon className="h-3 w-3" />
      {label}
    </Badge>
  )
}
