/**
 * Lucro por venda e integração — ETAPA 6, fase 2 (telas).
 * Servidor: pocketbase/hooks/lucro_vendas.js. As vendas só são gravadas pelas
 * rotas (integração com chave, importação, vínculo); a tela lê lucro_vendas e
 * chama as rotas para resolver pendências.
 */
import { ClientResponseError } from 'pocketbase'
import pb from '@/lib/pocketbase/client'
import { resolvePocketBaseBaseUrl } from '@/lib/pocketbaseBaseUrl'
import type { ProdutoVinculo } from '@/lib/vinculosLista'
import { filtroPeriodo, type Periodo, type VendaLucro, type VendaPlanilha } from '@/lib/lucroVendas'

const CAMPOS_VENDA =
  'id,data_venda,canal,canal_nome,pedido,sku_canal,quantidade,produto,preco_unitario,lucro_unitario,lucro_total,situacao'

/** Vendas do período (páginas de 500, só as colunas usadas). */
export async function listarVendasPeriodo(periodo: Periodo): Promise<VendaLucro[]> {
  const { filtro, params } = filtroPeriodo(periodo)
  return pb.collection('lucro_vendas').getFullList<VendaLucro>({
    filter: pb.filter(filtro, params),
    fields: CAMPOS_VENDA,
    sort: 'data_venda',
    batch: 500,
  })
}

/** Todas as vendas pendentes (qualquer data). */
export async function listarPendentes(): Promise<VendaLucro[]> {
  return pb.collection('lucro_vendas').getFullList<VendaLucro>({
    filter: "situacao != 'ok'",
    fields: CAMPOS_VENDA,
    sort: '-data_venda',
    batch: 500,
  })
}

export interface ProdutoLite {
  id: string
  sku: string
  nome: string
}

export async function listarProdutosParaVinculo(): Promise<ProdutoLite[]> {
  return pb.collection('prec_produtos').getFullList<ProdutoLite>({
    filter: "status != 'inativo'",
    fields: 'id,sku,nome',
    sort: 'sku',
    batch: 500,
  })
}

export interface CanalLite {
  id: string
  nome: string
}

export async function listarCanais(): Promise<CanalLite[]> {
  return pb.collection('prec_canais').getFullList<CanalLite>({ fields: 'id,nome', sort: 'nome' })
}

export interface OpcaoModalidade {
  id: string
  preco_aprovado: number
  em_uso: boolean
  aprovado_em: string
  modalidadeNome: string
  lucro: number
}

/** Precificações aprovadas do produto no canal, para escolher a que está em uso. */
export async function listarModalidadesAprovadas(
  produto: string,
  canal: string,
): Promise<OpcaoModalidade[]> {
  const lista = await pb.collection('prec_precificacoes').getFullList<any>({
    filter: pb.filter("produto = {:p} && canal = {:c} && status = 'aprovada'", {
      p: produto,
      c: canal,
    }),
    fields: 'id,preco_aprovado,em_uso,aprovado_em,resultado,expand.modalidade.nome',
    expand: 'modalidade',
    sort: '-aprovado_em',
  })
  return lista.map((p) => {
    const r = p.resultado || {}
    const lucro = r.lucro_liquido ?? r.renda_liquida ?? r.lucro ?? 0
    return {
      id: p.id,
      preco_aprovado: Number(p.preco_aprovado) || 0,
      em_uso: !!p.em_uso,
      aprovado_em: p.aprovado_em || '',
      modalidadeNome: p.expand?.modalidade?.nome || 'Sem modalidade',
      lucro: Number(lucro) || 0,
    }
  })
}

async function postar<T>(caminho: string, corpo: unknown): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (pb.authStore.token) headers['Authorization'] = pb.authStore.token
  let resp: Response
  try {
    resp = await fetch(`${resolvePocketBaseBaseUrl()}${caminho}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(corpo),
    })
  } catch {
    throw new Error('Falha de conexão com o servidor. Verifique sua internet.')
  }
  let data: any = null
  try {
    data = await resp.json()
  } catch {
    data = null
  }
  if (!resp.ok) {
    const msg =
      (data && typeof data.error === 'string' && data.error) ||
      (resp.status === 403
        ? 'Sem permissão para esta ação.'
        : resp.status === 401
          ? 'Sessão expirada. Faça login novamente.'
          : 'Não foi possível concluir.')
    throw new Error(msg)
  }
  return data as T
}

export interface ResultadoRecalculo {
  revisadas: number
  resolvidas: number
}

export function vincularCodigo(dados: {
  sku_canal: string
  canal: string
  produto: string
  todos_canais: boolean
}): Promise<ResultadoRecalculo & { vinculado: boolean }> {
  return postar('/backend/v1/lucro/vincular', dados)
}

/** Todos os produtos com os códigos já vinculados (para a conferência em lista). */
export async function listarProdutosComVinculos(): Promise<ProdutoVinculo[]> {
  return pb.collection('prec_produtos').getFullList<ProdutoVinculo>({
    fields: 'id,sku,nome,sku_por_canal',
    sort: 'sku',
    batch: 500,
  })
}

export interface ResultadoVinculoLista {
  novos: number
  ja_existiam: number
  vendas_reconhecidas: number
  vendas_com_lucro: number
}

/** Grava só os vínculos marcados; em lotes de 500, cada lote é tudo ou nada. */
export async function vincularLista(dados: {
  canal: string
  todos_canais: boolean
  itens: Array<{ sku_canal: string; produto: string }>
}): Promise<ResultadoVinculoLista> {
  const total = { novos: 0, ja_existiam: 0, vendas_reconhecidas: 0, vendas_com_lucro: 0 }
  for (let i = 0; i < dados.itens.length; i += 500) {
    const r = await postar<ResultadoVinculoLista>('/backend/v1/lucro/vincular-lista', {
      ...dados,
      itens: dados.itens.slice(i, i + 500),
    })
    total.novos += r.novos
    total.ja_existiam += r.ja_existiam
    total.vendas_reconhecidas += r.vendas_reconhecidas
    total.vendas_com_lucro += r.vendas_com_lucro
  }
  return total
}

export function desvincularCodigo(dados: {
  produto: string
  sku_canal: string
  canal: string
}): Promise<{ desvinculado: boolean }> {
  return postar('/backend/v1/lucro/desvincular', dados)
}

export function marcarModalidadeEmUso(precificacao: string): Promise<ResultadoRecalculo> {
  return postar('/backend/v1/lucro/modalidade', { precificacao })
}

export function recalcularPendencias(): Promise<ResultadoRecalculo> {
  return postar('/backend/v1/lucro/recalcular', {})
}

export interface ResultadoGravacao {
  recebidas: number
  novas: number
  repetidas: number
  pendentes: number
  invalidas: Array<{ indice: number; erro: string }>
}

/** Importa vendas da planilha em lotes de 500 (a rota aceita até 500). */
export async function importarVendasPlanilha(
  vendas: VendaPlanilha[],
  aoAvancar?: (feitas: number) => void,
): Promise<ResultadoGravacao> {
  const total: ResultadoGravacao = {
    recebidas: 0,
    novas: 0,
    repetidas: 0,
    pendentes: 0,
    invalidas: [],
  }
  for (let i = 0; i < vendas.length; i += 500) {
    const lote = vendas.slice(i, i + 500)
    const r = await postar<ResultadoGravacao>('/backend/v1/lucro/importar', { vendas: lote })
    total.recebidas += r.recebidas
    total.novas += r.novas
    total.repetidas += r.repetidas
    total.pendentes += r.pendentes
    total.invalidas.push(...r.invalidas.map((x) => ({ ...x, indice: x.indice + i })))
    aoAvancar?.(i + lote.length)
  }
  return total
}

// ---------------- chaves da integração (só admin) ----------------

export interface ChaveIntegracao {
  id: string
  nome: string
  prefixo: string
  ativo: boolean
  ultimo_uso: string
  created: string
}

export async function listarChaves(): Promise<ChaveIntegracao[]> {
  return pb.collection('integracao_chaves').getFullList<ChaveIntegracao>({
    fields: 'id,nome,prefixo,ativo,ultimo_uso,created',
    sort: '-created',
  })
}

/** Gera uma chave nova. A chave completa só vem nesta resposta. */
export function gerarChave(
  nome: string,
): Promise<{ id: string; nome: string; prefixo: string; chave: string }> {
  return postar('/backend/v1/integracao/chaves', { nome })
}

export async function alterarAtivoChave(id: string, ativo: boolean) {
  try {
    await pb.collection('integracao_chaves').update(id, { ativo })
  } catch (err) {
    if (err instanceof ClientResponseError && (err.status === 403 || err.status === 404))
      throw new Error('Apenas admin pode alterar chaves.')
    throw err
  }
}
