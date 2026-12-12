/**
 * Regras puras dos "Códigos do SKU" — ETAPA 5, fase 3.
 *
 * - Filtros por Tema, Tipo, Origem e Curva usados na lista de produtos e na
 *   Triagem (os produtos já vêm carregados na tela; o filtro só enxuga a lista).
 * - Próximo número livre de modelo dentro de um tema.
 *
 * As travas e a regra do SKU ficam no servidor (pocketbase/hooks/sku_produtos.js).
 */

export type OrigemTipo = 'fornecedor' | 'catalogo' | 'personalizado'

export interface TemaSku {
  id: string
  codigo: string
  nome: string
  ativo: boolean
}

export interface TipoSku {
  id: string
  codigo: string
  nome: string
  peca: 'rosto' | 'banho'
  origem: OrigemTipo
  gramatura_gm2?: number
  tem_modelo: boolean
  exige_arte_cliente: boolean
  ativo: boolean
}

export interface ModeloSku {
  id: string
  tema: string
  numero: number
  nome: string
  imagem?: string
  ativo: boolean
}

export interface QuantidadeSku {
  id: string
  numero: number
  ativo: boolean
}

/** Valor que significa "sem filtro" em todos os selects. */
export const TODOS = 'todos'
/** Opção de origem para produtos fora do padrão (sem tipo). */
export const ORIGEM_FORA_PADRAO = 'fora_padrao'
/** Opção de tema/tipo/curva para produtos sem o campo preenchido. */
export const SEM_VALOR = 'sem'

export interface FiltroCodigosSku {
  tema: string
  tipoProduto: string
  origem: string
  curva: string
}

export const FILTRO_CODIGOS_SKU_VAZIO: FiltroCodigosSku = {
  tema: TODOS,
  tipoProduto: TODOS,
  origem: TODOS,
  curva: TODOS,
}

export interface ProdutoComCodigosSku {
  tema?: string
  tipo_produto?: string
  curva?: string
  fora_padrao?: boolean
}

export const ROTULO_ORIGEM: Record<string, string> = {
  fornecedor: 'Pronta do fornecedor',
  catalogo: 'Modelo de catálogo',
  personalizado: 'Personalizada (arte do cliente)',
  [ORIGEM_FORA_PADRAO]: 'Fora do padrão',
}

function confere(filtro: string, valor: string | undefined): boolean {
  if (filtro === TODOS) return true
  if (filtro === SEM_VALOR) return !valor
  return (valor || '') === filtro
}

/**
 * true quando o produto passa nos quatro filtros.
 * `origemPorTipo`: id do tipo → origem (fornecedor/catalogo/personalizado).
 */
export function passaFiltroCodigosSku(
  produto: ProdutoComCodigosSku,
  filtro: FiltroCodigosSku,
  origemPorTipo: Record<string, string>,
): boolean {
  if (!confere(filtro.tema, produto.tema)) return false
  if (!confere(filtro.tipoProduto, produto.tipo_produto)) return false
  if (!confere(filtro.curva, produto.curva)) return false
  if (filtro.origem !== TODOS) {
    if (filtro.origem === ORIGEM_FORA_PADRAO) return Boolean(produto.fora_padrao)
    const origem = produto.tipo_produto ? origemPorTipo[produto.tipo_produto] : undefined
    if (origem !== filtro.origem) return false
  }
  return true
}

export function filtroCodigosSkuAtivo(filtro: FiltroCodigosSku): boolean {
  return (
    filtro.tema !== TODOS ||
    filtro.tipoProduto !== TODOS ||
    filtro.origem !== TODOS ||
    filtro.curva !== TODOS
  )
}

/** Próximo número de modelo livre no tema (1 a 99); null se todos usados. */
export function proximoNumeroModelo(
  modelos: Array<Pick<ModeloSku, 'tema' | 'numero'>>,
  temaId: string,
): number | null {
  const usados = new Set(modelos.filter((m) => m.tema === temaId).map((m) => m.numero))
  for (let n = 1; n <= 99; n++) if (!usados.has(n)) return n
  return null
}

/** Código digitado → como o servidor grava (maiúsculas, sem espaços nas pontas). */
export function normalizarCodigoDigitado(codigo: string): string {
  return codigo.trim().toUpperCase()
}

export function codigoTemaValido(codigo: string): boolean {
  return /^[A-Z0-9]{2,8}$/.test(normalizarCodigoDigitado(codigo))
}

export function codigoTipoValido(codigo: string): boolean {
  return /^[A-Z]{4,5}$/.test(normalizarCodigoDigitado(codigo))
}
