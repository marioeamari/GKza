/**
 * Cadastros dos "Códigos do SKU" — ETAPA 5, fase 3.
 * Coleções: prod_temas, prod_tipos, prod_modelos, prod_quantidades (migration 0160).
 * Permissões e travas ficam no servidor (regras das coleções + hook
 * pocketbase/hooks/sku_produtos.js): gestor cria/edita, só admin exclui, código
 * em uso não muda. Aqui só listamos (com cache curto) e repassamos as mensagens.
 */
import { ClientResponseError } from 'pocketbase'
import pb from '@/lib/pocketbase/client'
import type { ModeloSku, QuantidadeSku, TemaSku, TipoSku } from '@/lib/codigosSku'

export interface CodigosSku {
  temas: TemaSku[]
  tipos: TipoSku[]
  modelos: ModeloSku[]
  quantidades: QuantidadeSku[]
}

const VALIDADE_CACHE_MS = 60_000
let cache: { em: number; dados: CodigosSku } | null = null
let emAndamento: Promise<CodigosSku> | null = null

export function invalidarCacheCodigosSku() {
  cache = null
}

/** As quatro listas de uma vez (todas são pequenas), com cache de 60 s. */
export async function carregarCodigosSku(forcar = false): Promise<CodigosSku> {
  if (!forcar && cache && Date.now() - cache.em < VALIDADE_CACHE_MS) return cache.dados
  if (!forcar && emAndamento) return emAndamento
  emAndamento = (async () => {
    const [temas, tipos, modelos, quantidades] = await Promise.all([
      pb
        .collection('prod_temas')
        .getFullList<TemaSku>({ sort: 'codigo', fields: 'id,codigo,nome,ativo' }),
      pb.collection('prod_tipos').getFullList<TipoSku>({
        sort: 'codigo',
        fields: 'id,codigo,nome,peca,origem,gramatura_gm2,tem_modelo,exige_arte_cliente,ativo',
      }),
      pb.collection('prod_modelos').getFullList<ModeloSku>({
        sort: 'numero',
        fields: 'id,collectionId,tema,numero,nome,imagem,ativo',
      }),
      pb
        .collection('prod_quantidades')
        .getFullList<QuantidadeSku>({ sort: 'numero', fields: 'id,numero,ativo' }),
    ])
    const dados = { temas, tipos, modelos, quantidades }
    cache = { em: Date.now(), dados }
    return dados
  })()
  try {
    return await emAndamento
  } finally {
    emAndamento = null
  }
}

export type ColecaoCodigoSku = 'prod_temas' | 'prod_tipos' | 'prod_modelos' | 'prod_quantidades'

export async function salvarCodigoSku(
  colecao: ColecaoCodigoSku,
  id: string | null,
  dados: Record<string, unknown> | FormData,
) {
  const salvo = id
    ? await pb.collection(colecao).update(id, dados)
    : await pb.collection(colecao).create(dados)
  invalidarCacheCodigosSku()
  return salvo
}

export async function excluirCodigoSku(colecao: ColecaoCodigoSku, id: string) {
  await pb.collection(colecao).delete(id)
  invalidarCacheCodigosSku()
}

/** Quantos produtos usam o registro (mesma conta das travas do servidor). */
export async function contarUsoCodigoSku(
  colecao: ColecaoCodigoSku,
  registro: { id: string; tema?: string; numero?: number },
  temaLivreId?: string,
): Promise<number> {
  let filtro = ''
  if (colecao === 'prod_temas') filtro = pb.filter('tema = {:id}', { id: registro.id })
  else if (colecao === 'prod_tipos') filtro = pb.filter('tipo_produto = {:id}', { id: registro.id })
  else if (colecao === 'prod_modelos')
    filtro = pb.filter('tema = {:tema} && modelo_num = {:n}', {
      tema: registro.tema || '',
      n: registro.numero || 0,
    })
  else {
    if (!temaLivreId) return 0
    filtro =
      registro.numero === 1
        ? pb.filter('tema = {:tema} && (qtd_por_kit = 1 || qtd_por_kit = 0)', { tema: temaLivreId })
        : pb.filter('tema = {:tema} && qtd_por_kit = {:n}', {
            tema: temaLivreId,
            n: registro.numero || 0,
          })
  }
  const r = await pb.collection('prec_produtos').getList(1, 1, { filter: filtro, fields: 'id' })
  return r.totalItems
}

export function urlImagemModelo(
  modelo: ModeloSku & { collectionId?: string },
  thumb = '100x100',
): string {
  if (!modelo.imagem) return ''
  return pb.files.getURL(
    {
      collectionId: modelo.collectionId || 'prod_modelos',
      collectionName: 'prod_modelos',
      id: modelo.id,
    },
    modelo.imagem,
    { thumb },
  )
}

/** Mensagem do servidor (as travas devolvem o texto pronto em `message`). */
export function mensagemErroCodigoSku(err: unknown, padrao = 'Não foi possível salvar.'): string {
  if (err instanceof ClientResponseError) {
    if (err.status === 403 || err.status === 404) return 'Sem permissão para esta ação.'
    const dados = err.response?.data as
      | Record<string, { message?: string; code?: string }>
      | undefined
    if (dados) {
      for (const [campo, det] of Object.entries(dados)) {
        if (det?.code === 'validation_not_unique') return `Já existe um registro com este ${campo}.`
        if (det?.message) return `${campo}: ${det.message}`
      }
    }
    const msg = typeof err.response?.message === 'string' ? err.response.message : ''
    if (msg && !/^Failed to /i.test(msg)) return msg
    return padrao
  }
  if (err instanceof Error && err.message) return err.message
  return padrao
}
