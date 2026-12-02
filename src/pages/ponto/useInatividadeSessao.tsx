/**
 * useInatividadeSessao — auto-retorno da tela de ponto (aparelho autorizado).
 *
 * REGRA: após registrar entrada/saída/pausa/retomar, a tela mostra uma
 * confirmação grande (nome, ação, hora) e, após 15 s sem toque, volta sozinha
 * à seleção de nomes (o chamador é responsável por chamar /logout). Em qualquer
 * tela logada, 60 s sem toque também voltam. Qualquer toque (mouse, dedo,
 * teclado) reseta o prazo vigente.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { CheckCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'

export type AcaoPontoNome = 'entrada' | 'saida' | 'pausa' | 'retomar'

export interface ConfirmacaoGrande {
  nome: string
  acao: string
  hora: string
}

const ROTULO_ACAO: Record<AcaoPontoNome, string> = {
  entrada: 'Entrada registrada',
  saida: 'Saída registrada',
  pausa: 'Pausa iniciada',
  retomar: 'Retomada registrada',
}

export function useInatividadeSessao(aoVoltar: () => void) {
  const [confirmacao, setConfirmacao] = useState<ConfirmacaoGrande | null>(null)
  const [toque, setToque] = useState(0)
  const aoVoltarRef = useRef(aoVoltar)
  useEffect(() => {
    aoVoltarRef.current = aoVoltar
  }, [aoVoltar])

  // Prazo vigente: 15 s com a confirmação na tela, 60 s nos demais casos.
  useEffect(() => {
    const t = setTimeout(() => aoVoltarRef.current(), confirmacao ? 15_000 : 60_000)
    return () => clearTimeout(t)
  }, [confirmacao, toque])

  // Qualquer toque reseta o prazo.
  useEffect(() => {
    const handler = () => setToque((t) => (t + 1) % 100_000)
    window.addEventListener('pointerdown', handler)
    window.addEventListener('keydown', handler)
    return () => {
      window.removeEventListener('pointerdown', handler)
      window.removeEventListener('keydown', handler)
    }
  }, [])

  const registrarAcaoPonto = useCallback((acao: AcaoPontoNome, nome: string) => {
    const agora = new Date()
    setConfirmacao({
      nome,
      acao: ROTULO_ACAO[acao],
      hora: `${String(agora.getHours()).padStart(2, '0')}:${String(agora.getMinutes()).padStart(2, '0')}`,
    })
  }, [])

  return { confirmacao, registrarAcaoPonto }
}

/** Confirmação grande de batida — cobre a tela por 15 s (ou até tocar em Concluir). */
export function ConfirmacaoGrandeOverlay({
  confirmacao,
  onConcluir,
}: {
  confirmacao: ConfirmacaoGrande
  onConcluir: () => void
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 bg-background p-8 text-center"
    >
      <CheckCircle2 className="h-24 w-24 text-green-600" aria-hidden="true" />
      <p className="text-3xl font-bold">{confirmacao.nome}</p>
      <p className="text-4xl font-extrabold">{confirmacao.acao}</p>
      <p className="font-mono text-6xl font-bold tabular-nums">{confirmacao.hora}</p>
      <p className="text-sm text-muted-foreground">Voltando à seleção de nomes em instantes…</p>
      <Button size="lg" className="h-16 px-10 text-xl" onClick={onConcluir}>
        Concluir
      </Button>
    </div>
  )
}
