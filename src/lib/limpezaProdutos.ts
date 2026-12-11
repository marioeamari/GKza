/**
 * Regras puras da limpeza total de produtos (ETAPA 4 — uso único).
 * A confirmação forte exige exportar nesta sessão E digitar a frase exata.
 */

export const FRASE_APAGAR_TODOS_PRODUTOS = 'APAGAR TODOS OS PRODUTOS'

export function podeApagarTudo(exportouNaSessao: boolean, textoDigitado: string): boolean {
  if (!exportouNaSessao) return false
  return textoDigitado.trim() === FRASE_APAGAR_TODOS_PRODUTOS
}

export function nomeArquivoExportacao(data: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `produtos-gkza-${data.getFullYear()}-${pad(data.getMonth() + 1)}-${pad(data.getDate())}.xlsx`
}

/** Objetos e listas viram texto JSON para caberem em uma célula da planilha. */
export function planificarLinhas(
  linhas: Array<Record<string, unknown>>,
): Array<Record<string, unknown>> {
  return linhas.map((linha) => {
    const saida: Record<string, unknown> = {}
    for (const chave of Object.keys(linha)) {
      const valor = linha[chave]
      saida[chave] =
        valor !== null && typeof valor === 'object' ? JSON.stringify(valor) : (valor ?? null)
    }
    return saida
  })
}
