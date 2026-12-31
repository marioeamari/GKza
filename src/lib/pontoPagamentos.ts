/**
 * pontoPagamentos — regras do aviso "Pagamento realizado" na tela de ponto.
 *
 * Decisão do Mario (31/12/2026): o pagamento da folha não depende mais da
 * conferência do colaborador. O admin registra o pagamento quando quiser; o
 * colaborador só é AVISADO, na tela de ponto, de que o pagamento foi feito.
 * Não há mais botão de conferir/confirmar folha nem dias a confirmar.
 */

export interface FolhaParaAviso {
  id: string
  periodo_inicio: string
  periodo_fim: string
  a_receber: number
  quitada: boolean
  data_quitacao?: string
}

/** Quantos pagamentos recentes a tela de ponto mostra. */
export const LIMITE_PAGAMENTOS_AVISO = 3

function chaveData(txt: string | undefined): string {
  return (txt || '').trim().slice(0, 10)
}

/**
 * Pagamentos realizados para avisar o colaborador: só folhas quitadas, da
 * quitação mais recente para a mais antiga (empate: fim do período mais
 * recente primeiro), no máximo `limite`.
 */
export function pagamentosParaAviso<T extends FolhaParaAviso>(
  folhas: T[],
  limite: number = LIMITE_PAGAMENTOS_AVISO,
): T[] {
  return folhas
    .filter((f) => f.quitada)
    .slice()
    .sort((a, b) => {
      const qa = chaveData(a.data_quitacao) || chaveData(a.periodo_fim)
      const qb = chaveData(b.data_quitacao) || chaveData(b.periodo_fim)
      if (qa !== qb) return qa < qb ? 1 : -1
      const fa = chaveData(a.periodo_fim)
      const fb = chaveData(b.periodo_fim)
      if (fa !== fb) return fa < fb ? 1 : -1
      return 0
    })
    .slice(0, Math.max(0, limite))
}
