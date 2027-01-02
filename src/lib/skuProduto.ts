/**
 * Regra do SKU — ETAPA 5 (migration 0160).
 *
 * SKU = TEMA-TIPO[-Mnn][-Qnn]. Esta função serve SÓ para a prévia na tela
 * (cadastro de produto e importação). Quem decide é o servidor:
 * pocketbase/hooks/sku_produtos.js (aplicarRegraSku) — mantenha as duas iguais.
 *
 * - Fora do padrão: o SKU digitado vira maiúsculas, sem acento, e tem que
 *   bater com ^[A-Z0-9]+(-[A-Z0-9]+)*$ (ex.: "panoat-q03" → PANOAT-Q03).
 * - No padrão: "-M" + modelo (2 dígitos) só se o tipo tem modelo e o tema não
 *   é LIVRE; "-Q" + quantidade (2 dígitos) sempre no tema LIVRE (vazio = 1) e,
 *   nos outros temas, só em kit (mais de 1). Ex.: FOLHA-ROSTO-M01-Q05.
 */

export interface EntradaSku {
  foraPadrao?: boolean
  /** SKU digitado (só para produto fora do padrão). */
  skuDigitado?: string
  /** Código do tema (ex.: "GTA", "LIVRE"). */
  temaCodigo?: string
  /** Código do tipo (ex.: "BPESA"). */
  tipoCodigo?: string
  /** O tipo exige número de modelo (prod_tipos.tem_modelo). */
  tipoTemModelo?: boolean
  modeloNum?: number | null
  quantidade?: number | null
}

export type ResultadoSku = { ok: true; sku: string } | { ok: false; erro: string }

export const TEMA_LIVRE = 'LIVRE'

const SEM_ACENTO: Record<string, string> = {
  Á: 'A',
  À: 'A',
  Â: 'A',
  Ã: 'A',
  Ä: 'A',
  É: 'E',
  È: 'E',
  Ê: 'E',
  Ë: 'E',
  Í: 'I',
  Ì: 'I',
  Î: 'I',
  Ï: 'I',
  Ó: 'O',
  Ò: 'O',
  Ô: 'O',
  Õ: 'O',
  Ö: 'O',
  Ú: 'U',
  Ù: 'U',
  Û: 'U',
  Ü: 'U',
  Ç: 'C',
  Ñ: 'N',
}

export function normalizarCodigo(texto: string | null | undefined): string {
  const maiusc = String(texto ?? '')
    .trim()
    .toUpperCase()
  let saida = ''
  for (const ch of maiusc) saida += SEM_ACENTO[ch] ?? ch
  return saida
}

export function doisDigitos(n: number): string {
  const v = Math.floor(Number(n) || 0)
  return v < 10 ? `0${v}` : String(v)
}

export function montarSku(entrada: EntradaSku): ResultadoSku {
  if (entrada.foraPadrao) {
    if (entrada.temaCodigo || entrada.tipoCodigo || entrada.modeloNum) {
      return { ok: false, erro: 'Produto fora do padrão não tem tema, tipo nem modelo.' }
    }
    const sku = normalizarCodigo(entrada.skuDigitado)
    if (!/^[A-Z0-9]+(-[A-Z0-9]+)*$/.test(sku)) {
      return {
        ok: false,
        erro: 'SKU fora do padrão inválido: use só letras, números e hífen, sem espaço (ex.: PANOAT-Q03).',
      }
    }
    return { ok: true, sku }
  }

  const tema = normalizarCodigo(entrada.temaCodigo)
  const tipo = normalizarCodigo(entrada.tipoCodigo)
  if (!tema || !tipo) return { ok: false, erro: 'Informe o tema e o tipo do produto.' }

  const ehLivre = tema === TEMA_LIVRE
  const usaModelo = Boolean(entrada.tipoTemModelo) && !ehLivre
  const modelo = Math.floor(Number(entrada.modeloNum) || 0)
  let sku = `${tema}-${tipo}`

  if (usaModelo) {
    if (!modelo) return { ok: false, erro: `O tipo ${tipo} exige o número do modelo.` }
    if (modelo < 1 || modelo > 99) return { ok: false, erro: 'O modelo vai de 1 a 99.' }
    sku += `-M${doisDigitos(modelo)}`
  } else if (modelo) {
    return {
      ok: false,
      erro: ehLivre ? 'Produto do tema LIVRE não tem modelo.' : `O tipo ${tipo} não usa modelo.`,
    }
  }

  const qtd = Math.floor(Number(entrada.quantidade) || 0) || 1
  if (ehLivre || qtd > 1) {
    if (qtd < 1 || qtd > 99) return { ok: false, erro: 'A quantidade vai de 1 a 99.' }
    sku += `-Q${doisDigitos(qtd)}`
  }

  return { ok: true, sku }
}
