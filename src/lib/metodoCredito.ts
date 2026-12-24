import type { MetodoPagamento } from '@/types/domain'

/**
 * Identifica se um método de pagamento corresponde à modalidade Crédito.
 * Aceita objeto MetodoPagamento, ID do método (com metodosList opcional para lookup) ou string com código/nome.
 * Identifica crédito por:
 * - código 'Credito' ou 'cartao_credito' (case insensitive)
 * - nome contendo 'crédito' ou 'credito' (excluindo 'débito' / 'debito')
 * - tipo 'cartao' ou 'credito' desde que o nome/código NÃO contenha débito
 */
export const isMetodoCredito = (
  metodo?: MetodoPagamento | string | null,
  metodosList?: MetodoPagamento[],
): boolean => {
  if (!metodo) return false

  let metodoObj: MetodoPagamento | undefined

  if (typeof metodo === 'object') {
    metodoObj = metodo
  } else if (typeof metodo === 'string') {
    if (metodosList && metodosList.length > 0) {
      metodoObj = metodosList.find((m) => m.id === metodo || m.codigo === metodo)
    }
  }

  const codigo = (metodoObj ? metodoObj.codigo : typeof metodo === 'string' ? metodo : '') || ''
  const nome = (metodoObj ? metodoObj.nome : typeof metodo === 'string' ? metodo : '') || ''
  const tipo = (metodoObj ? metodoObj.tipo : '') || ''

  const cLower = codigo.toLowerCase().trim()
  const nLower = nome.toLowerCase().trim()
  const tLower = tipo.toLowerCase().trim()

  // Se explicitamente falar em débito, nunca é crédito
  if (nLower.includes('débito') || nLower.includes('debito') || cLower.includes('debito')) {
    return false
  }

  // Código conhecido
  if (
    cLower === 'credito' ||
    cLower === 'cartao_credito' ||
    cLower === 'cartao-credito' ||
    cLower === 'cartaocredito'
  ) {
    return true
  }

  // Nome contém crédito/credito
  if (nLower.includes('crédito') || nLower.includes('credito')) {
    return true
  }

  // Tipo 'cartao' sem débito (e que não seja pix/boleto/transferencia/dinheiro)
  if (tLower === 'cartao' || tLower === 'credito') {
    return true
  }

  return false
}
