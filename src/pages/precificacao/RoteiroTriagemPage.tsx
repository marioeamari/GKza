import { ArrowLeft, ArrowRight, CheckCircle2, Info } from 'lucide-react'
import { Link } from 'react-router-dom'

import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { CORES_ROTEIRO, ETAPAS_ROTEIRO, PREPARACAO, type PassoRoteiro } from '@/lib/roteiroTriagem'

/** Roteiro de triagem: passo a passo para quem nunca usou o sistema. */
export default function RoteiroTriagemPage() {
  return (
    <div className="container mx-auto max-w-4xl space-y-8 p-4">
      <PageHeader
        title="Roteiro de triagem"
        description="O caminho de um produto, do cadastro ao lucro, passo a passo."
      >
        <Button asChild variant="outline" size="sm">
          <Link to="/precificacao/triagem">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Voltar à Triagem
          </Link>
        </Button>
      </PageHeader>

      <section className="space-y-3 rounded-lg border bg-card p-4" aria-labelledby="rt-como">
        <h2 id="rt-como" className="text-base font-semibold">
          Como funciona
        </h2>
        <p className="text-sm text-muted-foreground">
          Cada produto passa por 7 etapas. A Triagem mostra em qual delas ele parou. Clique em "Ver
          detalhe" no cartão do produto e depois em "Retomar daqui": o sistema abre a tela certa
          para continuar. Cada etapa também tem um botão próprio, para abrir a tela dela quando
          quiser.
        </p>
        <ul className="grid gap-2 text-sm sm:grid-cols-2">
          {CORES_ROTEIRO.map((c) => (
            <li key={c.nome} className="flex items-center gap-2">
              <span className={`h-3 w-3 shrink-0 rounded-full ${c.classe}`} aria-hidden="true" />
              <span>
                <strong>{c.nome}:</strong> {c.significado}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-3" aria-labelledby="rt-antes">
        <h2 id="rt-antes" className="text-lg font-semibold">
          Antes de começar
        </h2>
        <ol className="space-y-3">
          {PREPARACAO.map((p, i) => (
            <Passo key={p.titulo} passo={p} marca={i === 0 ? 'A' : 'B'} />
          ))}
        </ol>
      </section>

      <section className="space-y-3" aria-labelledby="rt-etapas">
        <h2 id="rt-etapas" className="text-lg font-semibold">
          As 7 etapas
        </h2>
        <ol className="space-y-3">
          {ETAPAS_ROTEIRO.map((p, i) => (
            <Passo key={p.titulo} passo={p} marca={String(i + 1)} />
          ))}
        </ol>
      </section>
    </div>
  )
}

function Passo({ passo, marca }: { passo: PassoRoteiro; marca: string }) {
  return (
    <li className="flex gap-3 rounded-lg border bg-card p-4 sm:gap-4">
      <span
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-base font-bold text-primary"
        aria-hidden="true"
      >
        {marca}
      </span>
      <div className="min-w-0 flex-1 space-y-3">
        <div>
          <h3 className="text-base font-semibold">{passo.titulo}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{passo.explicacao}</p>
        </div>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {passo.fazer.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
        <p className="flex items-start gap-2 text-sm">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
          <span>
            <strong>Pronto quando:</strong> {passo.pronto}
          </span>
        </p>
        {passo.atencao && (
          <p className="flex items-start gap-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{passo.atencao}</span>
          </p>
        )}
        <Button asChild variant="outline" size="sm">
          <Link to={passo.rota}>
            Abrir {passo.tela}
            <ArrowRight className="ml-2 h-4 w-4" />
          </Link>
        </Button>
      </div>
    </li>
  )
}
