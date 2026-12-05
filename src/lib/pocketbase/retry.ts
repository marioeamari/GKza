/**
 * Wrapper de retry para consultas de leitura ao PocketBase.
 *
 * A carga inicial de várias telas dispara consultas em Promise.all; se
 * sobrepuserem outra carga (remount/navegação rápida), algumas podem cair no
 * rate limit do servidor (HTTP 429) — ou falhar por erro de rede transitório.
 * A consulta é refeita no máximo 2 vezes (espera de 300ms e 900ms) antes de
 * propagar o erro. Mesmo comportamento de comRetry429 em services/triagem.ts.
 */

type OpcoesRetry = {
  /** Rótulo para o aviso no console (ex.: 'cadastrosService.listEmpresas'). */
  label?: string
}

function extrairStatus(err: unknown): number | undefined {
  const e = err as { status?: number; response?: { status?: number } } | null
  return e?.status ?? e?.response?.status
}

export async function withRetry<T>(
  consulta: () => Promise<T>,
  opcoes: OpcoesRetry = {},
): Promise<T> {
  const esperasMs = [300, 900]
  const rotulo = opcoes.label ? `[${opcoes.label}]` : '[Retry]'
  for (let tentativa = 0; ; tentativa++) {
    try {
      return await consulta()
    } catch (err) {
      const status = extrairStatus(err)
      const podeTentar = tentativa < esperasMs.length && (status === 429 || status === undefined)
      if (!podeTentar) throw err
      console.warn(
        `${rotulo} Consulta recebeu ${status === 429 ? 'HTTP 429' : 'erro de rede'}; tentando novamente em ${esperasMs[tentativa]}ms...`,
      )
      await new Promise((r) => setTimeout(r, esperasMs[tentativa]))
    }
  }
}
