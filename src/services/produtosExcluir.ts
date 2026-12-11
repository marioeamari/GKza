/**
 * Cliente das rotas de exclusão completa de produto (ETAPA 3 — Parte 2).
 *
 * O servidor (pocketbase/hooks/produtos_excluir.js, v0.0.359) expõe:
 * - GET  /backend/v1/produtos/excluir/previa?id=... — contagem de cenários,
 *   kits (como produto_pai e como item de outros kits) e orçamentos afetados;
 * - POST /backend/v1/produtos/excluir — corpo { ids: [ids de prec_produtos] }
 *   (1–100), transação por id, backup de cada dependência em backup_remocoes
 *   (motivo 'exclusao_produto') antes de qualquer exclusão, resposta
 *   { excluidos, kits_alterados: [{id, nome}], erros: [{id, mensagem}] }.
 *
 * Ambas exigem usuário PocketBase autenticado com role admin ou gestor
 * (403 para os demais). O token vai no header Authorization — o mesmo padrão
 * de chamar() em services/pontoApi.ts.
 */
import pb from '@/lib/pocketbase/client'
import { resolvePocketBaseBaseUrl } from '@/lib/pocketbaseBaseUrl'

export interface PreviaExclusao {
  produto: { id: string; sku: string; nome: string }
  cenarios: number
  kits_pai: number
  kits_como_item: number
  orcamentos: number
}

export interface ExclusaoResultado {
  excluidos: number
  kits_alterados: Array<{ id: string; nome: string }>
  erros: Array<{ id: string; mensagem: string }>
}

export class ProdutosExcluirError extends Error {
  status: number
  constructor(message: string, status = 0) {
    super(message)
    this.name = 'ProdutosExcluirError'
    this.status = status
  }
}

function mensagemDeStatus(status: number): string {
  switch (status) {
    case 400:
      return 'Dados incompletos na requisição.'
    case 401:
      return 'Sessão expirada. Faça login novamente.'
    case 403:
      return 'Apenas admin ou gestor pode excluir produtos.'
    case 404:
      return 'Produto não encontrado.'
    default:
      return status >= 500
        ? 'Erro interno do servidor. Tente novamente.'
        : 'Não foi possível concluir a operação.'
  }
}

async function chamar<T>(caminho: string, init: RequestInit): Promise<T> {
  const base = resolvePocketBaseBaseUrl()

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init.headers as Record<string, string> | undefined),
  }
  if (pb.authStore.token) headers['Authorization'] = pb.authStore.token

  let resp: Response
  try {
    resp = await fetch(`${base}${caminho}`, { ...init, headers })
  } catch {
    throw new ProdutosExcluirError('Falha de conexão com o servidor. Verifique sua internet.')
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
    throw new ProdutosExcluirError(msg, resp.status)
  }

  return data as T
}

/** Prévia (somente leitura): o que será afetado pela exclusão do produto. */
export async function previaExclusaoProduto(id: string): Promise<PreviaExclusao> {
  return chamar<PreviaExclusao>(
    `/backend/v1/produtos/excluir/previa?id=${encodeURIComponent(id)}`,
    { method: 'GET' },
  )
}

/** Exclusão definitiva (com backup no servidor) de 1 a 100 produtos. */
export async function excluirProdutos(
  ids: string[],
  manterBase = false,
): Promise<ExclusaoResultado> {
  const lista = ids.map((i) => String(i || '').trim()).filter(Boolean)
  if (lista.length === 0) {
    throw new ProdutosExcluirError('Informe ao menos um produto para excluir.', 400)
  }
  if (lista.length > 100) {
    throw new ProdutosExcluirError('Máximo de 100 produtos por chamada.', 400)
  }
  return chamar<ExclusaoResultado>('/backend/v1/produtos/excluir', {
    method: 'POST',
    body: JSON.stringify({ ids: lista, manter_base: manterBase }),
  })
}

export interface ExportacaoLimpeza {
  produtos: Array<Record<string, unknown>>
  compostos: Array<Record<string, unknown>>
  cenarios: Array<Record<string, unknown>>
  kits: Array<Record<string, unknown>>
}

/** Exportação completa para backup (somente admin). */
export async function exportarProdutosLimpeza(): Promise<ExportacaoLimpeza> {
  return chamar<ExportacaoLimpeza>('/backend/v1/produtos/exportar', { method: 'GET' })
}

export interface LimpezaSobrasResultado {
  produtos_removidos: number
  grupos_removidos: number
}

/** Remove sobras após a exclusão em lote (somente admin). Nunca apaga produtos_base. */
export async function limparSobras(): Promise<LimpezaSobrasResultado> {
  return chamar<LimpezaSobrasResultado>('/backend/v1/produtos/limpar-sobras', { method: 'POST' })
}
