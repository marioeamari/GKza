/**
 * usePontoSessao — hook de sessão do colaborador na estação de ponto.
 *
 * Valida o token da estação da URL (rota pública /ponto/estacao — se responder,
 * a estação é válida e devolve a lista de colaboradores), faz o login com PIN
 * (rota /ponto/login — o PIN é comparado SOMENTE no servidor) e guarda a sessão
 * local (token_sessao + vínculo id/nome) via src/lib/pontoSessao.
 */
import { useCallback, useEffect, useState } from 'react'
import {
  listarFuncionariosEstacao,
  loginPonto,
  PontoApiError,
  type PontoEstacaoInfo,
} from '@/services/pontoApi'
import {
  gravarSessao,
  lerTokenSessao,
  lerVinculoSessao,
  limparSessao,
  type PontoSessaoVinculo,
} from '@/lib/pontoSessao'

export interface UsePontoSessaoRetorno {
  token: string | null
  vinculo: PontoSessaoVinculo | null
  funcionarios: PontoEstacaoInfo[]
  carregandoEstacao: boolean
  erroEstacao: string | null
  recarregarEstacao: () => Promise<void>
  entrar: (funcionarioId: string, pin: string) => Promise<void>
  sair: () => void
}

export function usePontoSessao(tokenEstacao?: string): UsePontoSessaoRetorno {
  const [token, setToken] = useState<string | null>(() => lerTokenSessao() || null)
  const [vinculo, setVinculo] = useState<PontoSessaoVinculo | null>(() => lerVinculoSessao())
  const [funcionarios, setFuncionarios] = useState<PontoEstacaoInfo[]>([])
  const [carregandoEstacao, setCarregandoEstacao] = useState<boolean>(true)
  const [erroEstacao, setErroEstacao] = useState<string | null>(null)

  const recarregarEstacao = useCallback(async () => {
    if (!tokenEstacao) {
      setCarregandoEstacao(false)
      setErroEstacao('Estação não informada na URL.')
      return
    }
    setCarregandoEstacao(true)
    setErroEstacao(null)
    try {
      const lista = await listarFuncionariosEstacao(tokenEstacao)
      setFuncionarios(lista)
      // Sessão de outra estação não vale aqui
      const v = lerVinculoSessao()
      if (v && v.estacaoId !== tokenEstacao) {
        limparSessao()
        setToken(null)
        setVinculo(null)
      }
    } catch (err) {
      setErroEstacao(
        err instanceof PontoApiError
          ? err.message
          : 'Não foi possível carregar a estação. Verifique a conexão.',
      )
    } finally {
      setCarregandoEstacao(false)
    }
  }, [tokenEstacao])

  useEffect(() => {
    void recarregarEstacao()
  }, [recarregarEstacao])

  const entrar = useCallback(
    async (funcionarioId: string, pin: string): Promise<void> => {
      if (!tokenEstacao) throw new PontoApiError('Estação não informada na URL.', 0)
      if (!pin) throw new PontoApiError('Digite o PIN.', 0)
      const r = await loginPonto({ tokenEstacao, funcionarioId, pin })
      const nome = funcionarios.find((f) => f.id === funcionarioId)?.nome ?? ''
      gravarSessao(r.token, { funcionarioId, funcionarioNome: nome, estacaoId: tokenEstacao })
      setToken(r.token)
      setVinculo({ funcionarioId, funcionarioNome: nome, estacaoId: tokenEstacao })
    },
    [tokenEstacao, funcionarios],
  )

  const sair = useCallback(() => {
    limparSessao()
    setToken(null)
    setVinculo(null)
  }, [])

  return {
    token,
    vinculo,
    funcionarios,
    carregandoEstacao,
    erroEstacao,
    recarregarEstacao,
    entrar,
    sair,
  }
}
