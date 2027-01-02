/**
 * Regras puras da importação de produtos por planilha — ETAPA 5, fase 2.
 *
 * Lê as linhas da planilha (já convertidas em objetos pelo xlsx), normaliza os
 * nomes das colunas e divide em lotes de até 100 para a rota
 * POST /backend/v1/produtos/importar (pocketbase/hooks/produtos_importar.js),
 * que valida de novo e decide tudo no servidor.
 */

export const COLUNAS_IMPORTACAO = [
  'tema',
  'tipo',
  'modelo',
  'quantidade',
  'sku_fora_padrao',
  'nome',
  'classificacao',
  'base',
  'custo',
  'curva',
  'apelidos',
] as const

export type ColunaImportacao = (typeof COLUNAS_IMPORTACAO)[number]

export type LinhaImportacao = { linha: number } & Record<ColunaImportacao, string> & {
    /** Só nas telas: id exato do item de base (em vez do nome). */
    base_id?: string
    /** Só nas telas: fornecedor do produto de revenda novo; cria o item de compra junto. */
    base_fornecedor?: string
  }

export const TAMANHO_LOTE_IMPORTACAO = 100

/** Linhas de exemplo do modelo para download. */
export const EXEMPLO_MODELO: Array<Record<ColunaImportacao, string | number>> = [
  {
    tema: 'LIVRE',
    tipo: 'BLEVE',
    modelo: '',
    quantidade: 1,
    sku_fora_padrao: '',
    nome: 'Toalha Leve de Praia',
    classificacao: 'revenda',
    base: 'Toalha Leve',
    custo: '',
    curva: 'A',
    apelidos: 'BLeve',
  },
  {
    tema: 'LIVRE',
    tipo: 'RPERS',
    modelo: '',
    quantidade: 10,
    sku_fora_padrao: '',
    nome: 'Kit 10 Toalha de Rosto Personalizada',
    classificacao: 'kit',
    base: 'Toalha Pequena',
    custo: '',
    curva: '',
    apelidos: 'KIT-10-Pequena;KIT-10-R-Personalizado',
  },
  {
    tema: 'GTA',
    tipo: 'BPESA',
    modelo: 7,
    quantidade: 1,
    sku_fora_padrao: '',
    nome: 'Toalha de Banho GTA modelo 7',
    classificacao: 'revenda',
    base: 'BPesada-Personalizada',
    custo: '',
    curva: 'B',
    apelidos: '',
  },
  {
    tema: '',
    tipo: '',
    modelo: '',
    quantidade: 1,
    sku_fora_padrao: 'PET-COMEDOURO-P',
    nome: 'Comedouro Pet - Menor',
    classificacao: 'fabricacao_propria',
    base: '',
    custo: 5,
    curva: '',
    apelidos: 'Comedouro-Pet-menor',
  },
]

function chaveColuna(cabecalho: string): string {
  return cabecalho
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
}

function celula(valor: unknown): string {
  if (valor === null || valor === undefined) return ''
  return String(valor).trim()
}

/**
 * Converte as linhas lidas da planilha em linhas de importação.
 * - Cabeçalhos sem diferenciar maiúsculas, acentos, espaços ou hífens
 *   ("SKU fora padrão" = "sku_fora_padrao"; "Classificação" = "classificacao").
 * - Linhas totalmente vazias são ignoradas.
 * - `linha` = número da linha na planilha (cabeçalho = linha 1).
 */
export function lerLinhasPlanilha(registros: Array<Record<string, unknown>>): LinhaImportacao[] {
  const saida: LinhaImportacao[] = []
  registros.forEach((registro, indice) => {
    const porColuna: Record<string, string> = {}
    for (const [cab, valor] of Object.entries(registro)) {
      porColuna[chaveColuna(cab)] = celula(valor)
    }
    const linha = { linha: indice + 2 } as LinhaImportacao
    let vazia = true
    for (const col of COLUNAS_IMPORTACAO) {
      const v = porColuna[col] ?? ''
      linha[col] = v
      if (v !== '') vazia = false
    }
    if (!vazia) saida.push(linha)
  })
  return saida
}

/** Colunas do modelo que não aparecem no cabeçalho da planilha. */
export function colunasFaltando(cabecalhos: string[]): ColunaImportacao[] {
  const presentes = new Set(cabecalhos.map(chaveColuna))
  return COLUNAS_IMPORTACAO.filter((c) => !presentes.has(c))
}

export function dividirEmLotes<T>(itens: T[], tamanho = TAMANHO_LOTE_IMPORTACAO): T[][] {
  const lotes: T[][] = []
  for (let i = 0; i < itens.length; i += tamanho) lotes.push(itens.slice(i, i + tamanho))
  return lotes
}
