/**
 * PontoTelaLogin — seleção de colaborador + entrada de PIN.
 *
 * Mostrada quando o aparelho está autorizado (header X-Estacao-Chave conferido
 * pelo servidor via POST /backend/v1/ponto/estacao) e o colaborador ainda não
 * abriu a sessão. O PIN é enviado ao servidor (POST /backend/v1/ponto/login) —
 * nunca é comparado nem persistido no navegador.
 *
 * Layout para tablet: botões de nome grandes, teclado numérico grande, sem
 * menus nem links para outras partes do sistema.
 */
import { useEffect, useRef } from 'react'
import { AlertTriangle, Loader2, RefreshCw, UserRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import type { PontoEstacaoInfo } from '@/services/pontoApi'

export interface PontoTelaLoginProps {
  carregandoEstacao: boolean
  erroEstacao: string | null
  funcionarios: PontoEstacaoInfo[]
  recarregarEstacao: () => void
  funcionarioSelecionado: string | null
  aoSelecionarFuncionario: (id: string) => void
  pin: string
  aoDigitarPin: (pin: string) => void
  submeterLogin: () => void
  submitting: boolean
}

const DIGITOS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '←'] as const

export function PontoTelaLogin(props: PontoTelaLoginProps) {
  const inputPinRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (props.funcionarioSelecionado) inputPinRef.current?.focus()
  }, [props.funcionarioSelecionado])

  const teclar = (tecla: (typeof DIGITOS)[number]) => {
    if (props.submitting) return
    if (tecla === 'C') props.aoDigitarPin('')
    else if (tecla === '←') props.aoDigitarPin(props.pin.slice(0, -1))
    else if (props.pin.length < 8) props.aoDigitarPin(props.pin + tecla)
  }

  if (props.carregandoEstacao) {
    return (
      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center gap-4 p-6">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
        <p className="text-sm text-muted-foreground">Carregando estação…</p>
      </div>
    )
  }

  if (props.erroEstacao) {
    return (
      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center gap-4 p-6">
        <AlertTriangle className="h-10 w-10 text-amber-500" aria-hidden="true" />
        <h1 className="text-center text-lg font-semibold">Estação não reconhecida</h1>
        <p className="text-center text-sm text-muted-foreground">{props.erroEstacao}</p>
        <Button onClick={props.recarregarEstacao} className="gap-2">
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Tentar novamente
        </Button>
      </div>
    )
  }

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col gap-6 p-6">
      <header className="flex flex-col items-center gap-1 text-center">
        <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          Estação de ponto
        </p>
        <h1 className="text-3xl font-bold">Registro de ponto</h1>
        <p className="text-base text-muted-foreground">
          {props.funcionarioSelecionado ? 'Digite seu PIN' : 'Selecione seu nome e digite seu PIN'}
        </p>
      </header>

      <section
        aria-label="Colaboradores da estação"
        className="grid grid-cols-2 gap-3 sm:grid-cols-3"
      >
        {props.funcionarios.length === 0 ? (
          <Card className="col-span-full">
            <CardContent className="py-8 text-center text-sm text-muted-foreground">
              Nenhum colaborador ativo nesta estação.
            </CardContent>
          </Card>
        ) : (
          props.funcionarios.map((f) => {
            const selecionado = props.funcionarioSelecionado === f.id
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => props.aoSelecionarFuncionario(f.id)}
                aria-pressed={selecionado}
                className={`flex min-h-16 items-center justify-center gap-3 rounded-xl border px-4 py-4 text-left text-lg font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  selecionado
                    ? 'border-primary bg-primary/5 ring-2 ring-primary'
                    : 'border-border bg-card hover:bg-muted/60'
                }`}
              >
                <span
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                    selecionado ? 'bg-primary text-primary-foreground' : 'bg-muted'
                  }`}
                >
                  <UserRound className="h-6 w-6" aria-hidden="true" />
                </span>
                <span className="min-w-0 truncate">{f.nome}</span>
              </button>
            )
          })
        )}
      </section>

      {props.funcionarioSelecionado && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">PIN do colaborador</CardTitle>
            <CardDescription>
              Seu PIN é conferido pelo servidor. Após 5 erros, o acesso fica bloqueado por 15
              minutos.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (props.pin && !props.submitting) props.submeterLogin()
              }}
            >
              <div
                aria-hidden="true"
                className="mb-4 flex h-16 items-center justify-center gap-3 rounded-xl border bg-muted/30 text-3xl font-mono tracking-[0.5em]"
              >
                {props.pin ? (
                  props.pin.replace(/./g, '•')
                ) : (
                  <span className="text-muted-foreground">PIN</span>
                )}
              </div>
              {/* Campo real (não visível) para acessibilidade e leitura por leitor de tela */}
              <label htmlFor="pin" className="sr-only">
                PIN do colaborador
              </label>
              <input
                id="pin"
                ref={inputPinRef}
                type="password"
                inputMode="numeric"
                autoComplete="one-time-code"
                className="sr-only"
                value={props.pin}
                onChange={(e) => props.aoDigitarPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                disabled={props.submitting}
              />
              <div role="group" aria-label="Teclado numérico" className="grid grid-cols-3 gap-3">
                {DIGITOS.map((tecla) => (
                  <button
                    key={tecla}
                    type="button"
                    onClick={() => teclar(tecla)}
                    disabled={props.submitting}
                    aria-label={tecla === 'C' ? 'Limpar' : tecla === '←' ? 'Apagar' : tecla}
                    className="min-h-16 rounded-xl border bg-card py-4 text-2xl font-bold transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                  >
                    {tecla === 'C' ? (
                      <span className="text-base font-semibold">Limpar</span>
                    ) : tecla === '←' ? (
                      <span className="text-base font-semibold">Apagar</span>
                    ) : (
                      tecla
                    )}
                  </button>
                ))}
              </div>
              <Button
                type="submit"
                className="mt-4 h-14 w-full gap-2 text-lg"
                disabled={!props.pin || props.submitting}
              >
                {props.submitting ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                    Entrando…
                  </>
                ) : (
                  'Entrar'
                )}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
