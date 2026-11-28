/**
 * pontoSessao — sessão local do colaborador na estação de ponto.
 *
 * O token_sessao vem SEMPRE do servidor (rota POST /backend/v1/ponto/login,
 * que compara o PIN no servidor). O PIN nunca é comparado nem persistido no
 * navegador — só o token e o vínculo (id/nome) ficam guardados aqui.
 */
import {
  SESSION_STORAGE_KEY,
  limparTokenSessao,
  lerTokenSessao as lerTokenPontoApi,
  salvarTokenSessao,
} from '@/services/pontoApi'

const CHAVE_VINCULO = 'gkza_funcionario_session_vinculo'

export interface PontoSessaoVinculo {
  funcionarioId: string
  funcionarioNome: string
  estacaoId: string
}

export function lerTokenSessao(): string | null {
  return lerTokenPontoApi() || null
}

export function lerVinculoSessao(): PontoSessaoVinculo | null {
  try {
    const bruto = localStorage.getItem(CHAVE_VINCULO)
    if (!bruto) return null
    const dados = JSON.parse(bruto) as Partial<PontoSessaoVinculo>
    if (!dados.funcionarioId || !dados.funcionarioNome || !dados.estacaoId) return null
    return {
      funcionarioId: dados.funcionarioId,
      funcionarioNome: dados.funcionarioNome,
      estacaoId: dados.estacaoId,
    }
  } catch {
    return null
  }
}

export function gravarSessao(token: string, vinculo: PontoSessaoVinculo): void {
  salvarTokenSessao(token)
  try {
    localStorage.setItem(
      CHAVE_VINCULO,
      JSON.stringify({
        funcionarioId: vinculo.funcionarioId,
        funcionarioNome: vinculo.funcionarioNome,
        estacaoId: vinculo.estacaoId,
      }),
    )
  } catch {
    // localStorage indisponível — a sessão só vive em memória nesta aba
  }
}

export function limparSessao(): void {
  limparTokenSessao()
  try {
    localStorage.removeItem(CHAVE_VINCULO)
  } catch {
    // nada a limpar
  }
}
