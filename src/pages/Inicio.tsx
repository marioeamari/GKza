import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, BellRing } from 'lucide-react'

import { BaixaOcorrenciaDialog } from '@/components/despesas/BaixaOcorrenciaDialog'
import { LoadingState } from '@/components/LoadingState'
import { useAdiarAviso } from '@/components/meudia/MeuDiaAviso'
import { AgendaDoDia, ContasDoDia, temContasPendentes } from '@/components/meudia/MeuDiaListas'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { useMeuDia } from '@/hooks/use-meu-dia'
import { getLocalDateStr } from '@/lib/format'
import { adiar, deveAvisar, lerAdiamento, salvarAdiamento, salvarEventosVistos } from '@/lib/meuDia'
import { googleCalendarService } from '@/services/googleCalendar'
import type { DespesaOcorrencia } from '@/types/domain'

const quadro = 'min-w-0 rounded-2xl border bg-card p-5 shadow-soft'

export default function Inicio() {
  const { dados, erro, recarregar, verFinanceiro } = useMeuDia()
  const adiarAviso = useAdiarAviso()
  const [baixando, setBaixando] = useState<DespesaOcorrencia | null>(null)
  const [googleCaiu, setGoogleCaiu] = useState(false)
  const [permissao, setPermissao] = useState(() =>
    'Notification' in window ? Notification.permission : 'denied',
  )
  const temContas = temContasPendentes(dados)

  useEffect(() => {
    let vivo = true
    googleCalendarService
      .getStatus()
      .then((s) => vivo && setGoogleCaiu(!s.is_connected || s.needs_reconnect === true))
      .catch(() => {})
    return () => {
      vivo = false
    }
  }, [])

  // Quem viu esta tela já foi avisado: em outra tela, o próximo aviso é daqui a 1 hora.
  const temContasRef = useRef(false)
  temContasRef.current = temContas
  useEffect(() => {
    if (dados) salvarEventosVistos(getLocalDateStr())
  }, [dados])
  useEffect(
    () => () => {
      const hoje = getLocalDateStr()
      const agora = Date.now()
      const pendente = deveAvisar({
        agora,
        hoje,
        adiamento: lerAdiamento(),
        temContas: temContasRef.current,
        temEventos: false,
        eventosVistos: true,
      })
      if (pendente) salvarAdiamento(adiar(agora, hoje, 1))
    },
    [],
  )

  const titulo = new Date().toLocaleDateString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })

  if (!dados && !erro) return <LoadingState />

  return (
    <div className="p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Meu dia"
        description={titulo.charAt(0).toUpperCase() + titulo.slice(1)}
        action={
          temContas ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-muted-foreground">Avisar de novo em</span>
              <Button size="sm" variant="outline" onClick={() => adiarAviso(1)}>
                1 hora
              </Button>
              <Button size="sm" variant="outline" onClick={() => adiarAviso(3)}>
                3 horas
              </Button>
            </div>
          ) : undefined
        }
      />

      {erro && (
        <p role="alert" className="mb-4 flex flex-wrap items-center gap-3 text-sm text-destructive">
          Não consegui atualizar os dados.
          <Button size="sm" variant="outline" onClick={recarregar}>
            Tentar de novo
          </Button>
        </p>
      )}

      {dados && (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[3fr_2fr]">
          {verFinanceiro && (
            <section className={quadro} aria-label="Contas para pagar">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-lg font-bold">Contas para pagar</h2>
                <Button asChild variant="link" className="h-auto p-0">
                  <Link to="/despesas">Ver Despesas</Link>
                </Button>
              </div>
              <ContasDoDia dados={dados} onBaixar={setBaixando} />
            </section>
          )}
          <section className={quadro} aria-label="Agenda">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-bold">Agenda</h2>
              <Button asChild variant="link" className="h-auto p-0">
                <Link to="/agenda">Ver agenda</Link>
              </Button>
            </div>
            {googleCaiu && (
              <p className="mb-3 flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  O Google Agenda está desconectado: compromissos novos não aparecem aqui.{' '}
                  <Link to="/configuracoes" className="font-bold underline">
                    Conectar
                  </Link>
                </span>
              </p>
            )}
            <h3 className="text-sm font-bold">Hoje</h3>
            <AgendaDoDia eventos={dados.eventosHoje} vazio="Nenhum compromisso hoje." />
            <h3 className="mt-4 text-sm font-bold">Amanhã</h3>
            <AgendaDoDia eventos={dados.eventosAmanha} vazio="Nada marcado." />
          </section>
        </div>
      )}

      {permissao === 'default' && (
        <Button
          variant="ghost"
          size="sm"
          className="mt-4 text-muted-foreground"
          onClick={() => Notification.requestPermission().then(setPermissao)}
        >
          <BellRing className="mr-2 h-4 w-4" /> Avisar também quando eu estiver em outra janela
        </Button>
      )}

      <BaixaOcorrenciaDialog
        open={!!baixando}
        onOpenChange={(v) => !v && setBaixando(null)}
        ocorrencia={baixando}
        contas={dados?.contas ?? []}
        onSuccess={recarregar}
      />
    </div>
  )
}
