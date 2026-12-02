/**
 * PontoTelaPrincipal — painel do colaborador autenticado (X-Ponto-Token).
 *
 * REGRA NOVA (aparelho autorizado): todas as rotas exigem X-Estacao-Chave
 * (localStorage) + X-Ponto-Token (sessão em memória). Estado local: batidas do
 * dia (pontos-dia), checklists de hoje e suas execuções, folhas pendentes de
 * conferência e dívidas. Toda leitura/gravação vai pelas funções do serviço
 * pontoApi (POST /backend/v1/ponto/*) — nenhum acesso direto a coleções
 * funcionarios_* via SDK PocketBase nesta tela.
 *
 * Após registrar entrada/saída/pausa/retomar, mostra confirmação grande (nome,
 * ação, hora) e, após 15 s sem toque, volta sozinho à seleção de nomes
 * (chamando /logout). Em qualquer tela logada, 60 s sem toque também voltam.
 * Botão "Sair" grande e sempre visível.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  CalendarCheck,
  Coffee,
  ListChecks,
  Loader2,
  LogIn,
  LogOut,
  PlayCircle,
  Receipt,
  RefreshCw,
  Wallet,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useToast } from '@/hooks/use-toast'
import { BadgeEstadoBatida, BadgeTipoPonto } from '@/pages/ponto/BadgesEStatus'
import { ConfirmacaoGrandeOverlay, useInatividadeSessao } from '@/pages/ponto/useInatividadeSessao'
import {
  conferirFolha,
  iniciarPausa,
  listarChecklistsDoDia,
  listarConfirmacoes,
  listarDividas,
  listarExecucoesDoDia,
  listarFolhas,
  marcarItemChecklist,
  pontosDoDia,
  PontoApiError,
  registrarEntrada,
  registrarSaida,
  retomarPausa,
  salvarConfirmacao,
} from '@/services/pontoApi'
import type {
  ChecklistItemExecucao,
  PontoChecklistApi,
  PontoConfirmacaoApi,
  PontoDiaItem,
  PontoDividaApi,
  PontoFolhaApi,
} from '@/services/pontoApi'
import { cn } from '@/lib/utils'
import { formatCurrency } from '@/lib/format'

export interface PontoTelaPrincipalProps {
  nomeColaborador: string
  aoSair: () => void
  /** Chama /logout e volta à seleção de nomes quando a estação é revogada em uso. */
  aoAparelhoNaoAutorizado: () => void
}

interface ErroCarregamento {
  pontos: string | null
  checklists: string | null
  confirmacoes: string | null
  folhas: string | null
  dividas: string | null
}

const ERROS_INICIAIS: ErroCarregamento = {
  pontos: null,
  checklists: null,
  confirmacoes: null,
  folhas: null,
  dividas: null,
}

function mensagemErro(err: unknown, fallback: string): string {
  if (err instanceof PontoApiError) {
    if (err.codigo === 'aparelho_nao_autorizado') {
      return 'Este aparelho não está autorizado para registrar ponto. Peça ao administrador.'
    }
    return err.message
  }
  return fallback
}

interface DescontoFolha {
  descricao?: string
  valor?: number
}

function descontosDe(folha: PontoFolhaApi): DescontoFolha[] {
  const raw = Array.isArray(folha.descontos) ? folha.descontos : []
  return raw.filter(
    (d): d is DescontoFolha => !!d && typeof d === 'object' && 'valor' in (d as object),
  )
}

type AcaoPonto = 'entrada' | 'saida' | 'pausa' | 'retomar'

export function PontoTelaPrincipal({
  nomeColaborador,
  aoSair,
  aoAparelhoNaoAutorizado,
}: PontoTelaPrincipalProps) {
  const { toast } = useToast()

  const [carregando, setCarregando] = useState(true)
  const [erros, setErros] = useState<ErroCarregamento>(ERROS_INICIAIS)
  const [enviando, setEnviando] = useState(false)

  const [pontos, setPontos] = useState<PontoDiaItem[]>([])
  const [checklists, setChecklists] = useState<PontoChecklistApi[]>([])
  const [execucoes, setExecucoes] = useState<Record<string, ChecklistItemExecucao[]>>({})
  const [confirmacoes, setConfirmacoes] = useState<PontoConfirmacaoApi[]>([])
  const [folhas, setFolhas] = useState<PontoFolhaApi[]>([])
  const [dividas, setDividas] = useState<PontoDividaApi[]>([])

  const [dialogConfirmacao, setDialogConfirmacao] = useState<PontoConfirmacaoApi | null>(null)
  const [motivoDivergencia, setMotivoDivergencia] = useState('')
  const [dialogFolha, setDialogFolha] = useState<PontoFolhaApi | null>(null)
  const [motivoFolha, setMotivoFolha] = useState('')
  const inputMotivoRef = useRef<HTMLInputElement>(null)

  const emTrabalho = useMemo(() => pontos.some((p) => p.entrada && !p.saida), [pontos])
  const emPausa = useMemo(() => {
    const aberto = pontos.find((p) => p.entrada && !p.saida)
    if (!aberto) return false
    const pausas = aberto.pausas ?? []
    return pausas.length > 0 && !pausas[pausas.length - 1].fim
  }, [pontos])

  const totalHoras = useMemo(() => pontos.reduce((acc, p) => acc + (p.horas ?? 0), 0), [pontos])

  // ---------------------------------------------------------------------------
  // Inatividade: 15 s pós-confirmação / 60 s em qualquer tela logada.
  // ---------------------------------------------------------------------------
  const voltarPorInatividade = useCallback(() => {
    aoAparelhoNaoAutorizado()
    aoSair()
  }, [aoAparelhoNaoAutorizado, aoSair])
  const { confirmacao, registrarAcaoPonto } = useInatividadeSessao(voltarPorInatividade)

  const carregarTudo = useCallback(async () => {
    setCarregando(true)
    setErros(ERROS_INICIAIS)
    const resultados: ErroCarregamento = { ...ERROS_INICIAIS }
    let aparelhoRevogado = false
    const pegar = async <T,>(
      promessa: Promise<T>,
      chave: keyof ErroCarregamento,
    ): Promise<T | null> => {
      try {
        return await promessa
      } catch (err) {
        if (err instanceof PontoApiError && err.codigo === 'aparelho_nao_autorizado') {
          aparelhoRevogado = true
          return null
        }
        resultados[chave] = mensagemErro(err, 'Falha ao carregar dados.')
        return null
      }
    }
    const [rPontos, rChecklists, rConfirmacoes, rFolhas, rDividas] = await Promise.all([
      pegar(pontosDoDia(), 'pontos'),
      pegar(listarChecklistsDoDia(), 'checklists'),
      pegar(listarConfirmacoes(), 'confirmacoes'),
      pegar(listarFolhas(), 'folhas'),
      pegar(listarDividas(), 'dividas'),
    ])
    if (rPontos) setPontos(rPontos.pontos ?? [])
    if (rChecklists) setChecklists(rChecklists)
    if (rConfirmacoes) setConfirmacoes(rConfirmacoes)
    if (rFolhas) setFolhas(rFolhas)
    if (rDividas) setDividas(rDividas)
    // execuções de checklist do dia, casadas pelo id do checklist
    if (rChecklists && rChecklists.length > 0) {
      try {
        const execs = await listarExecucoesDoDia()
        const porChecklist: Record<string, ChecklistItemExecucao[]> = {}
        for (const x of execs) {
          if (!x.checklist) continue
          porChecklist[x.checklist] = x.itens ?? []
        }
        setExecucoes(porChecklist)
      } catch {
        // sem execuções gravadas — tudo começa desmarcado
        setExecucoes({})
      }
    } else {
      setExecucoes({})
    }
    setErros(resultados)
    setCarregando(false)
    if (aparelhoRevogado) aoAparelhoNaoAutorizado()
  }, [aoAparelhoNaoAutorizado])

  useEffect(() => {
    void carregarTudo()
  }, [carregarTudo])

  const acaoPonto = useCallback(
    async (acao: AcaoPonto) => {
      setEnviando(true)
      try {
        if (acao === 'entrada') await registrarEntrada()
        else if (acao === 'saida') await registrarSaida()
        else if (acao === 'pausa') await iniciarPausa()
        else await retomarPausa()
        await carregarTudo()
        registrarAcaoPonto(acao, nomeColaborador)
      } catch (err) {
        if (err instanceof PontoApiError && err.codigo === 'aparelho_nao_autorizado') {
          aoAparelhoNaoAutorizado()
          aoSair()
          return
        }
        toast({
          title: 'Não foi possível registrar a batida',
          description: mensagemErro(err, 'Tente novamente em instantes.'),
          variant: 'destructive',
        })
      } finally {
        setEnviando(false)
      }
    },
    [carregarTudo, toast, registrarAcaoPonto, nomeColaborador, aoAparelhoNaoAutorizado, aoSair],
  )

  const marcarChecklist = useCallback(
    async (checklistId: string, index: number, marcado: boolean) => {
      // atualização otimista
      setExecucoes((prev) => {
        const atual = prev[checklistId] ?? []
        const copia = [...atual]
        while (copia.length <= index) copia.push({ index: copia.length, marcado: false })
        copia[index] = { ...copia[index], index, marcado }
        return { ...prev, [checklistId]: copia }
      })
      try {
        await marcarItemChecklist(checklistId, index, marcado)
      } catch (err) {
        // reverte
        setExecucoes((prev) => {
          const atual = prev[checklistId] ?? []
          const copia = [...atual]
          while (copia.length <= index) copia.push({ index: copia.length, marcado: false })
          copia[index] = { ...copia[index], index, marcado: !marcado }
          return { ...prev, [checklistId]: copia }
        })
        toast({
          title: 'Não foi possível salvar o item',
          description: mensagemErro(err, 'Tente novamente.'),
          variant: 'destructive',
        })
      }
    },
    [toast],
  )

  const salvarConfirmacaoDia = useCallback(
    async (divergencia: boolean) => {
      if (!dialogConfirmacao) return
      if (divergencia && !motivoDivergencia.trim()) {
        toast({
          title: 'Informe o motivo da divergência',
          variant: 'destructive',
        })
        return
      }
      setEnviando(true)
      try {
        await salvarConfirmacao(
          dialogConfirmacao.data,
          divergencia,
          divergencia ? motivoDivergencia.trim() : undefined,
        )
        setDialogConfirmacao(null)
        setMotivoDivergencia('')
        await carregarTudo()
        toast({ title: divergencia ? 'Divergência registrada' : 'Dia confirmado' })
      } catch (err) {
        toast({
          title: 'Não foi possível salvar a confirmação',
          description: mensagemErro(err, 'Tente novamente.'),
          variant: 'destructive',
        })
      } finally {
        setEnviando(false)
      }
    },
    [dialogConfirmacao, motivoDivergencia, carregarTudo, toast],
  )

  const salvarConferenciaFolha = useCallback(
    async (divergente: boolean) => {
      if (!dialogFolha) return
      if (divergente && !motivoFolha.trim()) {
        toast({ title: 'Informe o motivo da divergência', variant: 'destructive' })
        return
      }
      setEnviando(true)
      try {
        await conferirFolha(
          dialogFolha.id,
          divergente ? 'divergente' : 'confirmado',
          divergente ? motivoFolha.trim() : undefined,
        )
        setDialogFolha(null)
        setMotivoFolha('')
        await carregarTudo()
        toast({ title: divergente ? 'Divergência de folha registrada' : 'Folha conferida' })
      } catch (err) {
        toast({
          title: 'Não foi possível registrar a conferência',
          description: mensagemErro(err, 'Tente novamente.'),
          variant: 'destructive',
        })
      } finally {
        setEnviando(false)
      }
    },
    [dialogFolha, motivoFolha, carregarTudo, toast],
  )

  useEffect(() => {
    if (dialogConfirmacao || dialogFolha) inputMotivoRef.current?.focus()
  }, [dialogConfirmacao, dialogFolha])

  const folhasPendentes = useMemo(
    () => folhas.filter((f) => !f.quitada && f.status_conferencia_colaborador !== 'confirmado'),
    [folhas],
  )
  const folhaPendenteColaborador = folhasPendentes.length > 0 ? folhasPendentes[0] : null
  const confirmacoesPendentes = confirmacoes.filter((c) => !c.confirmado && !c.divergencia_apontada)

  const renderErroSecao = (msg: string | null) =>
    msg ? <p className="text-xs text-destructive">⚠ {msg}</p> : null

  if (confirmacao) {
    return (
      <ConfirmacaoGrandeOverlay
        confirmacao={confirmacao}
        onConcluir={() => {
          aoAparelhoNaoAutorizado()
          aoSair()
        }}
      />
    )
  }
  // unreachable guard for TS narrowing after early return
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col gap-4 p-4 pb-10">
      {/* Cabeçalho */}
      <header className="flex items-center justify-between gap-2 rounded-lg border bg-card p-4">
        <div className="min-w-0">
          <p className="truncate text-base font-semibold">{nomeColaborador}</p>
        </div>
        <div className="flex items-center gap-2">
          <BadgeEstadoBatida emTrabalho={emTrabalho} emPausa={emPausa} />
          <Button variant="outline" size="lg" className="min-h-12 px-6 text-base" onClick={aoSair}>
            Sair
          </Button>
        </div>
      </header>

      {/* Botões de batida */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Registro de hoje</CardTitle>
          <CardDescription>
            Total de {totalHoras.toFixed(2).replace('.', ',')} h trabalhadas hoje.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Button
            onClick={() => void acaoPonto('entrada')}
            disabled={enviando || emTrabalho}
            className="h-16 flex-col gap-1 text-lg"
          >
            {enviando ? (
              <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
            ) : (
              <LogIn className="h-6 w-6" aria-hidden="true" />
            )}
            Entrada
          </Button>
          <Button
            onClick={() => void acaoPonto('saida')}
            disabled={enviando || !emTrabalho}
            variant="destructive"
            className="h-16 flex-col gap-1 text-lg"
          >
            <LogOut className="h-6 w-6" aria-hidden="true" />
            Saída
          </Button>
          <Button
            onClick={() => void acaoPonto('pausa')}
            disabled={enviando || !emTrabalho || emPausa}
            variant="outline"
            className="h-16 flex-col gap-1 text-lg"
          >
            <Coffee className="h-6 w-6" aria-hidden="true" />
            Pausa
          </Button>
          <Button
            onClick={() => void acaoPonto('retomar')}
            disabled={enviando || !emPausa}
            className="h-16 flex-col gap-1 text-lg"
          >
            <PlayCircle className="h-6 w-6" aria-hidden="true" />
            Retomar
          </Button>
        </CardContent>
        {renderErroSecao(erros.pontos)}
        {carregando ? (
          <CardContent className="border-t pt-4">
            <p className="text-sm text-muted-foreground">Carregando…</p>
          </CardContent>
        ) : (
          pontos.length > 0 && (
            <CardContent className="flex flex-col gap-2 border-t pt-4">
              {pontos.map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-2 text-sm">
                  <div className="flex items-center gap-2">
                    <BadgeTipoPonto tipo="entrada" />
                    <span className="font-mono">{p.entrada || '—'}</span>
                    <BadgeTipoPonto tipo="saida" />
                    <span className="font-mono">{p.saida || '—'}</span>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {p.horas ? `${p.horas.toFixed(2).replace('.', ',')} h` : 'em curso'}
                  </span>
                </div>
              ))}
            </CardContent>
          )
        )}
      </Card>

      {/* Confirmações pendentes */}
      <section className="flex flex-col gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <CalendarCheck className="h-4 w-4" aria-hidden="true" />
          Confirmações de dia
        </h2>
        {renderErroSecao(erros.confirmacoes)}
        {confirmacoesPendentes.length === 0 ? (
          <p className="text-xs text-muted-foreground">Nenhum dia pendente de confirmação.</p>
        ) : (
          confirmacoesPendentes.map((c) => (
            <Card key={c.id}>
              <CardContent className="flex items-center justify-between gap-2 p-4">
                <span className="text-sm">{formatarData(c.data)}</span>
                <Button size="sm" onClick={() => setDialogConfirmacao(c)} disabled={enviando}>
                  Confirmar
                </Button>
              </CardContent>
            </Card>
          ))
        )}
      </section>

      {/* Checklists do dia */}
      <section className="flex flex-col gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <ListChecks className="h-4 w-4" aria-hidden="true" />
          Checklists de hoje
        </h2>
        {renderErroSecao(erros.checklists)}
        {checklists.length === 0 ? (
          <p className="text-xs text-muted-foreground">Nenhum checklist para hoje.</p>
        ) : (
          checklists.map((c) => {
            const estado = execucoes[c.id] ?? []
            return (
              <Card key={c.id}>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">{c.nome}</CardTitle>
                  <CardDescription>{rotuloPeriodo(c.periodo)}</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-1">
                  {(c.itens ?? []).map((item, idx) => {
                    const marcado = !!estado[idx]?.marcado
                    const itemTexto = item?.texto ?? ''
                    return (
                      <label
                        key={`${c.id}-${idx}`}
                        className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-sm hover:bg-muted/50"
                      >
                        <input
                          type="checkbox"
                          checked={marcado}
                          onChange={(e) => void marcarChecklist(c.id, idx, e.target.checked)}
                          className="h-4 w-4"
                        />
                        <span className={cn(marcado && 'text-muted-foreground line-through')}>
                          {itemTexto || `Item ${idx + 1}`}
                        </span>
                      </label>
                    )
                  })}
                </CardContent>
              </Card>
            )
          })
        )}
      </section>

      {/* Folha e dívidas */}
      <section className="flex flex-col gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Receipt className="h-4 w-4" aria-hidden="true" />
          Folha e dívidas
        </h2>
        {renderErroSecao(erros.folhas)}
        {renderErroSecao(erros.dividas)}
        {folhaPendenteColaborador ? (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">
                Folha {formatarData(folhaPendenteColaborador.periodo_inicio)} –{' '}
                {formatarData(folhaPendenteColaborador.periodo_fim)}
              </CardTitle>
              <CardDescription>
                A receber: {formatCurrency(folhaPendenteColaborador.a_receber)} · status:{' '}
                {rotuloConferencia(folhaPendenteColaborador.status_conferencia_colaborador)}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button
                size="sm"
                onClick={() => setDialogFolha(folhaPendenteColaborador)}
                disabled={enviando}
              >
                Conferir folha
              </Button>
            </CardContent>
          </Card>
        ) : (
          <p className="text-xs text-muted-foreground">Nenhuma folha pendente de conferência.</p>
        )}
        {dividas.length > 0 && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Wallet className="h-4 w-4" aria-hidden="true" />
                Dívidas ativas
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              {dividas.map((d) => (
                <div key={d.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="truncate">{d.descricao}</span>
                  <span className="shrowded font-mono text-xs">
                    {formatCurrency(d.saldo_atual)} de {formatCurrency(d.valor_total)}
                  </span>
                </div>
              ))}
            </CardContent>
          </Card>
        )}
      </section>

      {/* Dialog: confirmação de dia */}
      <Dialog
        open={!!dialogConfirmacao}
        onOpenChange={(aberto) => !aberto && setDialogConfirmacao(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Confirmar dia {dialogConfirmacao ? formatarData(dialogConfirmacao.data) : ''}
            </DialogTitle>
            <DialogDescription>
              Confirme se as batidas deste dia refletem o que você trabalhou. Se houver algo errado,
              aponte uma divergência com o motivo.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor="motivo-divergencia">Motivo (obrigatório em divergência)</Label>
            <Input
              id="motivo-divergencia"
              ref={inputMotivoRef}
              value={motivoDivergencia}
              onChange={(e) => setMotivoDivergencia(e.target.value)}
              autoComplete="off"
            />
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDialogConfirmacao(null)}>
              Cancelar
            </Button>
            <Button
              variant="destructive"
              onClick={() => void salvarConfirmacaoDia(true)}
              disabled={enviando}
            >
              Apontar divergência
            </Button>
            <Button onClick={() => void salvarConfirmacaoDia(false)} disabled={enviando}>
              Confirmar dia
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog: conferência de folha */}
      <Dialog open={!!dialogFolha} onOpenChange={(aberto) => !aberto && setDialogFolha(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Conferir folha{' '}
              {dialogFolha
                ? `${formatarData(dialogFolha.periodo_inicio)} – ${formatarData(dialogFolha.periodo_fim)}`
                : ''}
            </DialogTitle>
            <DialogDescription>
              Confira os valores e registre se estão corretos. Em caso de divergência, descreva o
              motivo — o responsável será avisado.
            </DialogDescription>
          </DialogHeader>
          {dialogFolha && (
            <div className="flex flex-col gap-1 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Ganho total</span>
                <span className="font-mono">{formatCurrency(dialogFolha.ganho_total)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Dívida semanal</span>
                <span className="font-mono">{formatCurrency(dialogFolha.divida_semanal)}</span>
              </div>
              <div className="flex justify-between font-semibold">
                <span>A receber</span>
                <span className="font-mono">{formatCurrency(dialogFolha.a_receber)}</span>
              </div>
              {descontosDe(dialogFolha).length > 0 && (
                <div className="mt-2 flex flex-col gap-1">
                  <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Descontos
                  </span>
                  {descontosDe(dialogFolha).map((d, i) => (
                    <div key={i} className="flex justify-between">
                      <span>{d.descricao ?? 'Desconto'}</span>
                      <span className="font-mono">{formatCurrency(d.valor ?? 0)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="flex flex-col gap-2">
            <Label htmlFor="motivo-folha">Motivo (obrigatório em divergência)</Label>
            <Input
              id="motivo-folha"
              ref={inputMotivoRef}
              value={motivoFolha}
              onChange={(e) => setMotivoFolha(e.target.value)}
              autoComplete="off"
            />
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDialogFolha(null)}>
              Cancelar
            </Button>
            <Button
              variant="destructive"
              onClick={() => void salvarConferenciaFolha(true)}
              disabled={enviando}
            >
              Apontar divergência
            </Button>
            <Button onClick={() => void salvarConferenciaFolha(false)} disabled={enviando}>
              Está correto
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Rodapé: recarregar */}
      <div className="flex justify-center pt-2">
        <Button variant="ghost" size="sm" onClick={() => void carregarTudo()} className="gap-2">
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Atualizar
        </Button>
      </div>
    </div>
  )
}

function rotuloPeriodo(periodo: string): string {
  switch (periodo) {
    case 'manha':
      return 'Manhã'
    case 'tarde':
      return 'Tarde'
    case 'diario':
      return 'Diário'
    case 'semanal':
      return 'Semanal'
    case 'mensal':
      return 'Mensal'
    default:
      return periodo
  }
}

function rotuloConferencia(status: string | undefined): string {
  switch (status) {
    case 'confirmado':
      return 'Conferido'
    case 'divergente':
      return 'Divergente'
    default:
      return 'Aguardando conferência'
  }
}

function formatarData(iso: string | undefined): string {
  if (!iso) return '—'
  const parte = iso.slice(0, 10)
  const [ano, mes, dia] = parte.split('-')
  if (!ano || !mes || !dia) return iso
  return `${dia}/${mes}/${ano}`
}
