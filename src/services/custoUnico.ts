/**
 * Custos defasados: produtos gravados com um custo diferente do item de base.
 * Mudanças novas já se espalham sozinhas (pocketbase/hooks/custo_unico.js);
 * isto acerta o que ficou para trás antes dessa regra.
 */
import pb from '@/lib/pocketbase/client'
import { invalidarCacheTriagem } from '@/services/triagem'

export interface ProdutoDefasado {
  sku: string
  nome: string
  antes: number
  depois: number
  /** Preços aprovados que vão pedir nova aprovação. */
  precos: number
}

async function chamar(simular: boolean): Promise<ProdutoDefasado[]> {
  const r = await pb.send<{ produtos: ProdutoDefasado[] }>('/backend/v1/custos/sincronizar', {
    method: 'POST',
    body: { simular },
  })
  return r.produtos
}

/** Só confere: nada é gravado. */
export const listarCustosDefasados = () => chamar(true)

export async function atualizarCustosDefasados(): Promise<ProdutoDefasado[]> {
  const produtos = await chamar(false)
  invalidarCacheTriagem()
  return produtos
}
