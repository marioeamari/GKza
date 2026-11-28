/**
 * FuncionarioPontoPage — estação de ponto do colaborador.
 *
 * Orquestra a sessão (usePontoSessao) e as duas telas: login (seleção de
 * colaborador + PIN, conferido SOMENTE pelo servidor) e painel principal.
 * Toda chamada de rede passa pelo serviço pontoApi (rotas POST
 * /backend/v1/ponto/*, header X-Ponto-Token) — nenhum acesso direto a
 * coleções funcionarios_* via SDK PocketBase, e o PIN nunca é persistido no
 * navegador. O token da estação vem da rota /funcionarios/ponto/:token.
 */
import { useCallback, useMemo, useState } from 'react'
import { useToast } from '@/hooks/use-toast'
import { PontoTelaLogin } from '@/pages/ponto/PontoTelaLogin'
import { PontoTelaPrincipal } from '@/pages/ponto/PontoTelaPrincipal'
import { usePontoSessao } from '@/pages/ponto/usePontoSessao'
import { PontoApiError } from '@/services/pontoApi'

function estacaoTokenDaRota(): string | null {
  const params = new URLSearchParams(window.location.search)
  const q = params.get('estacao') || params.get('estacao_id') || params.get('token')
  if (q) return q
  const partes = window.location.pathname.split('/').filter(Boolean)
  const idx = partes.indexOf('ponto')
  if (idx !== -1 && partes.length > idx + 1) return partes[idx + 1]
  return null
}

export default function FuncionarioPontoPage() {
  const { toast } = useToast()
  const tokenEstacao = useMemo(estacaoTokenDaRota, [])
  const {
    token,
    vinculo,
    funcionarios,
    carregandoEstacao,
    erroEstacao,
    recarregarEstacao,
    entrar,
    sair,
  } = usePontoSessao(tokenEstacao ?? undefined)

  const [funcionarioSelecionado, setFuncionarioSelecionado] = useState<string | null>(null)
  const [pin, setPin] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const submeterLogin = useCallback(async () => {
    if (!funcionarioSelecionado || !pin || submitting) return
    setSubmitting(true)
    try {
      await entrar(funcionarioSelecionado, pin)
      setPin('')
    } catch (err) {
      if (err instanceof PontoApiError) {
        const complemento =
          err.status === 423 && err.minutosRestantes
            ? ` Tente novamente em ${err.minutosRestantes} min.`
            : err.tentativasRestantes != null
              ? ` Tentativas restantes: ${err.tentativasRestantes}.`
              : ''
        toast({
          title: err.status === 423 ? 'PIN bloqueado' : 'PIN incorreto',
          description: `${err.message}${complemento}`,
          variant: 'destructive',
        })
      } else {
        toast({
          title: 'Falha no login',
          description: 'Tente novamente em instantes.',
          variant: 'destructive',
        })
      }
    } finally {
      setSubmitting(false)
    }
  }, [funcionarioSelecionado, pin, submitting, entrar, toast])

  const aoSair = useCallback(() => {
    sair()
    setFuncionarioSelecionado(null)
    setPin('')
    void recarregarEstacao()
  }, [sair, recarregarEstacao])

  if (token && vinculo) {
    return (
      <PontoTelaPrincipal
        nomeColaborador={vinculo.funcionarioNome || 'Colaborador'}
        estacaoNome="Estação de ponto"
        tokenEstacao={tokenEstacao ?? ''}
        aoSair={aoSair}
      />
    )
  }

  return (
    <PontoTelaLogin
      carregandoEstacao={carregandoEstacao}
      erroEstacao={erroEstacao}
      funcionarios={funcionarios}
      recarregarEstacao={() => void recarregarEstacao()}
      funcionarioSelecionado={funcionarioSelecionado}
      aoSelecionarFuncionario={setFuncionarioSelecionado}
      pin={pin}
      aoDigitarPin={setPin}
      submeterLogin={() => void submeterLogin()}
      submitting={submitting}
    />
  )
}
