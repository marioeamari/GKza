// Regras puras da tela Despesa Rápida (/despesa-rapida).
//
// Estabelecimento: a lista da tela vem da coleção `estabelecimentos`, mas o
// campo `fornecedor` de `telegram_registros_pendentes` é relação com
// `fornecedores` (revenda/insumos). Mandar o id de um estabelecimento ali fazia
// o PocketBase recusar o envio inteiro. O estabelecimento vai SÓ como texto em
// `fornecedor_nome` (é o que a Triagem usa para preencher o fornecedor da
// despesa, que em `despesas_compromisso` também é texto).

export const LIMITE_SUGESTOES_DESCRICAO = 12
export const LIMITE_ESTABELECIMENTOS_RECENTES = 10
export const TAMANHO_MAXIMO_ESTABELECIMENTO = 120

interface ItemComDescricao {
  descricao?: string | null
}

interface PendenteComEstabelecimento {
  fornecedor_nome?: string | null
}

/** Nome do estabelecimento limpo (espaços e tamanho máximo). */
export function limparNomeEstabelecimento(nome: string | null | undefined): string {
  return (nome || '').replace(/\s+/g, ' ').trim().slice(0, TAMANHO_MAXIMO_ESTABELECIMENTO)
}

/**
 * Campos de estabelecimento enviados ao criar/editar o registro pendente.
 * Nunca inclui `fornecedor` (relação com `fornecedores`).
 */
export function camposEstabelecimento(nome: string | null | undefined): {
  fornecedor_nome: string | null
} {
  const limpo = limparNomeEstabelecimento(nome)
  return { fornecedor_nome: limpo || null }
}

/**
 * Descrições mais usadas (compromissos + pendentes), da mais frequente para a
 * menos frequente; empate fica com a que apareceu primeiro (mais recente).
 * Junta variações de maiúsculas/espaços, mantendo a primeira grafia vista.
 */
export function montarSugestoesDescricao(
  compromissos: ItemComDescricao[],
  pendentes: ItemComDescricao[],
  limite = LIMITE_SUGESTOES_DESCRICAO,
): string[] {
  const contagem = new Map<string, { texto: string; total: number; ordem: number }>()
  let ordem = 0
  for (const item of [...pendentes, ...compromissos]) {
    const texto = (item.descricao || '').replace(/\s+/g, ' ').trim()
    if (!texto) continue
    const chave = texto.toLowerCase()
    const atual = contagem.get(chave)
    if (atual) atual.total++
    else contagem.set(chave, { texto, total: 1, ordem: ordem++ })
  }
  return [...contagem.values()]
    .sort((a, b) => b.total - a.total || a.ordem - b.ordem)
    .slice(0, limite)
    .map((d) => d.texto)
}

/**
 * Últimos estabelecimentos usados, sem repetir (maiúsculas/espaços ignorados).
 * Primeiro os escolhidos neste aparelho (mais recentes primeiro), depois os
 * dos registros pendentes do servidor (já ordenados por -created), para valer
 * também em outro celular.
 */
export function montarEstabelecimentosRecentes(
  pendentesRecentes: PendenteComEstabelecimento[],
  escolhidosNoAparelho: string[],
  limite = LIMITE_ESTABELECIMENTOS_RECENTES,
): string[] {
  const vistos = new Set<string>()
  const lista: string[] = []
  const nomes = [...escolhidosNoAparelho, ...pendentesRecentes.map((p) => p.fornecedor_nome || '')]
  for (const bruto of nomes) {
    const nome = limparNomeEstabelecimento(bruto)
    if (!nome) continue
    const chave = nome.toLowerCase()
    if (vistos.has(chave)) continue
    vistos.add(chave)
    lista.push(nome)
    if (lista.length >= limite) break
  }
  return lista
}
