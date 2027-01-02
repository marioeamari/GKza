/**
 * Vínculo de códigos dos canais em lista (Lucro por Canais). A pessoa cola as
 * linhas do Excel (código no canal + SKU do GKza) e confere uma a uma: aqui só
 * se monta a conferência, nada é gravado. Servidor: lucro_vinculos.js.
 */

export interface ProdutoVinculo {
  id: string
  sku: string
  nome: string
  sku_por_canal?: Array<{ canal?: string; sku_externo?: string }> | null
}

export interface VinculoFeito {
  produto: string
  sku: string
  codigo: string
  /** id do canal ou "todos" */
  canal: string
}

export type EstadoLinha = 'pronto' | 'ja_vinculado' | 'problema'

export interface LinhaVinculo {
  chave: string
  codigo: string
  skuInformado: string
  /** id do produto; vazio quando o SKU não existe ou não foi informado */
  produto: string
  estado: EstadoLinha
  aviso: string
}

const min = (t: unknown) =>
  String(t ?? '')
    .trim()
    .toLowerCase()

/** Todos os vínculos já gravados, um por código. */
export function listarVinculosFeitos(produtos: ProdutoVinculo[]): VinculoFeito[] {
  const saida: VinculoFeito[] = []
  for (const p of produtos) {
    if (!Array.isArray(p.sku_por_canal)) continue
    for (const ap of p.sku_por_canal) {
      const canal = min(ap?.canal)
      for (const codigo of String(ap?.sku_externo ?? '').split(/[,;]/)) {
        if (!codigo.trim()) continue
        saida.push({
          produto: p.id,
          sku: p.sku,
          codigo: codigo.trim(),
          canal: !canal || canal === 'global' ? 'todos' : String(ap.canal).trim(),
        })
      }
    }
  }
  return saida.sort((a, b) => a.codigo.localeCompare(b.codigo, 'pt-BR', { numeric: true }))
}

/** Separa o texto colado em pares código + SKU (SKU vazio quando só há códigos). */
export function separarTexto(texto: string): Array<{ codigo: string; sku: string }> {
  const pares: Array<{ codigo: string; sku: string }> = []
  for (const linha of texto.split(/\r?\n/)) {
    if (!linha.trim()) continue
    if (linha.includes('\t')) {
      const [codigo = '', sku = ''] = linha.split('\t').map((c) => c.trim())
      if (!codigo || /^(sku|c[oó]digo)\b.*canal/i.test(codigo)) continue // cabeçalho
      pares.push({ codigo, sku })
      continue
    }
    for (const codigo of linha.split(/[,;]/)) {
      if (codigo.trim()) pares.push({ codigo: codigo.trim(), sku: '' })
    }
  }
  return pares
}

/** Monta a conferência. `destino` é o id do canal ou "todos". */
export function conferirVinculos(
  texto: string,
  produtos: ProdutoVinculo[],
  destino: string,
  produtoPadrao = '',
): LinhaVinculo[] {
  const porSku = new Map(produtos.map((p) => [min(p.sku), p]))
  const feitos = new Map<string, VinculoFeito[]>()
  for (const v of listarVinculosFeitos(produtos)) {
    const c = min(v.codigo)
    feitos.set(c, [...(feitos.get(c) ?? []), v])
  }
  const alvo = min(destino)
  const vistos = new Map<string, LinhaVinculo>()
  const linhas: LinhaVinculo[] = []

  for (const { codigo, sku } of separarTexto(texto)) {
    const chave = min(codigo)
    const produto = sku ? (porSku.get(min(sku))?.id ?? '') : produtoPadrao
    const repetida = vistos.get(chave)
    if (repetida) {
      if (repetida.produto !== produto) {
        repetida.estado = 'problema'
        repetida.aviso = 'Aparece na lista com dois destinos diferentes.'
      }
      continue
    }
    const linha: LinhaVinculo = {
      chave,
      codigo,
      skuInformado: sku,
      produto,
      estado: 'pronto',
      aviso: '',
    }
    const problema = (aviso: string) => {
      linha.estado = 'problema'
      linha.aviso = aviso
    }
    const mesmoSku = porSku.get(chave)
    const outro = (feitos.get(chave) ?? []).find(
      (v) =>
        v.produto !== produto && (alvo === 'todos' || v.canal === 'todos' || min(v.canal) === alvo),
    )
    if (codigo.length > 120 || /[,;]/.test(codigo)) problema('Código longo demais ou com vírgula.')
    else if (sku && !produto) problema(`O SKU ${sku} não existe no GKza.`)
    else if (!produto) problema('Falta o SKU do GKza.')
    else if (mesmoSku && mesmoSku.id !== produto) problema(`É o SKU do produto ${mesmoSku.sku}.`)
    else if (outro) problema(`Já está vinculado a ${outro.sku}.`)
    else if (
      mesmoSku ||
      (feitos.get(chave) ?? []).some(
        (v) => v.produto === produto && (v.canal === 'todos' || min(v.canal) === alvo),
      )
    ) {
      linha.estado = 'ja_vinculado'
      linha.aviso = 'Já vinculado.'
    }
    vistos.set(chave, linha)
    linhas.push(linha)
  }
  return linhas
}
