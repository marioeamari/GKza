/**
 * FuncionarioPontoPage — estação de ponto do colaborador.
 *
 * REGRA NOVA (aparelho autorizado): a estação identifica-se pelo header
 * X-Estacao-Chave (localStorage 'gkza_estacao_chave') — não há mais token na
 * URL. Orquestra a sessão (usePontoSessao) e as duas telas: login (seleção de
 * colaborador + PIN conferido SOMENTE pelo servidor) e painel principal.
 * Toda chamada de rede passa pelo serviço pontoApi (rotas POST
 * /backend/v1/ponto/*) — nenhum acesso direto a coleções funcionarios_* via
 * SDK PocketBase nesta tela, e o PIN nunca é persistido no navegador.
 *
 * Quando o aparelho não está autorizado (codigo 'aparelho_nao_autorizado' em
 * qualquer resposta), mostra SOMENTE a mensagem única — sem nomes, sem PIN.
 */
import { useCallback, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useToast } from '@/hooks/use-toast'
import { PontoTelaLogin } from '@/pages/ponto/PontoTelaLogin'
import { PontoTelaPrincipal } from '@/pages/ponto/PontoTelaPrincipal'
import { usePontoSessao } from '@/pages/ponto/usePontoSessao'
import { PontoApiError } from '@/services/pontoApi'

export default function FuncionarioPontoPage() {
  const { toast } = useToast()
  const {
    token,
    vinculo,
    funcionarios,
    carregandoEstacao,
    erroEstacao,
    aparelhoNaoAutorizado,
    recarregarEstacao,
    entrar,
    sair,
  } = usePontoSessao()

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
        if (err.codigo === 'aparelho_nao_autorizado') {
          // a tela de não autorizado assume a renderização; nada a fazer aqui
          return
        }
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
    void sair().then(() => {
      setFuncionarioSelecionado(null)
      setPin('')
      void recarregarEstacao()
    })
  }, [sair, recarregarEstacao])

  if (aparelhoNaoAutorizado) {
    return (
      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
        <AlertTriangle className="h-12 w-12 text-amber-500" aria-hidden="true" />
        <h1 className="text-2xl font-bold">Aparelho não autorizado</h1>
        <p className="text-lg text-muted-foreground">
          Este aparelho não está autorizado para registrar ponto. Peça ao administrador.
        </p>
      </div>
    )
  }

  if (token && vinculo) {
    return (
      <PontoTelaPrincipal
        nomeColaborador={vinculo.funcionarioNome || 'Colaborador'}
        aoSair={aoSair}
        aoAparelhoNaoAutorizado={() => {
          void sair()
          setFuncionarioSelecionado(null)
          setPin('')
          void recarregarEstacao()
        }}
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
