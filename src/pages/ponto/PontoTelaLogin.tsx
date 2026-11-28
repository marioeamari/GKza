/**
 * PontoTelaLogin — seleção de colaborador + entrada de PIN.
 *
 * Mostrada quando a estação é válida (token diário conferido pelo servidor via
 * POST /backend/v1/ponto/estacao) e o colaborador ainda não abriu a sessão. O
 * PIN é enviado ao servidor (POST /backend/v1/ponto/login) — nunca é comparado
 * nem persistido no navegador.
 */
import { useEffect, useRef } from 'react'
import { AlertTriangle, Loader2, LockKeyhole, RefreshCw, UserRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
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

export function PontoTelaLogin(props: PontoTelaLoginProps) {
  const inputPinRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (props.funcionarioSelecionado) inputPinRef.current?.focus()
  }, [props.funcionarioSelecionado])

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
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-6 p-6">
      <header className="flex flex-col items-center gap-1 text-center">
        <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          Estação de ponto
        </p>
        <h1 className="text-2xl font-bold">Registro de ponto</h1>
        <p className="text-sm text-muted-foreground">Selecione seu nome e digite seu PIN</p>
      </header>

      <section aria-label="Colaboradores da estação" className="flex flex-col gap-2">
        {props.funcionarios.length === 0 ? (
          <Card>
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
                className={`flex items-center gap-3 rounded-lg border px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  selecionado
                    ? 'border-primary bg-primary/5 ring-1 ring-primary'
                    : 'border-border bg-card hover:bg-muted/60'
                }`}
              >
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                    selecionado ? 'bg-primary text-primary-foreground' : 'bg-muted'
                  }`}
                >
                  <UserRound className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="text-base font-medium">{f.nome}</span>
              </button>
            )
          })
        )}
      </section>

      {props.funcionarioSelecionado && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <LockKeyhole className="h-4 w-4" aria-hidden="true" />
              PIN do colaborador
            </CardTitle>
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
              <div className="flex flex-col gap-2">
                <Label htmlFor="pin">PIN</Label>
                <Input
                  id="pin"
                  ref={inputPinRef}
                  type="password"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="••••"
                  value={props.pin}
                  onChange={(e) =>
                    props.aoDigitarPin(e.target.value.replace(/\D/g, '').slice(0, 8))
                  }
                  disabled={props.submitting}
                />
              </div>
              <Button
                type="submit"
                className="mt-4 w-full gap-2"
                disabled={!props.pin || props.submitting}
              >
                {props.submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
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
