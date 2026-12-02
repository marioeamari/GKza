/**
 * usePontoSessao — hook de sessão do colaborador na estação de ponto.
 *
 * REGRA NOVA (aparelho autorizado): a estação é identificada pelo header
 * X-Estacao-Chave (localStorage 'gkza_estacao_chave', tratado só pelo
 * pontoApi) — não há mais token na URL. A sessão do colaborador (token_sessao
 * + vínculo id/nome) vive SOMENTE EM MEMÓRIA via src/lib/pontoSessao: nada em
 * localStorage/sessionStorage.
 *
 * Quando qualquer chamada responde codigo 'aparelho_nao_autorizado', a tela
 * exibe a mensagem única de aparelho não autorizado (sem lista de nomes).
 */
import { useCallback, useEffect, useState } from 'react'
import {
  listarFuncionariosEstacao,
  loginPonto,
  logoutPonto,
  PontoApiError,
  type PontoEstacaoInfo,
} from '@/services/pontoApi'
import {
  gravarSessao,
  lerTokenSessao,
  lerVinculoSessao,
  limparResiduosLegados,
  limparSessao,
  type PontoSessaoVinculo,
} from '@/lib/pontoSessao'

export const MENSAGEM_APARELHO_NAO_AUTORIZADO =
  'Este aparelho não está autorizado para registrar ponto. Peça ao administrador.'

export interface UsePontoSessaoRetorno {
  token: string | null
  vinculo: PontoSessaoVinculo | null
  funcionarios: PontoEstacaoInfo[]
  carregandoEstacao: boolean
  /** null = ok; 'nao_autorizado' = mostrar mensagem única; string = outro erro */
  erroEstacao: string | null
  /** true quando a 401 foi 'aparelho_nao_autorizado' (mensagem única, sem PIN). */
  aparelhoNaoAutorizado: boolean
  recarregarEstacao: () => Promise<void>
  entrar: (funcionarioId: string, pin: string) => Promise<void>
  /** Sai da sessão do colaborador e avisa o servidor (/ponto/logout). */
  sair: () => Promise<void>
}

function codigoDe(err: unknown): string | null {
  return err instanceof PontoApiError && err.codigo ? err.codigo : null
}

export function usePontoSessao(): UsePontoSessaoRetorno {
  const [token, setToken] = useState<string | null>(() => lerTokenSessao())
  const [vinculo, setVinculo] = useState<PontoSessaoVinculo | null>(() => lerVinculoSessao())
  const [funcionarios, setFuncionarios] = useState<PontoEstacaoInfo[]>([])
  const [carregandoEstacao, setCarregandoEstacao] = useState<boolean>(true)
  const [erroEstacao, setErroEstacao] = useState<string | null>(null)
  const [aparelhoNaoAutorizado, setAparelhoNaoAutorizado] = useState<boolean>(false)

  const recarregarEstacao = useCallback(async () => {
    setCarregandoEstacao(true)
    setErroEstacao(null)
    setAparelhoNaoAutorizado(false)
    try {
      const lista = await listarFuncionariosEstacao()
      setFuncionarios(lista)
    } catch (err) {
      if (codigoDe(err) === 'aparelho_nao_autorizado') {
        setAparelhoNaoAutorizado(true)
      } else {
        setErroEstacao(
          err instanceof PontoApiError
            ? err.message
            : 'Não foi possível carregar a estação. Verifique a conexão.',
        )
      }
    } finally {
      setCarregandoEstacao(false)
    }
  }, [])

  useEffect(() => {
    limparResiduosLegados()
    void recarregarEstacao()
  }, [recarregarEstacao])

  const entrar = useCallback(
    async (funcionarioId: string, pin: string): Promise<void> => {
      if (!pin) throw new PontoApiError('Digite o PIN.', 0)
      try {
        const r = await loginPonto({ funcionarioId, pin })
        const nome = funcionarios.find((f) => f.id === funcionarioId)?.nome ?? ''
        gravarSessao(r.token, { funcionarioId, funcionarioNome: nome, estacaoId: 'local' })
        setToken(r.token)
        setVinculo({ funcionarioId, funcionarioNome: nome, estacaoId: 'local' })
      } catch (err) {
        if (codigoDe(err) === 'aparelho_nao_autorizado') {
          setAparelhoNaoAutorizado(true)
          setVinculo(null)
          setToken(null)
          limparSessao()
        }
        throw err
      }
    },
    [funcionarios],
  )

  const sair = useCallback(async () => {
    try {
      await logoutPonto()
    } catch {
      // sair localmente mesmo se o servidor falhar
    } finally {
      limparSessao()
      setToken(null)
      setVinculo(null)
    }
  }, [])

  return {
    token,
    vinculo,
    funcionarios,
    carregandoEstacao,
    erroEstacao,
    aparelhoNaoAutorizado,
    recarregarEstacao,
    entrar,
    sair,
  }
}
