import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'

import { BaixaOcorrenciaDialog } from '@/components/despesas/BaixaOcorrenciaDialog'
import { AgendaDoDia, ContasDoDia, temContasPendentes } from '@/components/meudia/MeuDiaListas'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useMeuDia } from '@/hooks/use-meu-dia'
import { useToast } from '@/hooks/use-toast'
import { getLocalDateStr } from '@/lib/format'
import {
  adiar,
  deveAvisar,
  lerAdiamento,
  lerEventosVistos,
  salvarAdiamento,
  salvarEventosVistos,
} from '@/lib/meuDia'
import type { DespesaOcorrencia } from '@/types/domain'

const horaDe = (ms: number) =>
  new Date(ms).toLocaleTimeString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    hour: '2-digit',
    minute: '2-digit',
  })

/** Adia o aviso e conta ao usuário a hora em que ele volta. */
export function useAdiarAviso() {
  const { toast } = useToast()
  return (horas: number) => {
    const a = adiar(Date.now(), getLocalDateStr(), horas)
    salvarAdiamento(a)
    toast({ title: `Combinado: aviso de novo às ${horaDe(a.ate)}` })
  }
}

/** Alguém está preenchendo algo: não interromper; tenta de novo na próxima checagem. */
function ocupado() {
  const el = document.activeElement as HTMLElement | null
  return (
    !!document.querySelector('[role="dialog"],[role="alertdialog"]') ||
    !!el?.matches('input, textarea, select, [contenteditable="true"]')
  )
}

function avisarNoComputador(texto: string) {
  try {
    if (!document.hidden || !('Notification' in window) || Notification.permission !== 'granted')
      return
    const n = new Notification('GKza: o que falta hoje', {
      body: texto,
      icon: '/icone-192.png',
      tag: 'gkza-meu-dia',
    })
    n.onclick = () => {
      window.focus()
      n.close()
    }
  } catch {
    /* celular sem suporte: o aviso aparece ao abrir o sistema */
  }
}

/**
 * Aviso "O que falta hoje": aparece ao abrir o sistema e volta no horário escolhido
 * enquanto houver conta pendente. Na tela Início ele não abre: a tela já mostra tudo.
 */
export function MeuDiaAviso() {
  const naInicio = useLocation().pathname === '/'
  const { dados, recarregar, verFinanceiro } = useMeuDia(!naInicio)
  const adiarAviso = useAdiarAviso()
  const [aberto, setAberto] = useState(false)
  const [baixando, setBaixando] = useState<DespesaOcorrencia | null>(null)
  const dadosRef = useRef(dados)
  dadosRef.current = dados

  const temContas = temContasPendentes(dados)

  useEffect(() => {
    if (naInicio) {
      setAberto(false)
      return
    }
    const checar = () => {
      const d = dadosRef.current
      const hoje = getLocalDateStr()
      if (!d || d.hoje !== hoje) return
      const avisar = deveAvisar({
        agora: Date.now(),
        hoje,
        adiamento: lerAdiamento(),
        temContas: temContasPendentes(d),
        temEventos: d.eventosHoje.length > 0,
        eventosVistos: lerEventosVistos(hoje),
      })
      if (!avisar || ocupado()) return
      setAberto(true)
      const contas = d.atrasadas.length + d.deHoje.length + d.faturas.length
      avisarNoComputador(
        [
          contas ? `${contas} ${contas === 1 ? 'conta' : 'contas'} para pagar` : '',
          d.eventosHoje.length
            ? `${d.eventosHoje.length} ${d.eventosHoje.length === 1 ? 'compromisso' : 'compromissos'}`
            : '',
        ]
          .filter(Boolean)
          .join(' e '),
      )
    }
    checar()
    const t = setInterval(checar, 30_000)
    return () => clearInterval(t)
  }, [naInicio, dados])

  // Tudo resolvido com o aviso aberto: fecha sozinho.
  const semNada = !!dados && !temContas && dados.eventosHoje.length === 0
  useEffect(() => {
    if (semNada) setAberto(false)
  }, [semNada])

  if (!dados) return null

  const depois = (horas: number) => {
    adiarAviso(horas)
    setAberto(false)
  }

  return (
    <>
      <Dialog
        open={aberto && !baixando}
        onOpenChange={(v) => {
          // Fechar no X não dispensa: vale como "daqui a 1 hora".
          if (!v && !baixando) depois(1)
        }}
      >
        <DialogContent
          className="flex max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-lg flex-col overflow-hidden rounded-2xl p-0 md:max-w-3xl"
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <DialogHeader className="px-6 pt-6 text-left">
            <DialogTitle className="text-xl">O que falta hoje</DialogTitle>
            <DialogDescription>
              {temContas
                ? 'Este aviso volta hoje enquanto houver conta sem baixa.'
                : 'Seus compromissos de hoje.'}
            </DialogDescription>
          </DialogHeader>
          <div className="grid min-h-0 grid-cols-1 items-start gap-5 overflow-y-auto px-6 pb-2 md:grid-cols-[3fr_2fr]">
            {verFinanceiro && (
              <div className="min-w-0">
                <ContasDoDia dados={dados} onBaixar={setBaixando} maximo={4} />
              </div>
            )}
            <section aria-label="Agenda de hoje" className="order-first min-w-0 md:order-none">
              <h3 className="mb-1 text-sm font-bold">Agenda de hoje</h3>
              <AgendaDoDia eventos={dados.eventosHoje} vazio="Nenhum compromisso hoje." />
            </section>
          </div>
          <div className="grid grid-cols-2 gap-2 border-t bg-background p-4">
            {temContas ? (
              <>
                <Button variant="outline" onClick={() => depois(1)}>
                  Avisar em 1 hora
                </Button>
                <Button variant="outline" onClick={() => depois(3)}>
                  Avisar em 3 horas
                </Button>
                <Button asChild className="col-span-2">
                  <Link to="/">Resolver agora</Link>
                </Button>
              </>
            ) : (
              <>
                <Button variant="outline" onClick={() => depois(1)}>
                  Avisar em 1 hora
                </Button>
                <Button
                  onClick={() => {
                    salvarEventosVistos(getLocalDateStr())
                    setAberto(false)
                  }}
                >
                  Já vi
                </Button>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
      <BaixaOcorrenciaDialog
        open={!!baixando}
        onOpenChange={(v) => !v && setBaixando(null)}
        ocorrencia={baixando}
        contas={dados.contas}
        onSuccess={recarregar}
      />
    </>
  )
}
