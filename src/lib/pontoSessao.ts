/**
 * pontoSessao — sessão local do colaborador na estação de ponto.
 *
 * REGRA NOVA (aparelho autorizado): o token_sessao do colaborador e o vínculo
 * (id/nome) vivem SOMENTE EM MEMÓRIA (estado React desta aba). Nada vai para
 * localStorage/sessionStorage — fechar a aba encerra a sessão. A chave do
 * aparelho autorizado fica em localStorage 'gkza_estacao_chave' e é tratada
 * exclusivamente por src/services/pontoApi (header X-Estacao-Chave).
 *
 * Chaves legadas ('gkza_funcionario_session_token' e o vínculo salvo) são
 * apagadas ao carregar a tela (ver limparResiduosLegados()).
 */
export interface PontoSessaoVinculo {
  funcionarioId: string
  funcionarioNome: string
  estacaoId: string
}

let tokenEmMemoria: string | null = null
let vinculoEmMemoria: PontoSessaoVinculo | null = null

/** Apaga resíduos legados (token/vínculo salvos no navegador). */
export function limparResiduosLegados(): void {
  try {
    localStorage.removeItem('gkza_funcionario_session_token')
    localStorage.removeItem('gkza_funcionario_session_vinculo')
  } catch {
    // storage indisponível — nada a limpar
  }
}

export function lerTokenSessao(): string | null {
  return tokenEmMemoria
}

export function lerVinculoSessao(): PontoSessaoVinculo | null {
  return vinculoEmMemoria
}

export function gravarSessao(token: string, vinculo: PontoSessaoVinculo): void {
  tokenEmMemoria = token
  vinculoEmMemoria = { ...vinculo }
}

export function limparSessao(): void {
  tokenEmMemoria = null
  vinculoEmMemoria = null
}
