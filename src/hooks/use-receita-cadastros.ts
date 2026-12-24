import { useCallback, useEffect, useState } from 'react'
import { financeService } from '@/services/finance'
import { marketplacesService } from '@/services/marketplaces'
import type { Categoria, Conta } from '@/types/domain'

/** Contas, categorias e canais usados para lançar receita. */
export function useReceitaCadastros() {
  const [contas, setContas] = useState<Conta[]>([])
  const [categorias, setCategorias] = useState<Categoria[]>([])
  const [canais, setCanais] = useState<string[]>([])
  const [estado, setEstado] = useState<'carregando' | 'pronto' | 'erro'>('carregando')

  const carregar = useCallback(async () => {
    setEstado('carregando')
    try {
      const [c, cat, m] = await Promise.all([
        financeService.listContas(),
        financeService.listCategorias(),
        marketplacesService.listMarketplaces(),
      ])
      setContas(c)
      setCategorias(cat)
      setCanais(m.map((x) => x.nome))
      setEstado('pronto')
    } catch {
      setEstado('erro')
    }
  }, [])
  useEffect(() => {
    carregar()
  }, [carregar])
  return { contas, categorias, canais, estado, carregar }
}
