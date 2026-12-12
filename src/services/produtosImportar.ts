/**
 * Cliente da rota de importação de produtos por planilha (ETAPA 5, fase 2).
 * Servidor: pocketbase/hooks/produtos_importar.js — POST /backend/v1/produtos/importar,
 * só admin ou gestor, 1 a 100 linhas por chamada, tudo ou nada por chamada.
 */
import pb from '@/lib/pocketbase/client'
import { resolvePocketBaseBaseUrl } from '@/lib/pocketbaseBaseUrl'
import type { LinhaImportacao } from '@/lib/importacaoProdutos'

export interface ResultadoLinhaImportacao {
  linha: number
  sku: string
  forma: '' | 'unidade' | 'kit'
  erro: string
}

export interface SimulacaoImportacao {
  ok: boolean
  linhas: ResultadoLinhaImportacao[]
}

export interface GravacaoImportacao {
  criados: number
  skus: string[]
}

export class ImportacaoProdutosError extends Error {
  status: number
  linhas: ResultadoLinhaImportacao[]
  constructor(message: string, status = 0, linhas: ResultadoLinhaImportacao[] = []) {
    super(message)
    this.name = 'ImportacaoProdutosError'
    this.status = status
    this.linhas = linhas
  }
}

function mensagemDeStatus(status: number): string {
  if (status === 401) return 'Sessão expirada. Faça login novamente.'
  if (status === 403) return 'Apenas admin ou gestor pode importar produtos.'
  if (status === 400) return 'A planilha tem linhas com erro.'
  return status >= 500 ? 'Erro interno do servidor. Tente novamente.' : 'Não foi possível importar.'
}

async function chamar<T>(linhas: LinhaImportacao[], simular: boolean): Promise<T> {
  if (linhas.length === 0) throw new ImportacaoProdutosError('Nenhuma linha para importar.', 400)
  if (linhas.length > 100)
    throw new ImportacaoProdutosError('Máximo de 100 linhas por chamada.', 400)
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (pb.authStore.token) headers['Authorization'] = pb.authStore.token
  let resp: Response
  try {
    resp = await fetch(`${resolvePocketBaseBaseUrl()}/backend/v1/produtos/importar`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ linhas, simular }),
    })
  } catch {
    throw new ImportacaoProdutosError('Falha de conexão com o servidor. Verifique sua internet.')
  }
  let data: any = null
  try {
    data = await resp.json()
  } catch {
    data = null
  }
  if (!resp.ok) {
    const msg =
      (data && typeof data.error === 'string' && data.error) || mensagemDeStatus(resp.status)
    throw new ImportacaoProdutosError(
      msg,
      resp.status,
      Array.isArray(data?.linhas) ? data.linhas : [],
    )
  }
  return data as T
}

/** Valida no servidor, sem gravar: SKU calculado e erro de cada linha. */
export function simularImportacao(linhas: LinhaImportacao[]): Promise<SimulacaoImportacao> {
  return chamar<SimulacaoImportacao>(linhas, true)
}

/** Grava um lote (até 100 linhas) em uma transação: tudo ou nada. */
export function gravarImportacao(linhas: LinhaImportacao[]): Promise<GravacaoImportacao> {
  return chamar<GravacaoImportacao>(linhas, false)
}
