import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { FileText, Pencil, Plus, Smartphone, Trash2 } from 'lucide-react'

import { EmptyState, LoadingState } from '@/components/LoadingState'
import { PageHeader } from '@/components/PageHeader'
import { PermissionButton } from '@/components/PermissionButton'
import { ReceitaDialog, type AlvoReceita } from '@/components/receitas/ReceitaDialog'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAppContext } from '@/contexts/AppContext'
import { useAuth } from '@/contexts/AuthContext'
import { useReceitaCadastros } from '@/hooks/use-receita-cadastros'
import { useToast } from '@/hooks/use-toast'
import { apiMessage } from '@/lib/api-error'
import { formatCurrency, formatDate, getLocalDateStr } from '@/lib/format'
import { can } from '@/lib/permissions'
import pb from '@/lib/pocketbase/client'
import { getFileUrl } from '@/lib/pocketbase/files'
import { receitasService } from '@/services/receitas'
import type { Lancamento, TelegramRegistroPendente } from '@/types/domain'

type Remocao =
  | { tipo: 'descartar'; registro: TelegramRegistroPendente }
  | { tipo: 'excluir'; registro: Lancamento }

/** Único lugar para lançar o que entra: confere o que veio do celular e lança no computador. */
export default function Receitas() {
  const { user } = useAuth()
  const { toast } = useToast()
  const { activeContext } = useAppContext()
  const [params, setParams] = useSearchParams()
  const cadastros = useReceitaCadastros()
  const [mes, setMes] = useState(() => getLocalDateStr().slice(0, 7))
  const [aConferir, setAConferir] = useState<TelegramRegistroPendente[]>([])
  const [lancadas, setLancadas] = useState<Lancamento[]>([])
  const [estado, setEstado] = useState<'carregando' | 'pronto' | 'erro'>('carregando')
  const [alvo, setAlvo] = useState<AlvoReceita | null>(null)
  const [remover, setRemover] = useState<Remocao | null>(null)

  const podeLancar = can(user?.role, 'writeFinance')
  const podeExcluir = can(user?.role, 'deleteFinance')

  const carregar = useCallback(async () => {
    try {
      const [p, l] = await Promise.all([
        receitasService.listAConferir(),
        receitasService.listDoMes(mes),
      ])
      setAConferir(p)
      setLancadas(l)
      setEstado('pronto')
    } catch {
      setEstado('erro')
    }
  }, [mes])

  useEffect(() => {
    carregar()
    // Receita lançada no celular aparece aqui sem recarregar a página
    let desligar: (() => Promise<void>) | undefined
    let ativo = true
    pb.collection('telegram_registros_pendentes')
      .subscribe('*', () => ativo && carregar())
      .then((parar) => {
        if (ativo) desligar = parar
        else parar().catch(() => {})
      })
      .catch(() => {})
    return () => {
      ativo = false
      desligar?.().catch(() => {})
    }
  }, [carregar])

  // Atalho /receitas?nova=1&conta=ID (outras telas mandam para cá)
  useEffect(() => {
    if (params.get('nova') && podeLancar && cadastros.estado === 'pronto') {
      setAlvo({ modo: 'nova', conta: params.get('conta') || '' })
      setParams({}, { replace: true })
    }
  }, [params, setParams, podeLancar, cadastros.estado])

  const visivel = (r: { conta?: string }) =>
    activeContext.isAll ||
    !r.conta ||
    activeContext.contaIds.includes(r.conta) ||
    !activeContext.linkedContaIds.includes(r.conta)
  const conferir = aConferir.filter(visivel)
  const doMes = lancadas.filter(visivel)
  const total = doMes.reduce((t, l) => t + (l.status === 'pago' ? l.valor : 0), 0)

  const confirmarRemocao = async () => {
    if (!remover) return
    try {
      if (remover.tipo === 'descartar') await receitasService.descartar(remover.registro.id)
      else await receitasService.excluir(remover.registro.id)
      toast({ title: remover.tipo === 'descartar' ? 'Receita descartada' : 'Receita excluída' })
    } catch (err) {
      toast({ variant: 'destructive', title: 'Não foi possível', description: apiMessage(err) })
    } finally {
      setRemover(null)
      carregar()
    }
  }

  return (
    <>
      <PageHeader
        title="Receitas"
        description="Tudo que entra: saques dos canais, clientes e outras entradas."
        action={
          <PermissionButton
            allowed={podeLancar}
            disabled={cadastros.estado !== 'pronto'}
            onClick={() => setAlvo({ modo: 'nova' })}
          >
            <Plus className="mr-2 h-4 w-4" /> Nova receita
          </PermissionButton>
        }
      />

      {(estado === 'erro' || cadastros.estado === 'erro') && (
        <div className="mb-5 rounded-2xl border border-destructive/40 bg-destructive/5 p-4 text-sm">
          Não foi possível carregar tudo.{' '}
          <button
            type="button"
            className="font-bold text-primary underline"
            onClick={() => {
              carregar()
              cadastros.carregar()
            }}
          >
            Tentar de novo
          </button>
        </div>
      )}

      {conferir.length > 0 && (
        <section className="mb-6 rounded-2xl border border-amber-300 bg-amber-50 p-4">
          <h2 className="flex items-center gap-2 font-bold text-amber-900">
            <Smartphone className="h-4 w-4" /> A conferir ({conferir.length})
          </h2>
          <p className="text-xs text-amber-900">
            Vieram do celular. Só entram no saldo depois de confirmadas.
          </p>
          <ul className="mt-3 space-y-2">
            {conferir.map((r) => (
              <li
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white p-3"
              >
                <Resumo
                  registro={r}
                  extra={r.comprovante_texto}
                  arquivo={r.comprovante_foto ? getFileUrl(r, r.comprovante_foto) : ''}
                />
                <span className="flex items-center gap-2">
                  <span className="font-extrabold tabular-nums text-success">
                    + {formatCurrency(r.valor)}
                  </span>
                  {podeLancar && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setRemover({ tipo: 'descartar', registro: r })}
                      >
                        Descartar
                      </Button>
                      <Button
                        size="sm"
                        disabled={cadastros.estado !== 'pronto'}
                        onClick={() => setAlvo({ modo: 'conferir', registro: r })}
                      >
                        Conferir
                      </Button>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <label className="text-xs font-semibold text-muted-foreground">
            Mês
            <Input
              type="month"
              className="mt-1 w-44 bg-white"
              value={mes}
              onChange={(e) => e.target.value && setMes(e.target.value)}
            />
          </label>
          <p className="text-right">
            <span className="block text-xs text-muted-foreground">Recebido no mês</span>
            <span className="text-xl font-extrabold tabular-nums text-success">
              {formatCurrency(total)}
            </span>
          </p>
        </div>
        {estado === 'carregando' ? (
          <LoadingState />
        ) : doMes.length === 0 ? (
          <EmptyState
            title="Nenhuma receita neste mês"
            description="Lance aqui pelo computador ou no celular, em Entrada Rápida."
          />
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-white shadow-soft">
            {doMes.map((l) => (
              <li
                key={l.id}
                className="flex flex-wrap items-center justify-between gap-3 p-3 sm:p-4"
              >
                <Resumo
                  registro={l}
                  extra={l.status === 'pago' ? '' : 'Pendente: fora do saldo. Corrija para somar.'}
                  arquivo={l.comprovante ? getFileUrl(l, l.comprovante) : ''}
                />
                <span className="flex items-center gap-1">
                  <span className="mr-1 font-extrabold tabular-nums text-success">
                    + {formatCurrency(l.valor)}
                  </span>
                  {podeLancar && (
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Corrigir ${l.descricao}`}
                      disabled={cadastros.estado !== 'pronto'}
                      onClick={() => setAlvo({ modo: 'editar', registro: l })}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                  )}
                  {podeExcluir && (
                    <Button
                      size="icon"
                      variant="ghost"
                      className="text-destructive"
                      aria-label={`Excluir ${l.descricao}`}
                      onClick={() => setRemover({ tipo: 'excluir', registro: l })}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ReceitaDialog
        alvo={alvo}
        onFechar={() => setAlvo(null)}
        onSalvo={carregar}
        contas={cadastros.contas}
        categorias={cadastros.categorias}
        canais={cadastros.canais}
      />

      <AlertDialog open={!!remover} onOpenChange={(aberto) => !aberto && setRemover(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {remover?.tipo === 'descartar' ? 'Descartar esta receita?' : 'Excluir esta receita?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {remover &&
                `${remover.registro.descricao}, ${formatCurrency(remover.registro.valor)}. ${
                  remover.tipo === 'descartar'
                    ? 'Ela não entra no saldo.'
                    : 'O valor sai do saldo da conta. Não dá para desfazer.'
                }`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction onClick={confirmarRemocao}>
              {remover?.tipo === 'descartar' ? 'Descartar' : 'Excluir'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

function Resumo({
  registro,
  extra,
  arquivo,
}: {
  registro: Lancamento | TelegramRegistroPendente
  extra?: string
  arquivo?: string
}) {
  return (
    <span className="min-w-0 flex-1 basis-52">
      <span className="block truncate text-sm font-bold">{registro.descricao}</span>
      <span className="block text-xs text-muted-foreground">
        {formatDate(registro.data)} · {registro.expand?.conta?.nome || 'Conta a definir'}
        {registro.expand?.categoria?.nome && ` · ${registro.expand.categoria.nome}`}
        {extra && ` · ${extra}`}
        {arquivo && (
          <a
            href={arquivo}
            target="_blank"
            rel="noreferrer"
            className="ml-1.5 inline-flex items-center gap-1 font-semibold text-primary hover:underline"
          >
            <FileText className="h-3 w-3" /> Comprovante
          </a>
        )}
      </span>
    </span>
  )
}
