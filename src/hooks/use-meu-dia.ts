import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import { useRealtime } from '@/hooks/use-realtime'
import { getLocalDateStr } from '@/lib/format'
import { can } from '@/lib/permissions'
import { carregarMeuDia, type MeuDia } from '@/services/meuDia'

const A_CADA = 5 * 60_000

/** Contas e agenda do dia; recarrega ao voltar para a aba, a cada 5 min e quando algo muda. */
export function useMeuDia(ativo = true) {
  const { user } = useAuth()
  const verFinanceiro = can(user?.role, 'writeFinance')
  const [dados, setDados] = useState<MeuDia | null>(null)
  const [erro, setErro] = useState(false)
  const ultima = useRef(0)
  const espera = useRef<ReturnType<typeof setTimeout>>(undefined)
  const pedido = useRef(0)

  const recarregar = useCallback(async () => {
    ultima.current = Date.now()
    const n = ++pedido.current
    try {
      const d = await carregarMeuDia(getLocalDateStr(), verFinanceiro)
      if (n !== pedido.current) return
      setDados(d)
      setErro(false)
    } catch {
      if (n === pedido.current) setErro(true)
    }
  }, [verFinanceiro])

  useEffect(() => {
    if (!ativo || !user) return
    recarregar()
    const t = setInterval(recarregar, A_CADA)
    const aoVoltar = () => {
      if (!document.hidden && Date.now() - ultima.current > 60_000) recarregar()
    }
    document.addEventListener('visibilitychange', aoVoltar)
    return () => {
      pedido.current++
      clearInterval(t)
      clearTimeout(espera.current)
      document.removeEventListener('visibilitychange', aoVoltar)
    }
  }, [ativo, user, recarregar])

  const mudou = () => {
    clearTimeout(espera.current)
    espera.current = setTimeout(recarregar, 2000)
  }
  useRealtime('despesas_ocorrencias', mudou, ativo && verFinanceiro)
  useRealtime('agenda_eventos', mudou, ativo && !!user)

  return { dados, erro, recarregar, verFinanceiro }
}
