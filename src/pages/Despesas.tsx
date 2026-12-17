import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowUpDown,
  Banknote,
  Building2,
  Calendar,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  FileText,
  Filter,
  HeartHandshake,
  HelpCircle,
  Landmark,
  LoaderCircle,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ServerCrash,
  SlidersHorizontal,
  Trash2,
  Undo2,
  UserRound,
  Power,
  PowerOff,
  MoreVertical,
  WalletCards,
  Receipt,
  Wallet,
  Sparkles,
  X,
} from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { ModoPagamentoFatura, PagarFaturaDialog } from '@/components/cartao/PagarFaturaDialog'
import type { FaturaCartaoGroup } from '@/lib/cartao-fatura'
import { contaAceitaCredito, isMetodoCredito } from '@/services/despesas'
import { ClientResponseError } from 'pocketbase'

import { LoadingState } from '@/components/LoadingState'
import { PageHeader } from '@/components/PageHeader'
import { PermissionButton } from '@/components/PermissionButton'
import { MobileSubpagesMenu, MobileSubpageItem } from '@/components/MobileSubpagesMenu'
import { BaixaOcorrenciaDialog } from '@/components/despesas/BaixaOcorrenciaDialog'
import { DespesaCompromissoDialog } from '@/components/despesas/DespesaCompromissoDialog'
import { CronogramaParcelasDialog } from '@/components/despesas/CronogramaParcelasDialog'
import {
  CartoesSituacaoFaixa,
  type ConfirmacaoPagamentoFatura,
} from '@/components/cartao/CartoesSituacaoFaixa'
import {
  ProximasDespesasQuadro,
  filtrarProximasDespesas,
  lerDiasProximas,
  salvarDiasProximas,
} from '@/components/despesas/ProximasDespesasQuadro'
import {
  baixarComprasDeFaturasFechadas,
  cartaoDaOcorrencia,
  resumoFaturasCartoes,
  type ResumoFaturaCartao,
} from '@/services/cartoesFatura'
import { nomeMesCompetencia, somarDias } from '@/lib/cartaoSituacao'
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Checkbox } from '@/components/ui/checkbox'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAppContext } from '@/contexts/AppContext'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/hooks/use-toast'
import { getFileUrl } from '@/lib/pocketbase/files'
import { apiMessage } from '@/lib/api-error'
import { formatCurrency, formatCompactCurrency, formatDate, getLocalDateStr } from '@/lib/format'
import {
  calcularEstadoCicloFatura,
  calcularFaturaCartao,
  formatarSeloFaturaOcorrencia,
  itensFaturaDasOcorrencias,
  type EstadoCicloFatura,
} from '@/lib/cartao-fatura'
import { can } from '@/lib/permissions'
import {
  prepararDuplicacaoCompromisso,
  ordenarDespesasPorData,
  ordenarDespesasCreditoPorCompra,
  formatarBadgeDizimoDespesa,
  extrairNomeMetodoPagamento,
} from '@/lib/despesas-pipeline'
import { cadastrosService } from '@/services/cadastros'
import { useRealtime } from '@/hooks/use-realtime'
import { despesasService } from '@/services/despesas'
import { financeService } from '@/services/finance'
import { CONTA_TIPO_PAGAMENTO_LABELS } from '@/types/domain'
import type {
  Categoria,
  Conta,
  ContaTipoPagamento,
  DespesaCompromisso,
  DespesaOcorrencia,
  Empresa,
  Lancamento,
  MetodoPagamento,
  Pessoa,
  SecaoDespesa,
  TagItem,
  TipoDespesa,
  TipoDizimo,
} from '@/types/domain'

function getInitialCompetencia() {
  return getLocalDateStr().slice(0, 7)
}

function formatCompetenciaDisplay(comp: string) {
  if (!comp || !comp.includes('-')) return comp
  const [y, m] = comp.split('-')
  const date = new Date(parseInt(y, 10), parseInt(m, 10) - 1, 1)
  return date.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
}

interface CompromissoAnualRowProps {
  compromisso: DespesaCompromisso
  ocorrenciaMes?: DespesaOcorrencia
  ultimaOcorrenciaPaga?: DespesaOcorrencia
  competencia: string
  onBaixarOcorrencia: (oc: DespesaOcorrencia) => void
  onRegistrarPagamentoRetroativo: () => void
  onEstornarOcorrencia: (oc: DespesaOcorrencia) => void
  onEditarCompromisso: () => void
  onDuplicarCompromisso?: () => void
  onExcluirCompromisso: () => void
  onExcluirOcorrencia: (oc: DespesaOcorrencia) => void
  canEdit: boolean
}

function CompromissoAnualRow({
  compromisso,
  ocorrenciaMes,
  ultimaOcorrenciaPaga,
  competencia,
  onBaixarOcorrencia,
  onRegistrarPagamentoRetroativo,
  onEstornarOcorrencia,
  onEditarCompromisso,
  onDuplicarCompromisso,
  onExcluirCompromisso,
  onExcluirOcorrencia,
  canEdit,
}: CompromissoAnualRowProps) {
  const isPagaNoMes = ocorrenciaMes?.status === 'paga'
  const tag = compromisso.expand?.tag
  const categoria = compromisso.expand?.categoria
  const contaPadrao = ocorrenciaMes?.expand?.conta || compromisso.expand?.conta_padrao
  const metodoPagCompromisso = compromisso.expand?.metodo_pagamento
  const metodoPagNome =
    extrairNomeMetodoPagamento(ocorrenciaMes || compromisso) ||
    metodoPagCompromisso?.nome ||
    compromisso.expand?.metodo_pagamento?.nome
  const badgeDizimo = formatarBadgeDizimoDespesa(ocorrenciaMes || compromisso)

  const metodoEhCreditoCompromisso = isMetodoCredito(metodoPagCompromisso)
  const isCartaoCompromisso =
    (contaPadrao?.tipo === 'cartao' || compromisso.secao === 'cartoes_credito') &&
    metodoEhCreditoCompromisso

  const titularTipo = compromisso.titular_tipo || (compromisso.empresa ? 'cnpj' : 'cpf')
  const titularNome =
    titularTipo === 'cnpj'
      ? compromisso.expand?.titular_empresa?.nome_fantasia ||
        compromisso.expand?.empresa?.nome_fantasia ||
        'Empresa (CNPJ)'
      : compromisso.expand?.titular_pessoa?.nome ||
        compromisso.expand?.pessoa?.nome ||
        'Pessoal (CPF)'

  const valor =
    ocorrenciaMes?.valor_pago ||
    ocorrenciaMes?.valor_previsto ||
    ultimaOcorrenciaPaga?.valor_pago ||
    compromisso.valor_estimado ||
    compromisso.valor_parcela ||
    0

  // Cálculo do mês e dia de renovação do ciclo anual
  const startDate = compromisso.data_inicio ? new Date(compromisso.data_inicio) : new Date()
  const diaVenc = compromisso.dia_vencimento || startDate.getUTCDate() || 10
  const mesVenc = !isNaN(startDate.getTime()) ? startDate.getUTCMonth() + 1 : 1

  // Determina se a competência em exibição coincide com o mês da renovação
  const mesCompetenciaNum = parseInt(competencia.slice(5, 7), 10)
  const isMesDeRenovacao = mesCompetenciaNum === mesVenc

  // Identifica se o ciclo anual já foi quitado
  // Critério: já paga no mês OU há ocorrência paga recente e não estamos com ocorrência pendente no mês de renovação
  const dataPagamentoFormatada = isPagaNoMes
    ? ocorrenciaMes?.data_pagamento
      ? formatDate(ocorrenciaMes.data_pagamento)
      : ''
    : ultimaOcorrenciaPaga?.data_pagamento
      ? formatDate(ultimaOcorrenciaPaga.data_pagamento)
      : ''

  const cicloPagoSemRenovacaoPendente = isPagaNoMes || (!isMesDeRenovacao && !!ultimaOcorrenciaPaga)

  return (
    <div className="group flex flex-col gap-3 p-3.5 transition hover:bg-secondary/40 sm:flex-row sm:items-center sm:justify-between sm:p-4">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span
          className={`mt-1 h-3 w-3 shrink-0 rounded-full ${
            isPagaNoMes ? 'bg-success ring-4 ring-success/15' : 'bg-primary ring-4 ring-primary/15'
          }`}
          title={isPagaNoMes ? 'Paga nesta competência' : 'Assinatura ativa'}
        />

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-extrabold text-foreground text-sm">{compromisso.descricao}</span>

            {/* Badge Titular */}
            <Badge
              variant="outline"
              className="text-[10px] font-semibold flex items-center gap-1 border-primary/30 bg-primary/5 text-primary"
            >
              {titularTipo === 'cnpj' ? (
                <Building2 className="h-3 w-3" />
              ) : (
                <UserRound className="h-3 w-3" />
              )}
              {titularNome}
            </Badge>

            {/* Destino / Centro de Custo */}
            {tag && (
              <Badge
                variant="secondary"
                className="text-[10px] font-medium"
                style={{ borderColor: tag.cor, color: tag.cor }}
              >
                Destino: {tag.nome}
              </Badge>
            )}

            {/* Categoria */}
            {categoria && (
              <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                {categoria.nome}
              </span>
            )}

            {/* Método de Pagamento */}
            {metodoPagNome && (
              <span className="rounded bg-secondary/80 px-1.5 py-0.5 text-[10px] font-medium text-foreground">
                {metodoPagNome}
              </span>
            )}

            {/* Badge Dízimo com Percentual, Classificação e Direcionamento */}
            {badgeDizimo && (
              <Badge
                variant="outline"
                className="text-[10px] font-semibold flex items-center gap-1 border-[#DF5830]/30 bg-[#DF5830]/10 text-[#DF5830] hover:bg-[#DF5830]/15"
                title={`Dízimo: ${badgeDizimo.percentualTexto}${badgeDizimo.classificacao ? ` · Classificação: ${badgeDizimo.classificacao}` : ''}${badgeDizimo.direcionamento ? ` · Direcionamento: ${badgeDizimo.direcionamento}` : ''}`}
              >
                <HeartHandshake className="h-3 w-3 shrink-0 text-[#DF5830]" />
                <span>{badgeDizimo.rotuloBadge}</span>
              </Badge>
            )}

            {/* Status no ciclo atual */}
            {isPagaNoMes ? (
              <Badge className="bg-success/15 text-success border-success/30 text-[10px] font-bold">
                <CheckCircle2 className="mr-1 h-3 w-3" /> Paga nesta competência ({competencia})
              </Badge>
            ) : isMesDeRenovacao ? (
              <Badge
                variant="outline"
                className="text-[10px] font-bold border-amber-500 bg-amber-50 text-amber-800 animate-pulse"
              >
                Mês de renovação anual ({String(diaVenc).padStart(2, '0')}/
                {String(mesVenc).padStart(2, '0')})
              </Badge>
            ) : cicloPagoSemRenovacaoPendente ? (
              <Badge
                variant="outline"
                className="text-[10px] font-semibold border-success/40 bg-success/10 text-success"
              >
                <CheckCircle2 className="mr-1 h-3 w-3" /> Pagamento realizado em{' '}
                {dataPagamentoFormatada || 'ciclo anterior'}
              </Badge>
            ) : (
              <Badge variant="outline" className="text-[10px] font-medium text-muted-foreground">
                Ciclo Anual (Renova todo dia {diaVenc}/{String(mesVenc).padStart(2, '0')})
              </Badge>
            )}
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {compromisso.fornecedor && (
              <span>
                Para: <strong>{compromisso.fornecedor}</strong>
              </span>
            )}

            {contaPadrao && (
              <span>
                Sai de: <strong>{contaPadrao.nome}</strong>
              </span>
            )}

            {compromisso.data_inicio && (
              <span className={isCartaoCompromisso ? 'text-success font-semibold' : ''}>
                Compra:{' '}
                <strong className={isCartaoCompromisso ? 'text-success font-bold' : ''}>
                  {formatDate(compromisso.data_inicio)}
                </strong>
              </span>
            )}

            <span>
              Cobrança anual:{' '}
              <strong>
                Dia {diaVenc}/{String(mesVenc).padStart(2, '0')}
              </strong>
            </span>

            {isCartaoCompromisso ? (
              // Compras no Crédito:
              // - O vencimento/quitação da fatura aparece como texto secundário discreto (ex.: "Fatura: vence 23/10" ou quitada)
              isPagaNoMes && ocorrenciaMes?.data_pagamento ? (
                <span className="text-muted-foreground">
                  Fatura: quitada ({formatDate(ocorrenciaMes.data_pagamento).slice(0, 5)})
                </span>
              ) : ocorrenciaMes?.data_vencimento ? (
                <span className="text-muted-foreground">
                  Fatura: vence {formatDate(ocorrenciaMes.data_vencimento).slice(0, 5)}
                </span>
              ) : !isMesDeRenovacao && ultimaOcorrenciaPaga?.data_pagamento ? (
                <span className="text-muted-foreground flex items-center gap-1">
                  <CheckCircle2 className="h-3 w-3 inline text-muted-foreground" />
                  Fatura quitada em {formatDate(ultimaOcorrenciaPaga.data_pagamento).slice(0, 5)}
                </span>
              ) : null
            ) : // Demais métodos (débito, Pix, dinheiro, boleto etc.): mantém destaque padrão
            isPagaNoMes && ocorrenciaMes?.data_pagamento ? (
              <span className="text-success font-medium">
                Pago em: {formatDate(ocorrenciaMes.data_pagamento)}
              </span>
            ) : !isMesDeRenovacao && ultimaOcorrenciaPaga?.data_pagamento ? (
              <span className="text-success font-medium flex items-center gap-1">
                <CheckCircle2 className="h-3 w-3 inline text-success" />
                Pagamento realizado em {formatDate(ultimaOcorrenciaPaga.data_pagamento)}
              </span>
            ) : null}

            {compromisso.link_pagamento && (
              <a
                href={compromisso.link_pagamento}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-primary underline hover:text-primary/80"
              >
                <ExternalLink className="h-3 w-3" />
                Painel / Link
              </a>
            )}

            {compromisso.anexo_conta && (
              <a
                href={getFileUrl('despesas_compromisso', compromisso.id, compromisso.anexo_conta)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                title="Ver anexo / conta a pagar"
              >
                <FileText className="h-3 w-3" />
                Ver conta
              </a>
            )}

            {ocorrenciaMes?.comprovante_pagamento && (
              <a
                href={getFileUrl(
                  'despesas_ocorrencias',
                  ocorrenciaMes.id,
                  ocorrenciaMes.comprovante_pagamento,
                )}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                title="Ver comprovante de pagamento"
              >
                <FileText className="h-3 w-3" />
                Comprovante
              </a>
            )}
          </div>

          {compromisso.observacoes && (
            <p className="mt-1 text-[11px] text-muted-foreground line-clamp-1 italic">
              {compromisso.observacoes}
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-4 border-t border-border pt-2 sm:border-0 sm:pt-0 sm:justify-end">
        <div className="text-left sm:text-right">
          <p className="text-[10px] uppercase font-bold text-muted-foreground">
            {isPagaNoMes ? 'Valor Pago' : 'Valor Anual'}
          </p>
          <p
            className={`text-sm font-extrabold tabular-nums sm:text-base ${
              isPagaNoMes ? 'text-success' : 'text-primary'
            }`}
          >
            {formatCurrency(valor)}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          {canEdit && (
            <>
              {isPagaNoMes ? null : isMesDeRenovacao ? (
                ocorrenciaMes ? (
                  <Button
                    size="sm"
                    className="h-8 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-sm"
                    onClick={() => onBaixarOcorrencia(ocorrenciaMes)}
                    title="Dar baixa na renovação anual"
                  >
                    <RefreshCw className="mr-1 h-3.5 w-3.5" /> Atualizar / Pagar renovação
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    className="h-8 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-sm"
                    onClick={onRegistrarPagamentoRetroativo}
                    title="Registrar renovação anual da assinatura"
                  >
                    <RefreshCw className="mr-1 h-3.5 w-3.5" /> Atualizar / Pagar renovação
                  </Button>
                )
              ) : !cicloPagoSemRenovacaoPendente ? (
                // Fora do mês de renovação mas sem quitação do ciclo vigente
                <Button
                  size="sm"
                  className="h-8 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-sm"
                  onClick={
                    ocorrenciaMes
                      ? () => onBaixarOcorrencia(ocorrenciaMes)
                      : onRegistrarPagamentoRetroativo
                  }
                  title="Atualizar pagamento pendente da assinatura"
                >
                  <RefreshCw className="mr-1 h-3.5 w-3.5" /> Atualizar / Pagar renovação
                </Button>
              ) : null}

              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground hover:text-primary sm:opacity-0 sm:group-hover:opacity-100"
                onClick={onDuplicarCompromisso}
                title="Duplicar despesa (criar nova a partir desta)"
              >
                <Copy className="h-3.5 w-3.5" />
              </Button>

              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground sm:opacity-0 sm:group-hover:opacity-100"
                onClick={onEditarCompromisso}
                title="Editar compromisso anual"
              >
                <Pencil className="h-3.5 w-3.5" />
              </Button>

              {isPagaNoMes && ocorrenciaMes && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-muted-foreground hover:text-foreground sm:opacity-0 sm:group-hover:opacity-100"
                      title="Mais ações"
                    >
                      <MoreVertical className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    <DropdownMenuItem
                      onClick={() => onEstornarOcorrencia(ocorrenciaMes)}
                      className="cursor-pointer font-medium text-foreground"
                    >
                      <Undo2 className="mr-2 h-4 w-4 text-muted-foreground" />
                      Desfazer baixa (Estornar)
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}

              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-destructive sm:opacity-0 sm:group-hover:opacity-100"
                onClick={
                  ocorrenciaMes ? () => onExcluirOcorrencia(ocorrenciaMes) : onExcluirCompromisso
                }
                title={ocorrenciaMes ? 'Excluir ocorrência deste mês' : 'Excluir compromisso'}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export default function Despesas() {
  const { user } = useAuth()
  const { activeContext } = useAppContext()
  const { toast } = useToast()
  const [params, setParams] = useSearchParams()

  const currentCompetencia = params.get('competencia') || getInitialCompetencia()

  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false)
  const [initialLoadError, setInitialLoadError] = useState<string | null>(null)
  const [bannerError, setBannerError] = useState<{ message: string; is429: boolean } | null>(null)
  const [retryBackoffSec, setRetryBackoffSec] = useState<number>(0)
  const [isRetrying, setIsRetrying] = useState(false)

  // Controle de concorrência e debounce
  const retryCountRef = useRef<number>(0)
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const isExecutingRef = useRef<boolean>(false)
  const pendingReloadRef = useRef<boolean>(false)
  const realtimeDebounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Cache de módulo/sessão para as tabelas de apoio fixas
  const apoioCacheRef = useRef<{
    contas: Conta[]
    categorias: Categoria[]
    tags: TagItem[]
    tiposDespesa: TipoDespesa[]
    metodosPagamento: MetodoPagamento[]
    tiposDizimo: TipoDizimo[]
    empresas: Empresa[]
    pessoas: Pessoa[]
  } | null>(null)

  // Dados auxiliares
  const [contas, setContas] = useState<Conta[]>([])
  const [categorias, setCategorias] = useState<Categoria[]>([])
  const [tags, setTags] = useState<TagItem[]>([])
  const [tiposDespesa, setTiposDespesa] = useState<TipoDespesa[]>([])
  const [metodosPagamento, setMetodosPagamento] = useState<MetodoPagamento[]>([])
  const [tiposDizimo, setTiposDizimo] = useState<TipoDizimo[]>([])
  const [empresas, setEmpresas] = useState<Empresa[]>([])
  const [pessoas, setPessoas] = useState<Pessoa[]>([])

  // Ocorrências e compromissos
  const [ocorrencias, setOcorrencias] = useState<DespesaOcorrencia[]>([])
  const [compromissos, setCompromissos] = useState<DespesaCompromisso[]>([])

  const [contaExpanded, setContaExpanded] = useState<Record<string, boolean>>({})
  const [dinheiroExpanded, setDinheiroExpanded] = useState(true)

  // Modais de ação
  const [baixaModal, setBaixaModal] = useState(false)
  const [ocorrenciaParaBaixar, setOcorrenciaParaBaixar] = useState<DespesaOcorrencia | null>(null)
  const [compromissoParaBaixar, setCompromissoParaBaixar] = useState<DespesaCompromisso | null>(
    null,
  )

  // Cronograma de Parcelas Modal
  const [cronogramaModalOpen, setCronogramaModalOpen] = useState(false)
  const [cronogramaCompromisso, setCronogramaCompromisso] = useState<DespesaCompromisso | null>(
    null,
  )
  const [cronogramaConta, setCronogramaConta] = useState<Conta | undefined>()
  const [cronogramaOcorrencia, setCronogramaOcorrencia] = useState<DespesaOcorrencia | undefined>()

  const handleOpenCronograma = (oc: DespesaOcorrencia, fallbackComp?: DespesaCompromisso) => {
    const compObj =
      oc.expand?.compromisso ||
      fallbackComp ||
      (oc.compromisso ? compromissosMap.get(oc.compromisso) : null)
    if (!compObj) return
    const contaObj =
      oc.expand?.conta ||
      compObj.expand?.conta_padrao ||
      (compObj.conta_padrao ? contas.find((c) => c.id === compObj.conta_padrao) : undefined)
    setCronogramaCompromisso(compObj)
    setCronogramaConta(contaObj)
    setCronogramaOcorrencia(oc)
    setCronogramaModalOpen(true)
  }

  const [compromissoModal, setCompromissoModal] = useState(false)
  const [compromissoEditando, setCompromissoEditando] = useState<DespesaCompromisso | null>(null)
  const [isDuplicandoCompromisso, setIsDuplicandoCompromisso] = useState(false)
  const [defaultSecaoCompromisso, setDefaultSecaoCompromisso] = useState<SecaoDespesa>(
    'contas_mensais_pix_boleto',
  )
  const [defaultContaCompromissoId, setDefaultContaCompromissoId] = useState<string | undefined>()
  const [defaultMetodoCompromissoId, setDefaultMetodoCompromissoId] = useState<string | undefined>()

  const [estornando, setEstornando] = useState<DespesaOcorrencia | null>(null)
  const [deletandoCompromisso, setDeletandoCompromisso] = useState<DespesaCompromisso | null>(null)
  const [deletandoOcorrencia, setDeletandoOcorrencia] = useState<DespesaOcorrencia | null>(null)
  const [desativandoCompromisso, setDesativandoCompromisso] = useState<DespesaCompromisso | null>(
    null,
  )
  const [excluirPrevistasAoDesativar, setExcluirPrevistasAoDesativar] = useState(true)
  const [isTogglingAtivo, setIsTogglingAtivo] = useState(false)

  // Filtros locais de busca
  const [search, setSearch] = useState('')
  const [filterTag, setFilterTag] = useState('all') // Destino da despesa / Centro de custo
  const [filterTitular, setFilterTitular] = useState('all') // Titular da despesa (CPF ou CNPJ)
  const [filterCategoria, setFilterCategoria] = useState('all') // Categoria financeira (finalidade)
  const [filterStatus, setFilterStatus] = useState('all')
  const [filterSecao, setFilterSecao] = useState('all') // Seção do painel: 'all' | contaId | 'dinheiro_especie' | 'sem_conta'
  const [faturaToPay, setFaturaToPay] = useState<FaturaCartaoGroup | null>(null)
  const [payFaturaOpen, setPayFaturaOpen] = useState(false)
  const [modoPagamentoFatura, setModoPagamentoFatura] =
    useState<ModoPagamentoFatura>('pagamento_completo')

  // Filtro de Competência de Apuração: 'vencimento' (padrão) | 'pagamento'
  const [filtroDataCompetencia, setFiltroDataCompetencia] = useState<'vencimento' | 'pagamento'>(
    () => {
      try {
        const saved = localStorage.getItem('despesas_filtro_data_competencia')
        if (saved === 'vencimento' || saved === 'pagamento') {
          return saved
        }
      } catch (e) {
        console.warn('Erro ao ler filtro de data de competência do localStorage:', e)
      }
      return 'vencimento'
    },
  )

  const handleFiltroDataCompetenciaChange = (value: 'vencimento' | 'pagamento') => {
    setFiltroDataCompetencia(value)
    try {
      localStorage.setItem('despesas_filtro_data_competencia', value)
    } catch (e) {
      console.warn('Erro ao salvar filtro de data de competência no localStorage:', e)
    }
  }

  // Ordem de compra do cartão de crédito: 'recente' (mais recente primeiro) | 'antiga' (mais antiga primeiro)
  const [ordemCompraCredito, setOrdemCompraCredito] = useState<'recente' | 'antiga'>(() => {
    try {
      const saved = localStorage.getItem('despesas_ordem_credito_compra')
      if (saved === 'recente' || saved === 'antiga') {
        return saved
      }
    } catch (e) {
      console.warn('Erro ao ler ordem de compra de crédito do localStorage:', e)
    }
    return 'recente'
  })

  const handleToggleOrdemCompraCredito = () => {
    const next = ordemCompraCredito === 'recente' ? 'antiga' : 'recente'
    setOrdemCompraCredito(next)
    try {
      localStorage.setItem('despesas_ordem_credito_compra', next)
    } catch (e) {
      console.warn('Erro ao salvar ordem de compra de crédito no localStorage:', e)
    }
  }

  // Ordenação: 'urgente' (mais urgente primeiro: pendentes vencidas/hoje/futuras no topo) | 'recente' (mais tarde primeiro)
  const [sortBy, setSortBy] = useState<'urgente' | 'recente'>(() => {
    try {
      const saved = localStorage.getItem('despesas_ordem_vencimento')
      if (saved === 'urgente' || saved === 'recente') {
        return saved
      }
    } catch (e) {
      console.warn('Erro ao ler ordem de vencimento do localStorage:', e)
    }
    return 'urgente'
  })

  const handleSortChange = (value: 'urgente' | 'recente') => {
    setSortBy(value)
    try {
      localStorage.setItem('despesas_ordem_vencimento', value)
    } catch (e) {
      console.warn('Erro ao salvar ordem de vencimento no localStorage:', e)
    }
  }

  // Ocorrências atrasadas (status 'prevista' com vencimento anterior ao mês atual)
  const [ocorrenciasAtrasadas, setOcorrenciasAtrasadas] = useState<DespesaOcorrencia[]>([])

  // Lançamentos de pagamento de fatura da competência (is_pagamento_fatura = true)
  const [pagamentosFatura, setPagamentosFatura] = useState<Lancamento[]>([])

  // Quadro amarelo: previstas que vencem nos próximos 30 dias (a tela filtra pelos N dias)
  const [ocorrenciasProximas, setOcorrenciasProximas] = useState<DespesaOcorrencia[]>([])
  const [diasProximas, setDiasProximas] = useState<number>(() => lerDiasProximas())

  // Faixa de cartões (situação da fatura) e confirmação depois de pagar
  const [resumosCartoes, setResumosCartoes] = useState<ResumoFaturaCartao[]>([])
  const [confirmacaoFatura, setConfirmacaoFatura] = useState<ConfirmacaoPagamentoFatura | null>(
    null,
  )
  const baixaAutomaticaFeitaRef = useRef(false)

  const executeLoadData = useCallback(async () => {
    try {
      // 1. Carrega dados de apoio essenciais (contas, categorias, cadastros) com cache de módulo/sessão
      if (!apoioCacheRef.current) {
        const [cts, cats, tgs, tps, mts, dzs, emps, pess] = await Promise.all([
          financeService.listContas(),
          financeService.listCategorias(),
          despesasService.listTags(),
          despesasService.listTiposDespesa(),
          despesasService.listMetodosPagamento(),
          despesasService.listTiposDizimo(),
          cadastrosService.listEmpresas(),
          cadastrosService.listPessoas(),
        ])
        apoioCacheRef.current = {
          contas: cts,
          categorias: cats,
          tags: tgs,
          tiposDespesa: tps,
          metodosPagamento: mts,
          tiposDizimo: dzs,
          empresas: emps,
          pessoas: pess,
        }
      }

      setContas(apoioCacheRef.current.contas)
      setCategorias(apoioCacheRef.current.categorias)
      setTags(apoioCacheRef.current.tags)
      setTiposDespesa(apoioCacheRef.current.tiposDespesa)
      setMetodosPagamento(apoioCacheRef.current.metodosPagamento)
      setTiposDizimo(apoioCacheRef.current.tiposDizimo)
      setEmpresas(apoioCacheRef.current.empresas)
      setPessoas(apoioCacheRef.current.pessoas)

      // Pequeno atraso para escalonar e não colidir com as consultas seguintes
      await new Promise((r) => setTimeout(r, 60))

      // Data REAL de hoje no fuso oficial America/Sao_Paulo (independente da competência que o usuário estiver navegando)
      const realTodayStr = getLocalDateStr() // 'YYYY-MM-DD'
      const realCurrentComp = realTodayStr.slice(0, 7) // 'YYYY-MM'

      // 2. Carrega compromissos e ocorrências da competência atual (regra canônica: competência gravada na entrada)
      // A busca traz as ocorrências da competência atual para garantir os totais/valores contábeis estáveis.
      // O filtro visual filtroDataCompetencia atua puramente em memória via useMemo (filteredOcorrencias)
      // sem acoplar a requisições secundárias de rede ou congelar a tela.
      const filterOcorrencias = `competencia = '${currentCompetencia}'`

      let allComps = await despesasService.listCompromissos()
      let allOcs = await despesasService.listOcorrencias({
        filter: filterOcorrencias,
      })

      // Se navegou para uma competência atual ou futura (>= realCurrentComp) e não encontrou ocorrências,
      // mas existem compromissos ativos que deveriam gerar ocorrência nesse mês:
      // aciona a geração sob demanda para a tela não parecer estática.
      if (currentCompetencia >= realCurrentComp && allOcs.length === 0 && allComps.length > 0) {
        try {
          await despesasService.gerarOcorrenciasParaCompromissosLote({
            compromissos: allComps,
            competencias: [currentCompetencia],
            batchSize: 4,
            batchDelayMs: 150,
          })
          // Recarrega as ocorrências recém-geradas
          allOcs = await despesasService.listOcorrencias({
            filter: filterOcorrencias,
          })
        } catch (genErr) {
          console.warn('Tentativa de autogeração sob demanda falhou ou foi parcial:', genErr)
        }
      }

      const allPagamentosFatura = await financeService.listLancamentos({
        filter: `is_pagamento_fatura = true && competencia = '${currentCompetencia}'`,
      })

      // Pequeno atraso para escalonar antes das consultas secundárias
      await new Promise((r) => setTimeout(r, 80))

      // 3. Carrega consultas secundárias (atrasadas) escalonadas para evitar rajada
      const allOcsAtrasadas = await despesasService.listOcorrencias({
        filter: `status = 'prevista' && (competencia < '${realCurrentComp}' || (competencia = '${realCurrentComp}' && data_vencimento < '${realTodayStr} 23:59:59'))`,
        sort: 'data_vencimento',
      })
      await new Promise((r) => setTimeout(r, 60))

      // Quadro amarelo: previstas que vencem de hoje até hoje + 30 dias
      const allOcsProximas = await despesasService.listOcorrencias({
        filter: `status = 'prevista' && data_vencimento >= '${realTodayStr} 00:00:00' && data_vencimento <= '${somarDias(realTodayStr, 30)} 23:59:59'`,
        sort: 'data_vencimento',
      })

      // Função de correspondência ao grupo de contexto ativo
      const isCompromissoInContext = (comp: DespesaCompromisso): boolean => {
        if (activeContext.isAll) return true
        const pId = comp.pessoa
        const eId = comp.empresa
        const cId = comp.conta_padrao

        if (pId && activeContext.pessoaIds.includes(pId)) return true
        if (eId && activeContext.empresaIds.includes(eId)) return true
        if (cId && activeContext.contaIds.includes(cId)) return true
        // Rede de segurança: conta padrão órfã (sem nenhum grupo) não fica invisível
        if (cId && !activeContext.linkedContaIds.includes(cId)) return true

        if (activeContext.hasEmpresas && !activeContext.hasPessoas) {
          return !!eId && activeContext.empresaIds.includes(eId)
        }

        if (comp.contexto_tipo === 'pessoal') {
          if (pId) return activeContext.pessoaIds.includes(pId)
          if (cId && activeContext.contaIds.includes(cId)) return true
          if (activeContext.hasPessoas && !cId) return true
        }

        return false
      }

      const isOcorrenciaInContext = (oc: DespesaOcorrencia): boolean => {
        if (activeContext.isAll) return true
        const comp = oc.expand?.compromisso
        const pId = comp?.pessoa
        const eId = comp?.empresa
        const cId = oc.conta || comp?.conta_padrao

        if (pId && activeContext.pessoaIds.includes(pId)) return true
        if (eId && activeContext.empresaIds.includes(eId)) return true
        if (cId && activeContext.contaIds.includes(cId)) return true
        // Rede de segurança: conta órfã (sem nenhum grupo) não fica invisível
        if (cId && !activeContext.linkedContaIds.includes(cId)) return true

        if (activeContext.hasEmpresas && !activeContext.hasPessoas) {
          return !!eId && activeContext.empresaIds.includes(eId)
        }

        const ctxTipo = oc.contexto_tipo || comp?.contexto_tipo
        if (ctxTipo === 'pessoal') {
          if (pId) return activeContext.pessoaIds.includes(pId)
          if (cId && activeContext.contaIds.includes(cId)) return true
          if (activeContext.hasPessoas && !cId) return true
        }

        return false
      }

      const comps = allComps.filter(isCompromissoInContext)
      const ocs = allOcs.filter(isOcorrenciaInContext)
      const ocsAtrasadas = allOcsAtrasadas.filter(isOcorrenciaInContext)
      const ocsProximas = (allOcsProximas || []).filter(isOcorrenciaInContext)

      // Carga concluída com sucesso: atualiza dados e limpa estados de erro
      setCompromissos(comps)
      setOcorrencias(ocs)
      setOcorrenciasAtrasadas(ocsAtrasadas)
      setOcorrenciasProximas(ocsProximas)
      setPagamentosFatura(allPagamentosFatura || [])
      setHasLoadedOnce(true)
      setInitialLoadError(null)
      setBannerError(null)
      retryCountRef.current = 0
      setRetryBackoffSec(0)
    } catch (err: any) {
      const is429 =
        (err instanceof ClientResponseError && err.status === 429) ||
        err?.status === 429 ||
        String(err?.message || '').includes('429') ||
        String(err?.message || '')
          .toLowerCase()
          .includes('too many requests')

      const errorMsg = is429
        ? 'O servidor atingiu o limite temporário de requisições.'
        : apiMessage(err)

      // Se a página nunca carregou com sucesso, registra erro para tela inicial cheia
      // Se já possui dados anteriores em tela, NUNCA limpa o estado: apenas exibe o banner de aviso
      if (!hasLoadedOnce) {
        setInitialLoadError(errorMsg)
      } else {
        setBannerError({ message: errorMsg, is429 })
      }
    } finally {
      setLoading(false)
      setRefreshing(false)
      setIsRetrying(false)
    }
  }, [activeContext, currentCompetencia, hasLoadedOnce])

  /**
   * Mutex e Fila de Coalescência:
   * Se uma loadData() já estiver em execução, não inicia outra concorrentemente.
   * Marca pendingReloadRef = true para executar UMA única recarga imediatamente após o término da atual,
   * garantindo que nenhuma mudança de filtro ou competência seja engolida.
   */
  const loadData = useCallback(async (): Promise<void> => {
    if (isExecutingRef.current) {
      pendingReloadRef.current = true
      return
    }

    isExecutingRef.current = true
    try {
      await executeLoadData()
    } finally {
      isExecutingRef.current = false
      if (pendingReloadRef.current) {
        pendingReloadRef.current = false
        // Dispara a próxima execução pendente coalescida sem perder os parâmetros atualizados
        loadData()
      }
    }
  }, [executeLoadData])

  /**
   * Debounce para eventos Realtime:
   * Agrega múltiplos eventos recebidos em rajadas rápidas (ex.: cascata de exclusão de compromisso/ocorrências)
   * em uma janela de 1000ms, executando uma única recarga coalescida ao final.
   */
  const triggerDebouncedRealtimeReload = useCallback(() => {
    if (realtimeDebounceTimerRef.current) {
      clearTimeout(realtimeDebounceTimerRef.current)
    }
    realtimeDebounceTimerRef.current = setTimeout(() => {
      loadData()
    }, 1000)
  }, [loadData])

  /**
   * Tentativa manual com Backoff Exponencial simples (2s, 4s, 8s, max 16s)
   */
  const handleRetryWithBackoff = useCallback(() => {
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current)
    }

    const currentAttempt = retryCountRef.current
    const delaySec = Math.min(2 ** (currentAttempt + 1), 16) // 2s, 4s, 8s, 16s
    retryCountRef.current = currentAttempt + 1
    setRetryBackoffSec(delaySec)
    setIsRetrying(true)

    let remaining = delaySec
    const countdownInterval = setInterval(() => {
      remaining -= 1
      if (remaining <= 0) {
        clearInterval(countdownInterval)
        setRetryBackoffSec(0)
        loadData()
      } else {
        setRetryBackoffSec(remaining)
      }
    }, 1000)

    retryTimerRef.current = countdownInterval as unknown as ReturnType<typeof setTimeout>
  }, [loadData])

  // Limpeza de timers no desmonte do componente (garantia de ciclo de vida seguro)
  useEffect(() => {
    return () => {
      if (realtimeDebounceTimerRef.current) {
        clearTimeout(realtimeDebounceTimerRef.current)
      }
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    loadData()
  }, [loadData])

  // Subscrições em tempo real com debounce para evitar tempestade de requisições 429
  useRealtime('despesas_compromisso', () => {
    triggerDebouncedRealtimeReload()
  })
  useRealtime('despesas_ocorrencias', () => {
    triggerDebouncedRealtimeReload()
  })
  useRealtime('lancamentos', () => {
    triggerDebouncedRealtimeReload()
  })

  // Navegação de mês
  const changeMonth = (delta: number) => {
    const [yStr, mStr] = currentCompetencia.split('-')
    const d = new Date(parseInt(yStr, 10), parseInt(mStr, 10) - 1 + delta, 1)
    const nextComp = `${d.getFullYear()}-${(d.getMonth() + 1).toString().padStart(2, '0')}`
    const next = new URLSearchParams(params)
    next.set('competencia', nextComp)
    setRefreshing(true)
    setParams(next, { replace: true })
  }

  // Sincronizar ocorrências pendentes do mês eliminando N+1, throttlando em lotes e tratando 429 amigavelmente
  const handleGerarOcorrenciasMes = async () => {
    setRefreshing(true)
    const realCurrentComp = getLocalDateStr().slice(0, 7)
    if (currentCompetencia < realCurrentComp) {
      toast({
        title: 'Mês histórico preservado',
        description: `Competências anteriores a ${formatCompetenciaDisplay(realCurrentComp)} não são recriadas.`,
      })
      setRefreshing(false)
      return
    }

    try {
      await despesasService.gerarOcorrenciasParaCompromissosLote({
        compromissos,
        competencias: [currentCompetencia],
        batchSize: 4,
        batchDelayMs: 200,
      })

      toast({
        title: 'Ocorrências sincronizadas',
        description: `Compromissos ativos gerados para ${formatCompetenciaDisplay(currentCompetencia)}.`,
      })
      await loadData()
    } catch (e: any) {
      const is429 =
        (e instanceof ClientResponseError && e.status === 429) ||
        e?.status === 429 ||
        String(e?.message || '').includes('429') ||
        String(e?.message || '')
          .toLowerCase()
          .includes('too many requests')

      toast({
        variant: 'destructive',
        title: is429 ? 'Sobrecarga temporária' : 'Erro ao sincronizar',
        description: is429
          ? 'Sobrecarga temporária, tente novamente em alguns instantes.'
          : apiMessage(e),
      })
    } finally {
      setRefreshing(false)
    }
  }

  const metodosMap = useMemo(() => {
    return new Map<string, MetodoPagamento>(metodosPagamento.map((m) => [m.id, m]))
  }, [metodosPagamento])

  // Filtragem das ocorrências
  const filteredOcorrencias = useMemo(() => {
    return ocorrencias.filter((oc) => {
      // Regra (1): O filtro "Filtrar competência por" refiltra as grades de despesas:
      // - 'vencimento': exibe as despesas cujo vencimento é no mês (comportamento padrão)
      // - 'pagamento': exibe despesas com data_pagamento no mês visualizado (ou pagas),
      //   além de despesas previstas em aberto que ainda não foram pagas.
      //   Despesas que foram pagas em outro mês não pertencem ao mês de pagamento atual.
      const matchesDataCompetencia = (() => {
        if (filtroDataCompetencia === 'vencimento') {
          return true
        }
        // filtroDataCompetencia === 'pagamento':
        // Se a despesa foi paga: só aparece se data_pagamento coincide com o mês visualizado
        if (oc.status === 'paga') {
          const compPagamento = oc.data_pagamento ? oc.data_pagamento.slice(0, 7) : oc.competencia
          return compPagamento === currentCompetencia
        }
        // Se está prevista (ainda não paga): permanece visível como despesa prevista a pagar
        return true
      })()

      if (!matchesDataCompetencia) {
        return false
      }

      const comp = oc.expand?.compromisso
      const desc = comp?.descricao || ''
      const forn = comp?.fornecedor || ''
      const matchesSearch =
        !search ||
        desc.toLowerCase().includes(search.toLowerCase()) ||
        forn.toLowerCase().includes(search.toLowerCase())

      const matchesTag =
        filterTag === 'all' || comp?.tag === filterTag || oc.expand?.compromisso?.tag === filterTag

      const matchesCategoria =
        filterCategoria === 'all' ||
        comp?.categoria === filterCategoria ||
        oc.expand?.compromisso?.categoria === filterCategoria

      const matchesTitular =
        filterTitular === 'all' ||
        (filterTitular === 'cpf' &&
          (comp?.titular_tipo === 'cpf' || comp?.contexto_tipo === 'pessoal')) ||
        (filterTitular === 'cnpj' &&
          (comp?.titular_tipo === 'cnpj' || comp?.contexto_tipo === 'empresa'))

      const matchesSecao = (() => {
        if (filterSecao === 'all') return true
        if (filterSecao === 'dinheiro_especie') {
          return despesasService.isDespesaDinheiro(oc, comp, metodosMap)
        }
        if (filterSecao === 'sem_conta') {
          const isDinheiro = despesasService.isDespesaDinheiro(oc, comp, metodosMap)
          if (isDinheiro) return false
          const contaId = oc.conta || comp?.conta_padrao
          if (!contaId) return true
          const c = contas.find((item) => item.id === contaId)
          return !c || c.ativa === false
        }
        // Filtro por ID específico de conta
        const isDinheiro = despesasService.isDespesaDinheiro(oc, comp, metodosMap)
        if (isDinheiro) return false
        const contaId = oc.conta || comp?.conta_padrao
        return contaId === filterSecao
      })()

      const matchesStatus = filterStatus === 'all' || oc.status === filterStatus

      return (
        matchesSearch &&
        matchesTag &&
        matchesCategoria &&
        matchesTitular &&
        matchesSecao &&
        matchesStatus
      )
    })
  }, [
    ocorrencias,
    filtroDataCompetencia,
    currentCompetencia,
    search,
    filterTag,
    filterCategoria,
    filterTitular,
    filterSecao,
    filterStatus,
    metodosMap,
    contas,
  ])

  // Data real de hoje em America/Sao_Paulo para cálculo de vencimento/atraso
  const realTodayStr = getLocalDateStr() // 'YYYY-MM-DD'

  // Filtragem das ocorrências atrasadas com base na DATA REAL de hoje
  // Defesa extra: NUNCA listar como atrasada ocorrência com competência anterior à data_inicio do compromisso
  const filteredOcorrenciasAtrasadas = useMemo(() => {
    return ocorrenciasAtrasadas.filter((oc) => {
      const comp = oc.expand?.compromisso
      const desc = comp?.descricao || ''
      const forn = comp?.fornecedor || ''

      // Validação de consistência: ignorar fantasmas retroativos à data_inicio do compromisso
      if (comp?.data_inicio && oc.competencia) {
        const compStartStr = String(comp.data_inicio).slice(0, 7)
        if (oc.competencia < compStartStr) {
          return false
        }
      }

      // Validação estrita: para ser considerada atrasada, a data de vencimento DEVE ser estritamente anterior à data real de hoje
      const dueStr = oc.data_vencimento ? oc.data_vencimento.slice(0, 10) : ''
      if (dueStr && dueStr >= realTodayStr) {
        return false
      }

      const matchesSearch =
        !search ||
        desc.toLowerCase().includes(search.toLowerCase()) ||
        forn.toLowerCase().includes(search.toLowerCase())

      const matchesTag =
        filterTag === 'all' || comp?.tag === filterTag || oc.expand?.compromisso?.tag === filterTag

      const matchesCategoria =
        filterCategoria === 'all' ||
        comp?.categoria === filterCategoria ||
        oc.expand?.compromisso?.categoria === filterCategoria

      const matchesTitular =
        filterTitular === 'all' ||
        (filterTitular === 'cpf' &&
          (comp?.titular_tipo === 'cpf' || comp?.contexto_tipo === 'pessoal')) ||
        (filterTitular === 'cnpj' &&
          (comp?.titular_tipo === 'cnpj' || comp?.contexto_tipo === 'empresa'))

      const matchesSecao = (() => {
        if (filterSecao === 'all') return true
        if (filterSecao === 'dinheiro_especie') {
          return despesasService.isDespesaDinheiro(oc, comp, metodosMap)
        }
        if (filterSecao === 'sem_conta') {
          const isDinheiro = despesasService.isDespesaDinheiro(oc, comp, metodosMap)
          if (isDinheiro) return false
          const contaId = oc.conta || comp?.conta_padrao
          if (!contaId) return true
          const c = contas.find((item) => item.id === contaId)
          return !c || c.ativa === false
        }
        // Filtro por ID específico de conta
        const isDinheiro = despesasService.isDespesaDinheiro(oc, comp, metodosMap)
        if (isDinheiro) return false
        const contaId = oc.conta || comp?.conta_padrao
        return contaId === filterSecao
      })()

      const matchesStatus = filterStatus === 'all' || oc.status === filterStatus

      return (
        matchesSearch &&
        matchesTag &&
        matchesCategoria &&
        matchesTitular &&
        matchesSecao &&
        matchesStatus
      )
    })
  }, [
    ocorrenciasAtrasadas,
    search,
    filterTag,
    filterCategoria,
    filterTitular,
    filterSecao,
    filterStatus,
    metodosPagamento,
    contas,
  ])

  // Função utilitária para ordenação inteligente de ocorrências:
  // Separa não pagas (previstas) das já pagas (pagas sempre após as pendentes).
  // Função utilitária para ordenação inteligente de ocorrências:
  // Usa a função pura de pipeline `ordenarDespesasPorData` garantindo ordenação cronológica primária
  // e desempate estável por data -> valor decrescente -> ID (eliminando desempate alfabético).
  const sortOcorrenciasList = useCallback(
    (list: DespesaOcorrencia[]) => {
      return ordenarDespesasPorData(list, sortBy, realTodayStr)
    },
    [realTodayStr, sortBy],
  )

  const compromissosMap = useMemo(() => {
    return new Map<string, DespesaCompromisso>(compromissos.map((c) => [c.id, c]))
  }, [compromissos])

  // Novo agrupamento estruturado por Conta (com Abas), Cartões, Dinheiro, Assinaturas Anuais e Sem Conta
  const despesasAgrupadas = useMemo(() => {
    return despesasService.agruparDespesasParaVisualizacao({
      ocorrencias: filteredOcorrencias,
      contas,
      compromissos,
      metodosPagamento,
      sortFn: sortOcorrenciasList,
    })
  }, [filteredOcorrencias, contas, compromissos, metodosPagamento, sortOcorrenciasList])

  // Totais do Período — Estáveis e canônicos:
  // Baseados exclusivamente na competência gravada na entrada (mês da compra; ciclo da fatura no crédito).
  // NÃO recalculam ao alternar o filtro "Filtrar competência por" (que atua refiltrando as grades de exibição).
  // Filtramos apenas as ocorrências cuja competência gravada é a competência visualizada.
  const ocorrenciasDaCompetencia = useMemo(() => {
    return ocorrencias.filter((o) => o.competencia === currentCompetencia)
  }, [ocorrencias, currentCompetencia])

  const totalPrevistoGeral = useMemo(
    () => ocorrenciasDaCompetencia.reduce((sum, o) => sum + (o.valor_previsto || 0), 0),
    [ocorrenciasDaCompetencia],
  )
  const totalPagoGeral = useMemo(
    () =>
      ocorrenciasDaCompetencia
        .filter((o) => o.status === 'paga')
        .reduce((sum, o) => sum + (o.valor_pago || o.valor_previsto || 0), 0),
    [ocorrenciasDaCompetencia],
  )
  const totalPendenteGeral = useMemo(
    () =>
      ocorrenciasDaCompetencia
        .filter((o) => o.status === 'prevista')
        .reduce((sum, o) => sum + (o.valor_previsto || 0), 0),
    [ocorrenciasDaCompetencia],
  )

  // Dízimo / Ofertas somados (estável)
  const totalDizimoOfertas = useMemo(() => {
    return ocorrenciasDaCompetencia
      .filter((o) => {
        const isDizimo = o.dizimo || o.expand?.compromisso?.dizimo
        return isDizimo
      })
      .reduce((sum, o) => {
        const val = o.status === 'paga' ? o.valor_pago || o.valor_previsto : o.valor_previsto
        return sum + (val || 0)
      }, 0)
  }, [ocorrenciasDaCompetencia])

  // ========================================================
  // CARTÕES: baixa automática no fechamento + faixa de situação (17/12/2026)
  // ========================================================
  const contasPorId = useMemo(() => new Map(contas.map((c) => [c.id, c])), [contas])

  const carregarResumoCartoes = useCallback(async () => {
    if (contas.length === 0) return
    try {
      const resumos = await resumoFaturasCartoes({ hoje: getLocalDateStr(), contas })
      setResumosCartoes(
        resumos.filter(
          ({ conta }) =>
            activeContext.isAll ||
            activeContext.contaIds.includes(conta.id) ||
            !activeContext.linkedContaIds.includes(conta.id),
        ),
      )
    } catch (err) {
      console.warn('Não foi possível carregar a situação dos cartões:', err)
    }
  }, [contas, activeContext])

  useEffect(() => {
    if (!hasLoadedOnce || contas.length === 0) return
    let cancelado = false
    const rodar = async () => {
      // Compras no crédito de faturas que já fecharam viram pagas sozinhas (1x por abertura)
      if (!baixaAutomaticaFeitaRef.current) {
        baixaAutomaticaFeitaRef.current = true
        try {
          const feitas = await baixarComprasDeFaturasFechadas({ hoje: getLocalDateStr(), contas })
          if (!cancelado && feitas.length > 0) {
            const texto = feitas
              .map(
                (f) =>
                  `${f.contaNome}: ${f.quantidade} ${f.quantidade === 1 ? 'compra' : 'compras'} (${formatCurrency(f.total)})`,
              )
              .join(' · ')
            toast({
              title: 'Compras no crédito lançadas nas faturas fechadas',
              description: texto,
            })
            loadData()
          }
        } catch (err) {
          console.warn('Baixa automática das compras no crédito falhou:', err)
        }
      }
      if (!cancelado) await carregarResumoCartoes()
    }
    rodar()
    return () => {
      cancelado = true
    }
  }, [hasLoadedOnce, contas, carregarResumoCartoes, loadData, toast])

  const abrirPagamentoCartao = (r: ResumoFaturaCartao) => {
    const estado = calcularEstadoCicloFatura({
      totalFatura: r.fechada.total,
      pagamentos:
        r.fechada.pago > 0
          ? [{ valor: r.fechada.pago, data: r.fechada.ultimoPagamento || undefined }]
          : [],
    })
    setFaturaToPay({
      id: `${r.conta.id}_${r.fechada.competencia}`,
      conta: r.conta,
      competencia: r.fechada.competencia,
      dataFechamento: r.fechada.ciclo.dataFechamento,
      dataVencimento: r.fechada.ciclo.dataVencimento,
      totalFatura: r.fechada.total,
      paga: false,
      pagamentoLancamentoId: r.fechada.pagamentoLancamentoId || undefined,
      itens: r.fechada.itens,
      estadoCiclo: estado,
    })
    setModoPagamentoFatura('pagamento_completo')
    setPayFaturaOpen(true)
  }

  // Quadro amarelo: o que vence nos próximos N dias (sem compras no crédito)
  const ocorrenciasProximasFiltradas = useMemo(
    () =>
      filtrarProximasDespesas(
        ocorrenciasProximas,
        realTodayStr,
        diasProximas,
        (oc) => cartaoDaOcorrencia(oc, contasPorId) !== null,
      ),
    [ocorrenciasProximas, realTodayStr, diasProximas, contasPorId],
  )

  // Abertura de Modais
  const handleOpenBaixa = (oc: DespesaOcorrencia) => {
    setCompromissoParaBaixar(null)
    setOcorrenciaParaBaixar(oc)
    setBaixaModal(true)
  }

  const handleOpenBaixaCompromisso = (comp: DespesaCompromisso) => {
    setOcorrenciaParaBaixar(null)
    setCompromissoParaBaixar(comp)
    setBaixaModal(true)
  }

  const handleEstornar = async () => {
    if (!estornando) return
    try {
      await despesasService.estornarBaixa(estornando)
      toast({
        title: 'Baixa estornada',
        description:
          'A ocorrência voltou ao status prevista e o lançamento financeiro foi removido.',
      })
      await loadData()
    } catch (e) {
      toast({
        variant: 'destructive',
        title: 'Erro ao estornar',
        description: apiMessage(e),
      })
    } finally {
      setEstornando(null)
    }
  }

  const handleOpenNovoCompromisso = (
    secao: SecaoDespesa = 'contas_mensais_pix_boleto',
    options?: { contaId?: string; metodoId?: string },
  ) => {
    setIsDuplicandoCompromisso(false)
    setCompromissoEditando(null)
    setDefaultSecaoCompromisso(secao)
    setDefaultContaCompromissoId(options?.contaId)
    setDefaultMetodoCompromissoId(options?.metodoId)
    setCompromissoModal(true)
  }

  const handleOpenEditarCompromisso = (comp: DespesaCompromisso) => {
    setIsDuplicandoCompromisso(false)
    setCompromissoEditando(comp)
    setDefaultContaCompromissoId(undefined)
    setDefaultMetodoCompromissoId(undefined)
    setCompromissoModal(true)
  }

  const handleOpenDuplicarCompromisso = (comp: DespesaCompromisso) => {
    setIsDuplicandoCompromisso(true)
    const compSanitizado = prepararDuplicacaoCompromisso(comp) as DespesaCompromisso
    setCompromissoEditando(compSanitizado)
    setDefaultSecaoCompromisso(compSanitizado.secao || 'contas_mensais_pix_boleto')
    setDefaultContaCompromissoId(compSanitizado.conta_padrao)
    setDefaultMetodoCompromissoId(compSanitizado.metodo_pagamento)
    setCompromissoModal(true)
  }

  const handleDeleteCompromisso = async () => {
    if (!deletandoCompromisso) return
    const compId = deletandoCompromisso.id
    try {
      await despesasService.deleteCompromisso(compId)
      // Remoção otimista imediata no estado local (compromisso e ocorrências vinculadas)
      setCompromissos((prev) => prev.filter((c) => c.id !== compId))
      setOcorrencias((prev) =>
        prev.filter((oc) => {
          const cId =
            typeof oc.compromisso === 'object' && oc.compromisso !== null
              ? (oc.compromisso as any).id
              : oc.compromisso
          return cId !== compId
        }),
      )
      setOcorrenciasAtrasadas((prev) =>
        prev.filter((oc) => {
          const cId =
            typeof oc.compromisso === 'object' && oc.compromisso !== null
              ? (oc.compromisso as any).id
              : oc.compromisso
          return cId !== compId
        }),
      )
      toast({
        title: 'Compromisso excluído',
        description: 'Compromisso e suas ocorrências vinculadas foram removidos.',
      })
      await loadData()
    } catch (e) {
      toast({
        variant: 'destructive',
        title: 'Erro ao excluir compromisso',
        description: apiMessage(e),
      })
    } finally {
      setDeletandoCompromisso(null)
    }
  }

  const handleDeleteOcorrencia = async () => {
    if (!deletandoOcorrencia) return
    const ocId = deletandoOcorrencia.id
    try {
      await despesasService.deleteOcorrencia(ocId)
      // Remoção otimista imediata no estado local
      setOcorrencias((prev) => prev.filter((oc) => oc.id !== ocId))
      setOcorrenciasAtrasadas((prev) => prev.filter((oc) => oc.id !== ocId))
      toast({
        title: 'Ocorrência excluída',
        description: 'Apenas a ocorrência selecionada foi removida com sucesso.',
      })
      await loadData()
    } catch (e) {
      toast({
        variant: 'destructive',
        title: 'Erro ao excluir ocorrência',
        description: apiMessage(e),
      })
    } finally {
      setDeletandoOcorrencia(null)
    }
  }

  const handleOpenDesativarCompromisso = (comp: DespesaCompromisso) => {
    setDesativandoCompromisso(comp)
    setExcluirPrevistasAoDesativar(true)
  }

  const handleConfirmDesativarCompromisso = async () => {
    if (!desativandoCompromisso) return
    setIsTogglingAtivo(true)
    try {
      const res = await despesasService.setCompromissoAtivo({
        compromissoId: desativandoCompromisso.id,
        ativo: false,
        excluirPrevistas: excluirPrevistasAoDesativar,
      })
      toast({
        title: 'Compromisso desativado',
        description:
          res.ocorrenciasExcluidas > 0
            ? `Compromisso inativado e ${res.ocorrenciasExcluidas} ocorrência(s) prevista(s) excluída(s).`
            : 'Compromisso desativado com sucesso.',
      })
      await loadData()
    } catch (e) {
      toast({
        variant: 'destructive',
        title: 'Erro ao desativar compromisso',
        description: apiMessage(e),
      })
    } finally {
      setIsTogglingAtivo(false)
      setDesativandoCompromisso(null)
    }
  }

  const handleReativarCompromisso = async (comp: DespesaCompromisso) => {
    setIsTogglingAtivo(true)
    try {
      await despesasService.setCompromissoAtivo({
        compromissoId: comp.id,
        ativo: true,
      })
      toast({
        title: 'Compromisso reativado',
        description: 'Compromisso reativado com sucesso.',
      })
      await loadData()
    } catch (e) {
      toast({
        variant: 'destructive',
        title: 'Erro ao reativar compromisso',
        description: apiMessage(e),
      })
    } finally {
      setIsTogglingAtivo(false)
    }
  }

  // Se a carga inicial falhou (primeira visita/recarga de página inteira sem dados prévios no estado)
  if (!hasLoadedOnce && initialLoadError && !loading) {
    return (
      <div className="flex min-h-[440px] flex-col items-center justify-center rounded-2xl border border-dashed border-primary/40 bg-[#FAF9F6] p-8 text-center shadow-soft">
        <span className="mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-primary/10 text-primary">
          <ServerCrash className="h-7 w-7" />
        </span>
        <h3 className="text-lg font-bold text-foreground">Não foi possível carregar as despesas</h3>
        <p className="mt-2 max-w-md text-sm text-muted-foreground">{initialLoadError}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Seus dados estão protegidos no banco de dados e não foram afetados.
        </p>
        <div className="mt-6 flex items-center gap-3">
          <Button
            onClick={() => {
              setLoading(true)
              handleRetryWithBackoff()
            }}
            disabled={isRetrying}
            className="gap-2 bg-primary hover:bg-primary/90 text-white"
          >
            <RotateCcw className={`h-4 w-4 ${isRetrying ? 'animate-spin' : ''}`} />
            {isRetrying && retryBackoffSec > 0
              ? `Tentando em ${retryBackoffSec}s...`
              : 'Tentar novamente'}
          </Button>
        </div>
      </div>
    )
  }

  if (loading && !hasLoadedOnce) {
    return <LoadingState label="Carregando módulo de despesas e compromissos..." />
  }

  const subpaginasDespesas: MobileSubpageItem[] = [
    {
      to: '/contas',
      label: 'Contas & Cartões',
      description: 'Gestão de contas correntes, cartões e limites',
      icon: CreditCard,
    },
    {
      to: '/despesa-rapida',
      label: '⚡ Despesa Rápida (Sub-app)',
      description: 'Captura ágil com comprovante e foto para triagem',
      icon: Sparkles,
    },
    {
      to: '/pendentes',
      label: 'Triagem de Pendentes',
      description: 'Aprovar lançamentos e comprovantes capturados',
      icon: Clock,
    },
  ]

  return (
    <>
      {/* Menu Vertical de Subpáginas exclusivo Mobile na raiz de despesas */}
      <MobileSubpagesMenu
        titulo="Atalhos de Despesas & Contas"
        descricao="Acesse contas, cartões e registros rápidos:"
        subpaginas={subpaginasDespesas}
      />

      {/* Banner discreto de aviso em falhas de recarga (mantendo os dados existentes em tela) */}
      {bannerError && (
        <div className="mb-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 rounded-xl border border-primary/30 bg-[#FAF9F6] p-3 text-xs shadow-soft text-foreground">
          <div className="flex items-center gap-2.5">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
              <AlertCircle className="h-4 w-4" />
            </span>
            <div>
              <p className="font-bold text-foreground">
                Não foi possível atualizar — seus dados estão seguros.
              </p>
              <p className="text-[11px] text-muted-foreground">{bannerError.message}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 self-end sm:self-auto">
            <Button
              size="sm"
              variant="outline"
              disabled={isRetrying}
              onClick={handleRetryWithBackoff}
              className="h-7 text-xs border-primary/30 hover:bg-primary/10 text-primary gap-1.5"
            >
              <RotateCcw className={`h-3 w-3 ${isRetrying ? 'animate-spin' : ''}`} />
              {isRetrying && retryBackoffSec > 0
                ? `Aguarde ${retryBackoffSec}s`
                : 'Tentar novamente'}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setBannerError(null)}
              className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
              aria-label="Fechar aviso"
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      )}

      <PageHeader
        title="Despesas & Compromissos"
        description={`Controle de boletos, pix recorrentes, assinaturas e cartões no contexto ${activeContext.label}.`}
        action={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleGerarOcorrenciasMes}
              disabled={refreshing}
              title="Sincronizar compromissos deste mês"
            >
              <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${refreshing && 'animate-spin'}`} />
              Sincronizar mês
            </Button>
          </div>
        }
      />

      {/* SITUAÇÃO DOS CARTÕES (fechamento, vencimento, paga) */}
      <div className="mb-6">
        <CartoesSituacaoFaixa
          resumos={resumosCartoes}
          onPagar={abrirPagamentoCartao}
          confirmacao={confirmacaoFatura}
          onFecharConfirmacao={() => setConfirmacaoFatura(null)}
        />
      </div>

      {/* SELETOR DE MÊS / COMPETÊNCIA & RESUMO DOS TOTAIS */}
      <div className="space-y-4">
        <div className="flex flex-col gap-3 rounded-2xl border border-border bg-white p-4 shadow-soft sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
            <div className="flex items-center gap-2">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-primary/10 text-primary">
                <CalendarDays className="h-5 w-5" />
              </span>
              <div>
                <p className="micro-label">Competência de Apuração</p>
                <div className="flex items-center gap-2">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={() => changeMonth(-1)}
                    aria-label="Mês anterior"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <span className="text-base font-extrabold capitalize text-foreground sm:text-lg">
                    {formatCompetenciaDisplay(currentCompetencia)}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={() => changeMonth(1)}
                    aria-label="Próximo mês"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </div>

            {/* Dropdown Data de vencimento vs Data de pagamento */}
            <div className="sm:border-l sm:border-border sm:pl-4">
              <p className="micro-label mb-1">Filtrar competência por</p>
              <Select
                value={filtroDataCompetencia}
                onValueChange={(val) =>
                  handleFiltroDataCompetenciaChange(val as 'vencimento' | 'pagamento')
                }
              >
                <SelectTrigger
                  className="h-8 w-48 text-xs font-semibold border-primary/30 bg-primary/5 text-primary hover:bg-primary/10 transition"
                  title="Defina se as despesas são apuradas pela data de vencimento ou pagamento"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="vencimento">
                    <div className="flex flex-col py-0.5">
                      <span className="font-semibold text-xs text-foreground">
                        Data de vencimento
                      </span>
                      <span className="text-[10px] text-muted-foreground">
                        Padrão: vencimento no mês
                      </span>
                    </div>
                  </SelectItem>
                  <SelectItem value="pagamento">
                    <div className="flex flex-col py-0.5">
                      <span className="font-semibold text-xs text-foreground">
                        Data de pagamento
                      </span>
                      <span className="text-[10px] text-muted-foreground">
                        Pagas no mês + previstas
                      </span>
                    </div>
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-4">
            <div className="rounded-xl border border-border bg-secondary/30 px-3 py-1.5 text-right">
              <p className="micro-label">Total Previsto</p>
              <p className="text-sm font-extrabold tabular-nums text-foreground">
                {formatCurrency(totalPrevistoGeral)}
              </p>
            </div>
            <div className="rounded-xl border border-success/30 bg-success/10 px-3 py-1.5 text-right">
              <p className="micro-label text-success">Total Pago</p>
              <p className="text-sm font-extrabold tabular-nums text-success">
                {formatCurrency(totalPagoGeral)}
              </p>
            </div>
            <div className="rounded-xl border border-primary/30 bg-primary/10 px-3 py-1.5 text-right">
              <p className="micro-label text-primary">A Pagar / Pendente</p>
              <p className="text-sm font-extrabold tabular-nums text-primary">
                {formatCurrency(totalPendenteGeral)}
              </p>
            </div>
            {/* Card Dízimo / Ofertas */}
            <div className="rounded-xl border border-amber-300 bg-amber-500/10 px-3 py-1.5 text-right">
              <p className="micro-label flex items-center justify-end gap-1 text-amber-700">
                <HeartHandshake className="h-3 w-3" /> Dízimos & Ofertas
              </p>
              <p className="text-sm font-extrabold tabular-nums text-amber-800">
                {formatCurrency(totalDizimoOfertas)}
              </p>
            </div>
          </div>
        </div>

        {/* FILTROS E BUSCA */}
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-white p-3 shadow-soft">
          <div className="relative min-w-[200px] flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar despesa ou fornecedor..."
              className="pl-9 h-9 text-xs"
            />
          </div>

          {/* Destino da despesa / Centro de Custo */}
          <Select value={filterTag} onValueChange={setFilterTag}>
            <SelectTrigger className="h-9 w-40 text-xs">
              <SelectValue placeholder="Destino / Centro de Custo" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os Destinos</SelectItem>
              {tags.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Categoria Financeira / Finalidade */}
          <Select value={filterCategoria} onValueChange={setFilterCategoria}>
            <SelectTrigger className="h-9 w-40 text-xs">
              <SelectValue placeholder="Categoria (Finalidade)" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas as Categorias</SelectItem>
              {categorias
                .filter((c) => c.tipo === 'despesa')
                .map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.nome}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>

          {/* Titular da despesa (CPF ou CNPJ) */}
          <Select value={filterTitular} onValueChange={setFilterTitular}>
            <SelectTrigger className="h-9 w-36 text-xs">
              <SelectValue placeholder="Titular" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os Titulares</SelectItem>
              <SelectItem value="cpf">Pessoal / CPF</SelectItem>
              <SelectItem value="cnpj">Empresas / CNPJ</SelectItem>
            </SelectContent>
          </Select>

          {/* Filtro de Seção / Lista Única de Contas */}
          <Select value={filterSecao} onValueChange={setFilterSecao}>
            <SelectTrigger className="h-9 w-48 text-xs">
              <SelectValue placeholder="Todas as Contas" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas as Contas</SelectItem>
              {contas
                .filter((c) => c.ativa)
                .sort((a, b) => {
                  const ordemA = a.ordem ?? 999999
                  const ordemB = b.ordem ?? 999999
                  if (ordemA !== ordemB) return ordemA - ordemB
                  return (a.nome || '').localeCompare(b.nome || '', 'pt-BR', {
                    sensitivity: 'base',
                  })
                })
                .map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.nome}
                  </SelectItem>
                ))}
              <SelectItem value="dinheiro_especie">Pagamentos em Dinheiro (Espécie)</SelectItem>
              <SelectItem value="sem_conta">Sem conta definida</SelectItem>
            </SelectContent>
          </Select>

          {/* Status */}
          <Select value={filterStatus} onValueChange={setFilterStatus}>
            <SelectTrigger className="h-9 w-32 text-xs">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos status</SelectItem>
              <SelectItem value="prevista">Prevista</SelectItem>
              <SelectItem value="paga">Paga</SelectItem>
            </SelectContent>
          </Select>

          {/* Ordenação por Vencimento */}
          <div className="flex items-center gap-1.5 ml-auto">
            <Select value={sortBy} onValueChange={handleSortChange}>
              <SelectTrigger
                className="h-9 w-56 text-xs font-medium border-primary/30 bg-primary/5 text-primary hover:bg-primary/10 transition"
                title="Critério de ordenação da lista"
              >
                <div className="flex items-center gap-1.5 truncate">
                  <ArrowUpDown className="h-3.5 w-3.5 shrink-0 text-primary" />
                  <span className="truncate">
                    {sortBy === 'urgente'
                      ? 'Vencimento: mais urgente primeiro'
                      : 'Vencimento: mais tarde primeiro'}
                  </span>
                </div>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="urgente">
                  <div className="flex flex-col py-0.5">
                    <span className="font-semibold text-xs text-foreground">
                      Vencimento (mais urgente primeiro)
                    </span>
                    <span className="text-[10px] text-muted-foreground">
                      Vencidas e a pagar hoje no topo
                    </span>
                  </div>
                </SelectItem>
                <SelectItem value="recente">
                  <div className="flex flex-col py-0.5">
                    <span className="font-semibold text-xs text-foreground">
                      Vencimento (mais tarde primeiro)
                    </span>
                    <span className="text-[10px] text-muted-foreground">
                      Datas mais distantes no topo
                    </span>
                  </div>
                </SelectItem>
              </SelectContent>
            </Select>

            {(search ||
              filterTag !== 'all' ||
              filterCategoria !== 'all' ||
              filterTitular !== 'all' ||
              filterSecao !== 'all' ||
              filterStatus !== 'all') && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearch('')
                  setFilterTag('all')
                  setFilterCategoria('all')
                  setFilterTitular('all')
                  setFilterSecao('all')
                  setFilterStatus('all')
                }}
                className="h-9 text-xs text-primary"
              >
                <X className="mr-1 h-3.5 w-3.5" /> Limpar filtros
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* PRÓXIMAS DESPESAS (quadro amarelo, N dias guardados no aparelho) */}
      <ProximasDespesasQuadro
        ocorrencias={ocorrenciasProximasFiltradas}
        hoje={realTodayStr}
        dias={diasProximas}
        onDiasChange={(d) => {
          setDiasProximas(d)
          salvarDiasProximas(d)
        }}
        onBaixar={handleOpenBaixa}
      />

      {/* ========================================================
          DESTAQUE: DESPESAS PREVISTAS ATRASADAS (MESES ANTERIORES)
         ======================================================== */}
      {filteredOcorrenciasAtrasadas.length > 0 && (
        <div className="mt-6 rounded-2xl border border-destructive/30 bg-destructive/5 p-4 shadow-soft">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between mb-3">
            <div className="flex items-center gap-2">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-destructive text-white">
                <AlertCircle className="h-4 w-4" />
              </span>
              <div>
                <h3 className="text-base font-extrabold text-destructive flex items-center gap-2">
                  Despesas Atrasadas Pendentes
                  <Badge variant="destructive" className="text-xs">
                    {filteredOcorrenciasAtrasadas.length}{' '}
                    {filteredOcorrenciasAtrasadas.length === 1 ? 'pendência' : 'pendências'}
                  </Badge>
                </h3>
                <p className="text-xs text-muted-foreground">
                  Despesas previstas de competências anteriores que ainda não foram baixadas nem
                  pagas.
                </p>
              </div>
            </div>
            <div className="text-xs font-bold text-destructive">
              Total Atrasado:{' '}
              {formatCurrency(
                filteredOcorrenciasAtrasadas.reduce(
                  (acc, curr) => acc + (curr.valor_previsto || 0),
                  0,
                ),
              )}
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-destructive/20 bg-white">
            <div className="divide-y divide-border">
              {filteredOcorrenciasAtrasadas.map((oc) => {
                const compObj =
                  oc.expand?.compromisso ||
                  (oc.compromisso ? compromissosMap.get(oc.compromisso) : undefined)
                return (
                  <OcorrenciaRow
                    key={oc.id}
                    ocorrencia={oc}
                    isAtrasada
                    compromissoFallback={compObj}
                    onBaixar={() => handleOpenBaixa(oc)}
                    onEstornar={() => setEstornando(oc)}
                    onEditarCompromisso={() => compObj && handleOpenEditarCompromisso(compObj)}
                    onDuplicarCompromisso={() => compObj && handleOpenDuplicarCompromisso(compObj)}
                    onExcluirCompromisso={() => compObj && setDeletandoCompromisso(compObj)}
                    onExcluirOcorrencia={() => setDeletandoOcorrencia(oc)}
                    onDesativarCompromisso={() =>
                      compObj && handleOpenDesativarCompromisso(compObj)
                    }
                    onReativarCompromisso={() => compObj && handleReativarCompromisso(compObj)}
                    onVerCronograma={() => handleOpenCronograma(oc, compObj)}
                    canEdit={can(user?.role, 'writeFinance')}
                  />
                )
              })}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          LISTA ÚNICA DE CONTAS E SEÇÕES RESIDUAIS
         ======================================================== */}
      <div className="mt-8 space-y-8">
        {/* 1. LISTA ÚNICA DE CONTAS (ordem já devolvida pelo agrupador) */}
        {(filterSecao === 'all' ||
          !['dinheiro', 'dinheiro_especie', 'sem_conta'].includes(filterSecao)) && (
          <section className="space-y-6">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-lg font-bold tracking-tight text-foreground sm:text-xl">
                  Contas & Métodos de Pagamento
                </h2>
                <p className="text-xs text-muted-foreground">
                  Todas as contas ativas com seus respectivos métodos de pagamento, cartões de
                  crédito e assinaturas alocadas.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="ghost" asChild>
                  <Link to="/contas">
                    <CreditCard className="mr-1 h-3.5 w-3.5" /> Gerenciar contas
                  </Link>
                </Button>
              </div>
            </div>

            {despesasAgrupadas.contas.filter(
              ({ conta }) => filterSecao === 'all' || conta.id === filterSecao,
            ).length === 0 ? (
              <div className="overflow-hidden rounded-2xl border border-border bg-white p-8 text-center text-sm text-muted-foreground shadow-soft">
                Nenhuma conta possui despesas nesta competência ou filtro selecionado.
              </div>
            ) : (
              <div className="space-y-6">
                {despesasAgrupadas.contas
                  .filter(({ conta }) => filterSecao === 'all' || conta.id === filterSecao)
                  .map(({ conta, totalOcorrencias, ocorrencias: todasOcorrenciasConta, abas }) => {
                    const isExpanded = contaExpanded[conta.id] !== false
                    const aceitaCredito = contaAceitaCredito(conta)

                    // Totais do mês
                    const totalPrevistoMes = abas.reduce(
                      (sumAba, aba) =>
                        sumAba + aba.ocorrencias.reduce((s, o) => s + (o.valor_previsto || 0), 0),
                      0,
                    )
                    const totalPagoMes = abas.reduce(
                      (sumAba, aba) =>
                        sumAba +
                        aba.ocorrencias
                          .filter((o) => o.status === 'paga')
                          .reduce((s, o) => s + (o.valor_pago || o.valor_previsto || 0), 0),
                      0,
                    )

                    // Dados do ciclo de fatura para a competência visualizada
                    const cicloFatura = aceitaCredito
                      ? calcularFaturaCartao(conta, `${currentCompetencia}-01`)
                      : null

                    // Itens de crédito da fatura do mês atual da conta (itens na aba crédito)
                    const ocorrenciasCredito =
                      abas.find((a) => a.tipo === 'credito')?.ocorrencias || []
                    const totalCreditoFatura = ocorrenciasCredito.reduce(
                      (s, o) => s + (o.valor_previsto || 0),
                      0,
                    )
                    const totalCreditoPago = ocorrenciasCredito
                      .filter((o) => o.status === 'paga')
                      .reduce((s, o) => s + (o.valor_pago || o.valor_previsto || 0), 0)

                    // Lançamentos de pagamento de fatura associados a esta conta de cartão
                    const pagamentosCartaoConta = pagamentosFatura.filter(
                      (p) =>
                        p.cartao_fatura_conta === conta.id || (p as any).cartao_conta === conta.id,
                    )

                    const ocorrenciasFaturaItens =
                      ocorrenciasCredito.length > 0 ? ocorrenciasCredito : todasOcorrenciasConta

                    const totalBrutoFatura =
                      totalCreditoFatura > 0 ? totalCreditoFatura : totalPrevistoMes

                    const estadoCicloFaturaCalc: EstadoCicloFatura | null =
                      aceitaCredito && cicloFatura && conta.dia_fechamento
                        ? calcularEstadoCicloFatura({
                            totalFatura: totalBrutoFatura,
                            ocorrencias: ocorrenciasFaturaItens,
                            pagamentos: pagamentosCartaoConta,
                          })
                        : null

                    const faturaGroupRow: FaturaCartaoGroup | null =
                      aceitaCredito && cicloFatura && conta.dia_fechamento
                        ? {
                            id: `${conta.id}_${currentCompetencia}`,
                            conta,
                            competencia: currentCompetencia,
                            dataFechamento: cicloFatura.dataFechamento,
                            dataVencimento: cicloFatura.dataVencimento,
                            totalFatura: totalBrutoFatura,
                            paga: estadoCicloFaturaCalc
                              ? estadoCicloFaturaCalc.status === 'pago'
                              : totalBrutoFatura > 0 &&
                                (totalCreditoPago >= totalCreditoFatura ||
                                  totalPagoMes >= totalPrevistoMes),
                            estadoCiclo: estadoCicloFaturaCalc || undefined,
                            itens: itensFaturaDasOcorrencias(
                              ocorrenciasFaturaItens,
                              conta.id,
                              currentCompetencia,
                            ),
                          }
                        : null

                    // Abas com ocorrências
                    const abasComDespesas = abas.filter((aba) => aba.ocorrencias.length > 0)
                    const defaultTab = abasComDespesas[0]?.tipo || abas[0]?.tipo || 'credito'
                    const hasMultipleTabs = abas.length > 1

                    // Renderizador da lista de ocorrências por aba
                    const renderOcorrenciasConta = (
                      list: DespesaOcorrencia[],
                      tipoAba?: ContaTipoPagamento,
                    ) => {
                      if (list.length === 0) {
                        const tipoLabel = tipoAba
                          ? CONTA_TIPO_PAGAMENTO_LABELS[tipoAba] || tipoAba
                          : 'esta conta'
                        return (
                          <div className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                            Nenhum pagamento via {tipoLabel} cadastrado nesta conta para{' '}
                            {formatCompetenciaDisplay(currentCompetencia)}.
                          </div>
                        )
                      }

                      return (
                        <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-white shadow-2xs">
                          {list.map((oc) => {
                            const compObj =
                              oc.expand?.compromisso ||
                              (oc.compromisso ? compromissosMap.get(oc.compromisso) : undefined)
                            return (
                              <OcorrenciaRow
                                key={oc.id}
                                ocorrencia={oc}
                                isModoPagamento={filtroDataCompetencia === 'pagamento'}
                                compromissoFallback={compObj}
                                onBaixar={() => handleOpenBaixa(oc)}
                                onEstornar={() => setEstornando(oc)}
                                onEditarCompromisso={() =>
                                  compObj && handleOpenEditarCompromisso(compObj)
                                }
                                onDuplicarCompromisso={() =>
                                  compObj && handleOpenDuplicarCompromisso(compObj)
                                }
                                onExcluirCompromisso={() =>
                                  compObj && setDeletandoCompromisso(compObj)
                                }
                                onExcluirOcorrencia={() => setDeletandoOcorrencia(oc)}
                                onDesativarCompromisso={() =>
                                  compObj && handleOpenDesativarCompromisso(compObj)
                                }
                                onReativarCompromisso={() =>
                                  compObj && handleReativarCompromisso(compObj)
                                }
                                onVerCronograma={() => handleOpenCronograma(oc, compObj)}
                                canEdit={can(user?.role, 'writeFinance')}
                              />
                            )
                          })}
                        </div>
                      )
                    }

                    return (
                      <div
                        key={conta.id}
                        className="overflow-hidden rounded-2xl border border-border bg-white shadow-soft transition-all"
                      >
                        <header
                          className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-secondary/25 p-4 sm:p-5 cursor-pointer hover:bg-secondary/35 transition"
                          onClick={() =>
                            setContaExpanded((prev) => ({
                              ...prev,
                              [conta.id]: prev[conta.id] === undefined ? false : !prev[conta.id],
                            }))
                          }
                        >
                          {/* Cabeçalho da Conta */}
                          <div className="flex items-center gap-3 min-w-0">
                            <button
                              type="button"
                              className="grid h-8 w-8 place-items-center rounded-lg bg-white border border-border text-muted-foreground hover:text-foreground shrink-0 shadow-xs"
                              onClick={(e) => {
                                e.stopPropagation()
                                setContaExpanded((prev) => ({
                                  ...prev,
                                  [conta.id]:
                                    prev[conta.id] === undefined ? false : !prev[conta.id],
                                }))
                              }}
                              title={isExpanded ? 'Recolher conta' : 'Expandir conta'}
                            >
                              {isExpanded ? (
                                <ChevronDown className="h-4 w-4" />
                              ) : (
                                <ChevronRight className="h-4 w-4" />
                              )}
                            </button>

                            <span
                              className="grid h-11 w-11 place-items-center rounded-xl text-white shadow-xs shrink-0"
                              style={{ background: conta.cor || '#1E40AF' }}
                            >
                              {aceitaCredito ? (
                                <CreditCard className="h-6 w-6" />
                              ) : (
                                <Building2 className="h-6 w-6" />
                              )}
                            </span>

                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="text-base font-extrabold text-foreground sm:text-lg truncate">
                                  {conta.nome}
                                </h3>
                                {conta.bandeira && (
                                  <Badge variant="outline" className="font-semibold text-[10px]">
                                    {conta.bandeira}
                                  </Badge>
                                )}
                                {conta.natureza && (
                                  <Badge
                                    variant="outline"
                                    className="text-[10px] uppercase font-semibold py-0 px-1.5 h-4 text-muted-foreground"
                                  >
                                    {conta.natureza === 'fisica'
                                      ? 'Pessoa Física'
                                      : 'Pessoa Jurídica'}
                                  </Badge>
                                )}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                                <span className="font-medium text-foreground">
                                  {totalOcorrencias}{' '}
                                  {totalOcorrencias === 1 ? 'lançamento' : 'lançamentos'} no mês
                                </span>
                                {aceitaCredito && (
                                  <>
                                    <span>•</span>
                                    <span>
                                      Fecha dia <strong>{conta.dia_fechamento || 10}</strong> ·
                                      Vence dia <strong>{conta.dia_vencimento || 20}</strong>{' '}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Valores e Ações */}
                          <div
                            className="flex flex-wrap items-center gap-3 ml-auto"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {/* Indicadores financeiros */}
                            <div className="rounded-xl border border-border bg-white px-3 py-1.5 text-right">
                              <p className="micro-label uppercase">
                                Total Previsto (Todos os Meios)
                              </p>
                              <p className="text-sm font-extrabold tabular-nums text-foreground">
                                {formatCurrency(totalPrevistoMes)}
                              </p>
                              {(() => {
                                const breakdownPrevisto = abas
                                  .map((aba) => {
                                    const tot = aba.ocorrencias.reduce(
                                      (s, o) => s + (o.valor_previsto || 0),
                                      0,
                                    )
                                    const label = CONTA_TIPO_PAGAMENTO_LABELS[aba.tipo] || aba.tipo
                                    return { tipo: aba.tipo, label, total: tot }
                                  })
                                  .filter((item) => item.total > 0)

                                if (breakdownPrevisto.length === 0) return null

                                return (
                                  <p className="text-[10px] text-muted-foreground mt-0.5">
                                    {breakdownPrevisto
                                      .map((b) => `${b.label} ${formatCurrency(b.total)}`)
                                      .join(' · ')}
                                  </p>
                                )
                              })()}
                            </div>

                            {totalPagoMes > 0 && (
                              <div className="rounded-xl border border-success/30 bg-success/10 px-3 py-1.5 text-right">
                                <p className="micro-label text-success uppercase">
                                  Total Pago (Todos os Meios)
                                </p>
                                <p className="text-xs font-bold tabular-nums text-success">
                                  {formatCurrency(totalPagoMes)}
                                </p>
                                {pagamentosCartaoConta.length > 0 && (
                                  <p className="text-[10px] text-muted-foreground mt-0.5">
                                    Inclui {pagamentosCartaoConta.length}{' '}
                                    {pagamentosCartaoConta.length === 1
                                      ? 'pagamento'
                                      : 'pagamentos'}{' '}
                                    de fatura
                                  </p>
                                )}
                              </div>
                            )}

                            {/* Botão de pagamento de fatura para contas que aceitam crédito (Modo Completo / Parcial) */}
                            {aceitaCredito &&
                              faturaGroupRow &&
                              (() => {
                                const est = faturaGroupRow.estadoCiclo
                                const isPago = est?.status === 'pago' || faturaGroupRow.paga
                                const isParcial = est?.status === 'parcialmente_pago'

                                if (isPago) {
                                  return (
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      disabled
                                      className="h-8 gap-1.5 text-xs border-emerald-300 bg-emerald-50 text-emerald-700 opacity-90 cursor-not-allowed"
                                      title={
                                        est?.dataUltimoPagamento
                                          ? `Fatura já quitada em ${formatDate(est.dataUltimoPagamento)}`
                                          : 'Fatura já quitada para este ciclo'
                                      }
                                    >
                                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                                      <span>
                                        Fatura Paga
                                        {est?.dataUltimoPagamento
                                          ? ` (${formatDate(est.dataUltimoPagamento)})`
                                          : ''}
                                      </span>
                                    </Button>
                                  )
                                }

                                return (
                                  <PermissionButton
                                    size="sm"
                                    variant="default"
                                    allowed={can(user?.role, 'writeFinance')}
                                    onClick={() => {
                                      setFaturaToPay(faturaGroupRow)
                                      setModoPagamentoFatura('pagamento_completo')
                                      setPayFaturaOpen(true)
                                    }}
                                    className="h-8 gap-1 text-xs bg-primary hover:bg-primary/90 text-white"
                                  >
                                    <Receipt className="h-3.5 w-3.5" />
                                    {isParcial && est
                                      ? `Pagar restante da fatura (${formatCurrency(est.valorRestante)})`
                                      : 'Gerar pagamento da fatura'}
                                  </PermissionButton>
                                )
                              })()}

                            {/* Botão de ordenação Compra: mais recentes / mais antigas no CABEÇALHO do card da conta */}
                            {aceitaCredito && ocorrenciasCredito.length > 0 && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-8 text-xs font-semibold px-2.5 gap-1.5 border-primary/30 bg-white hover:bg-primary/5 text-foreground shadow-2xs cursor-pointer shrink-0"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  handleToggleOrdemCompraCredito()
                                }}
                                title="Alternar ordenação das compras do ciclo de crédito (mais recentes ou mais antigas)"
                              >
                                <ArrowUpDown className="h-3 w-3 text-primary shrink-0" />
                                <span>
                                  {ordemCompraCredito === 'recente'
                                    ? 'Compra: mais recentes'
                                    : 'Compra: mais antigas'}
                                </span>
                              </Button>
                            )}

                            {/* Botão + Adicionar nesta conta (em TODAS as contas ativas) */}
                            <PermissionButton
                              size="sm"
                              variant="outline"
                              allowed={can(user?.role, 'writeFinance')}
                              onClick={() => {
                                const primeiroMetodo = metodosPagamento.find(
                                  (m) =>
                                    m.conta_padrao === conta.id ||
                                    (aceitaCredito && m.tipo === 'cartao'),
                                )
                                handleOpenNovoCompromisso(
                                  aceitaCredito ? 'cartoes_credito' : 'contas_mensais_pix_boleto',
                                  {
                                    contaId: conta.id,
                                    metodoId: primeiroMetodo?.id,
                                  },
                                )
                              }}
                              className="h-8 gap-1 text-xs"
                            >
                              <Plus className="h-3 w-3" /> Adicionar nesta conta
                            </PermissionButton>
                          </div>
                        </header>

                        {/* Conteúdo expandido da conta */}
                        {isExpanded && (
                          <div className="p-4 sm:p-5">
                            {/* Se a conta aceita crédito: exibir aviso do ciclo, vencimento e estado de liquidação */}
                            {aceitaCredito &&
                              (() => {
                                const est = faturaGroupRow?.estadoCiclo
                                const isPago = est?.status === 'pago' || faturaGroupRow?.paga
                                const isParcial = est?.status === 'parcialmente_pago'
                                const diaFechamento = conta.dia_fechamento || 10
                                const diaVencimento = conta.dia_vencimento || 20

                                return (
                                  <div
                                    className={`mb-4 flex flex-col gap-3 rounded-xl border p-4 text-xs transition shadow-2xs ${
                                      isPago
                                        ? 'border-emerald-300 bg-emerald-50/70 text-emerald-950'
                                        : isParcial
                                          ? 'border-amber-300 bg-amber-50/70 text-amber-950'
                                          : 'border-primary/20 bg-primary/5 text-foreground'
                                    }`}
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/40 pb-2.5">
                                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                        <span className="font-extrabold uppercase tracking-wide text-foreground flex items-center gap-1.5 text-xs">
                                          <CreditCard className="h-4 w-4 text-primary shrink-0" />
                                          Fatura de Crédito (ciclo {currentCompetencia})
                                        </span>
                                        {conta.bandeira && (
                                          <Badge
                                            variant="outline"
                                            className="text-[10px] font-semibold py-0 px-1.5"
                                          >
                                            {conta.bandeira}
                                          </Badge>
                                        )}
                                      </div>

                                      <div className="flex flex-wrap items-center gap-2">
                                        {/* Botão de ordenação Compra: mais recentes / mais antigas garantido e destacado */}
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          className="h-7 text-xs font-semibold px-2.5 gap-1.5 border-primary/30 bg-white hover:bg-primary/5 text-foreground shadow-2xs cursor-pointer shrink-0"
                                          onClick={(e) => {
                                            e.stopPropagation()
                                            handleToggleOrdemCompraCredito()
                                          }}
                                          title="Alternar ordenação das compras do ciclo de crédito (mais recentes ou mais antigas)"
                                        >
                                          <ArrowUpDown className="h-3 w-3 text-primary shrink-0" />
                                          <span>
                                            {ordemCompraCredito === 'recente'
                                              ? 'Compra: mais recentes'
                                              : 'Compra: mais antigas'}
                                          </span>
                                        </Button>

                                        {isPago ? (
                                          <Badge
                                            variant="outline"
                                            className="border-emerald-400 bg-emerald-100 text-emerald-800 font-bold flex items-center gap-1 text-[11px] py-0.5"
                                          >
                                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                                            {est?.dataUltimoPagamento
                                              ? `Fatura quitada em ${formatDate(est.dataUltimoPagamento)}`
                                              : 'Fatura quitada'}
                                          </Badge>
                                        ) : isParcial && est ? (
                                          <Badge
                                            variant="outline"
                                            className="border-amber-400 bg-amber-100 text-amber-900 font-bold text-[11px] py-0.5"
                                          >
                                            Pago {formatCurrency(est.totalPago)} de{' '}
                                            {formatCurrency(est.totalFatura)} • Restante{' '}
                                            {formatCurrency(est.valorRestante)}
                                          </Badge>
                                        ) : (
                                          <Badge
                                            variant="outline"
                                            className="border-primary/30 bg-primary/10 text-primary font-bold text-[11px] py-0.5"
                                          >
                                            Em aberto
                                          </Badge>
                                        )}

                                        {faturaGroupRow &&
                                          (isPago ? (
                                            <Button
                                              size="sm"
                                              variant="ghost"
                                              disabled
                                              className="h-7 text-xs font-semibold text-emerald-800 p-0 cursor-not-allowed opacity-80"
                                              title="Fatura já quitada para este ciclo"
                                            >
                                              <CheckCircle2 className="mr-1 h-3.5 w-3.5 text-emerald-600" />{' '}
                                              Ciclo liquidado
                                            </Button>
                                          ) : (
                                            <Button
                                              size="sm"
                                              variant="ghost"
                                              className="h-7 text-xs font-bold text-primary hover:text-primary/80 p-0"
                                              onClick={() => {
                                                setFaturaToPay(faturaGroupRow)
                                                setModoPagamentoFatura('quitar_ciclo')
                                                setPayFaturaOpen(true)
                                              }}
                                            >
                                              <Receipt className="mr-1 h-3.5 w-3.5" />
                                              {isParcial && est
                                                ? `Quitar restante (${formatCurrency(est.valorRestante)})`
                                                : 'Quitar ciclo atual'}
                                            </Button>
                                          ))}
                                      </div>
                                    </div>

                                    {/* Métricas do Ciclo: Total, Pago, Restante e Vencimento */}
                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                                      <div className="rounded-lg border border-border/50 bg-white/80 p-2 text-left">
                                        <p className="text-[10px] font-semibold text-muted-foreground uppercase">
                                          Total do Ciclo
                                        </p>
                                        <p className="text-sm font-extrabold tabular-nums text-foreground">
                                          {formatCurrency(est?.totalFatura ?? totalCreditoFatura)}
                                        </p>
                                      </div>

                                      <div className="rounded-lg border border-border/50 bg-white/80 p-2 text-left">
                                        <p className="text-[10px] font-semibold text-muted-foreground uppercase">
                                          Total Pago
                                        </p>
                                        <p className="text-sm font-extrabold tabular-nums text-success">
                                          {formatCurrency(est?.totalPago ?? 0)}
                                        </p>
                                      </div>

                                      <div className="rounded-lg border border-border/50 bg-white/80 p-2 text-left">
                                        <p className="text-[10px] font-semibold text-muted-foreground uppercase">
                                          Valor Restante
                                        </p>
                                        <p
                                          className={`text-sm font-extrabold tabular-nums ${
                                            (est?.valorRestante ?? 0) > 0
                                              ? 'text-primary'
                                              : 'text-muted-foreground'
                                          }`}
                                        >
                                          {formatCurrency(est?.valorRestante ?? 0)}
                                        </p>
                                      </div>

                                      <div className="rounded-lg border border-border/50 bg-white/80 p-2 text-left">
                                        <p className="text-[10px] font-semibold text-muted-foreground uppercase flex items-center gap-1">
                                          <Calendar className="h-3 w-3 text-primary" /> Vencimento
                                        </p>
                                        <p className="text-sm font-extrabold text-foreground">
                                          Dia {diaVencimento}
                                        </p>
                                      </div>
                                    </div>

                                    {/* Barra de progresso da fatura com detalhes do ciclo e pagamentos */}
                                    <div className="space-y-1.5 pt-0.5">
                                      <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                                        <span className="font-semibold text-foreground">
                                          Fatura de crédito — ciclo fecha dia {diaFechamento} ·
                                          vence dia {diaVencimento}
                                        </span>
                                        <span className="text-muted-foreground text-[10px]">
                                          Progresso:{' '}
                                          <strong className="text-foreground">
                                            {est?.percentualPago ?? 0}%
                                          </strong>{' '}
                                          quitado
                                        </span>
                                      </div>

                                      <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
                                        <div
                                          className="h-full bg-primary transition-all duration-300"
                                          style={{
                                            width: `${Math.min(100, Math.max(0, est?.percentualPago ?? 0))}%`,
                                          }}
                                        />
                                      </div>

                                      {est && est.pagamentosCount > 0 && (
                                        <p className="text-[10px] text-muted-foreground">
                                          {est.pagamentosCount}{' '}
                                          {est.pagamentosCount === 1 ? 'pagamento' : 'pagamentos'}
                                          {est.dataUltimoPagamento
                                            ? ` · último em ${formatDate(est.dataUltimoPagamento)}`
                                            : ''}
                                        </p>
                                      )}
                                    </div>
                                  </div>
                                )
                              })()}

                            {/* Renderização com Abas (2+ tipos) ou Direta (1 tipo) */}
                            {!hasMultipleTabs ? (
                              (() => {
                                const tipo = abas[0]?.tipo
                                const listaBase = abas[0]?.ocorrencias || todasOcorrenciasConta
                                const listaFinal =
                                  tipo === 'credito'
                                    ? ordenarDespesasCreditoPorCompra(listaBase, ordemCompraCredito)
                                    : listaBase
                                return renderOcorrenciasConta(listaFinal, tipo)
                              })()
                            ) : (
                              <Tabs defaultValue={defaultTab} className="w-full">
                                <TabsList className="mb-4 flex h-auto flex-wrap gap-1 bg-muted/60 p-1">
                                  {abas.map((aba) => {
                                    const ocsAba = aba.ocorrencias
                                    const qtd = ocsAba.length
                                    const totalAba = ocsAba.reduce(
                                      (s, o) => s + (o.valor_previsto || 0),
                                      0,
                                    )
                                    const label = CONTA_TIPO_PAGAMENTO_LABELS[aba.tipo] || aba.tipo

                                    return (
                                      <TabsTrigger
                                        key={aba.tipo}
                                        value={aba.tipo}
                                        className="flex items-center gap-2 px-3 py-1.5 text-xs font-semibold data-[state=active]:bg-white data-[state=active]:shadow-xs"
                                      >
                                        <span>{label}</span>
                                        <Badge
                                          variant={qtd > 0 ? 'secondary' : 'outline'}
                                          className="h-5 px-1.5 text-[10px] font-bold"
                                        >
                                          {qtd}
                                        </Badge>
                                        {qtd > 0 && (
                                          <span className="hidden text-[11px] font-normal text-muted-foreground sm:inline">
                                            ({formatCompactCurrency(totalAba)})
                                          </span>
                                        )}
                                      </TabsTrigger>
                                    )
                                  })}
                                </TabsList>

                                {abas.map((aba) => {
                                  const listaAba =
                                    aba.tipo === 'credito'
                                      ? ordenarDespesasCreditoPorCompra(
                                          aba.ocorrencias,
                                          ordemCompraCredito,
                                        )
                                      : aba.ocorrencias
                                  return (
                                    <TabsContent
                                      key={aba.tipo}
                                      value={aba.tipo}
                                      className="m-0 focus-visible:outline-none"
                                    >
                                      {renderOcorrenciasConta(listaAba, aba.tipo)}
                                    </TabsContent>
                                  )
                                })}
                              </Tabs>
                            )}
                          </div>
                        )}
                      </div>
                    )
                  })}
              </div>
            )}
          </section>
        )}

        {/* 2. PAGAMENTOS EM DINHEIRO (ESPÉCIE) */}
        {(filterSecao === 'all' ||
          filterSecao === 'dinheiro' ||
          filterSecao === 'dinheiro_especie') && (
          <section className="space-y-4">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-lg font-bold tracking-tight text-foreground sm:text-xl">
                  Pagamentos em Dinheiro (Espécie)
                </h2>
                <p className="text-xs text-muted-foreground">
                  Despesas liquidadas ou previstas em moeda física / espécie fora de contas
                  bancárias.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <PermissionButton
                  size="sm"
                  variant="outline"
                  allowed={can(user?.role, 'writeFinance')}
                  onClick={() => {
                    const metodoDinheiro = metodosPagamento.find(
                      (m) =>
                        m.tipo === 'dinheiro' ||
                        m.nome?.toLowerCase().includes('dinheiro') ||
                        m.nome?.toLowerCase().includes('espécie'),
                    )
                    const contaCaixa = contas.find(
                      (c) =>
                        c.tipo === 'caixa' ||
                        c.nome?.toLowerCase().includes('caixa') ||
                        c.nome?.toLowerCase().includes('dinheiro'),
                    )
                    handleOpenNovoCompromisso('contas_mensais_pix_boleto', {
                      metodoId: metodoDinheiro?.id,
                      contaId: contaCaixa?.id,
                    })
                  }}
                >
                  <Plus className="mr-1 h-3.5 w-3.5" /> Adicionar despesa em espécie
                </PermissionButton>
              </div>
            </div>

            <div className="overflow-hidden rounded-2xl border border-emerald-200 bg-white shadow-soft">
              {(() => {
                const totalPrevistoDinheiro = despesasAgrupadas.dinheiro.reduce(
                  (s, o) => s + (o.valor_previsto || 0),
                  0,
                )
                const totalPagoDinheiro = despesasAgrupadas.dinheiro
                  .filter((o) => o.status === 'paga')
                  .reduce((s, o) => s + (o.valor_pago || o.valor_previsto || 0), 0)
                const countDinheiro = despesasAgrupadas.dinheiro.length

                return (
                  <>
                    <header
                      className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-100 bg-emerald-50/60 p-4 sm:p-5 cursor-pointer hover:bg-emerald-50/80 transition"
                      onClick={() => setDinheiroExpanded((prev) => !prev)}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <button
                          type="button"
                          className="grid h-8 w-8 place-items-center rounded-lg bg-white border border-emerald-200 text-emerald-700 hover:text-foreground shrink-0 shadow-xs"
                          onClick={(e) => {
                            e.stopPropagation()
                            setDinheiroExpanded((prev) => !prev)
                          }}
                          title={dinheiroExpanded ? 'Recolher seção' : 'Expandir seção'}
                        >
                          {dinheiroExpanded ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </button>

                        <span className="grid h-11 w-11 place-items-center rounded-xl bg-emerald-600 text-white shadow-xs shrink-0">
                          <Banknote className="h-6 w-6" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-base font-extrabold text-foreground sm:text-lg">
                              Pagamentos em Dinheiro (Espécie)
                            </h3>
                            <Badge
                              variant="outline"
                              className="text-[10px] uppercase font-semibold py-0 px-1.5 h-4 border-emerald-300 text-emerald-800 bg-emerald-100/50"
                            >
                              Moeda Física
                            </Badge>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                            <span className="font-medium text-foreground">
                              {countDinheiro} {countDinheiro === 1 ? 'lançamento' : 'lançamentos'}{' '}
                              no mês
                            </span>
                            <span>•</span>
                            <span>Despesas liquidadas ou previstas em moeda física</span>
                          </div>
                        </div>
                      </div>

                      <div
                        className="flex flex-wrap items-center gap-3 ml-auto"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="rounded-xl border border-emerald-200 bg-white px-3 py-1 text-right">
                          <p className="micro-label">Total Previsto</p>
                          <p className="text-sm font-extrabold tabular-nums text-foreground">
                            {formatCurrency(totalPrevistoDinheiro)}
                          </p>
                        </div>
                        {totalPagoDinheiro > 0 && (
                          <div className="rounded-xl border border-success/30 bg-success/10 px-3 py-1 text-right">
                            <p className="micro-label text-success">Total Baixado</p>
                            <p className="text-xs font-bold tabular-nums text-success">
                              {formatCurrency(totalPagoDinheiro)}
                            </p>
                          </div>
                        )}
                        <PermissionButton
                          size="sm"
                          variant="outline"
                          allowed={can(user?.role, 'writeFinance')}
                          onClick={() => {
                            const metodoDinheiro = metodosPagamento.find(
                              (m) =>
                                m.tipo === 'dinheiro' ||
                                m.nome?.toLowerCase().includes('dinheiro') ||
                                m.nome?.toLowerCase().includes('espécie'),
                            )
                            const contaCaixa = contas.find(
                              (c) =>
                                c.tipo === 'caixa' ||
                                c.nome?.toLowerCase().includes('caixa') ||
                                c.nome?.toLowerCase().includes('dinheiro'),
                            )
                            handleOpenNovoCompromisso('contas_mensais_pix_boleto', {
                              metodoId: metodoDinheiro?.id,
                              contaId: contaCaixa?.id,
                            })
                          }}
                          className="h-8 gap-1 text-xs"
                        >
                          <Plus className="h-3 w-3" /> Adicionar despesa em espécie
                        </PermissionButton>
                      </div>
                    </header>

                    {dinheiroExpanded && (
                      <>
                        {despesasAgrupadas.dinheiro.length === 0 ? (
                          <div className="p-8 text-center text-xs text-muted-foreground">
                            Nenhuma despesa em espécie (dinheiro físico) cadastrada nesta
                            competência.
                          </div>
                        ) : (
                          <div className="divide-y divide-border">
                            {despesasAgrupadas.dinheiro.map((oc) => {
                              const compObj =
                                oc.expand?.compromisso ||
                                (oc.compromisso ? compromissosMap.get(oc.compromisso) : undefined)
                              return (
                                <OcorrenciaRow
                                  key={oc.id}
                                  ocorrencia={oc}
                                  isModoPagamento={filtroDataCompetencia === 'pagamento'}
                                  compromissoFallback={compObj}
                                  onBaixar={() => handleOpenBaixa(oc)}
                                  onEstornar={() => setEstornando(oc)}
                                  onEditarCompromisso={() =>
                                    compObj && handleOpenEditarCompromisso(compObj)
                                  }
                                  onDuplicarCompromisso={() =>
                                    compObj && handleOpenDuplicarCompromisso(compObj)
                                  }
                                  onExcluirCompromisso={() =>
                                    compObj && setDeletandoCompromisso(compObj)
                                  }
                                  onExcluirOcorrencia={() => setDeletandoOcorrencia(oc)}
                                  onDesativarCompromisso={() =>
                                    compObj && handleOpenDesativarCompromisso(compObj)
                                  }
                                  onReativarCompromisso={() =>
                                    compObj && handleReativarCompromisso(compObj)
                                  }
                                  onVerCronograma={() => handleOpenCronograma(oc, compObj)}
                                  canEdit={can(user?.role, 'writeFinance')}
                                />
                              )
                            })}
                          </div>
                        )}
                      </>
                    )}
                  </>
                )
              })()}
            </div>
          </section>
        )}

        {/* 3. SEM CONTA DEFINIDA (só exibe se houver itens) */}
        {(filterSecao === 'all' || filterSecao === 'sem_conta') &&
          despesasAgrupadas.semConta.length > 0 && (
            <section className="space-y-4">
              <div className="overflow-hidden rounded-2xl border border-amber-300 bg-white shadow-soft">
                <header className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-200 bg-amber-50/70 p-4 sm:p-5">
                  <div className="flex items-center gap-3">
                    <span className="grid h-10 w-10 place-items-center rounded-xl bg-amber-500 text-white shadow-xs">
                      <HelpCircle className="h-5 w-5" />
                    </span>
                    <div>
                      <h3 className="text-base font-extrabold text-foreground">
                        Sem Conta Definida ({despesasAgrupadas.semConta.length})
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        Despesas sem conta bancária associada ou cuja conta vinculada foi
                        arquivada/removida
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="rounded-xl border border-amber-200 bg-white px-3 py-1 text-right">
                      <p className="micro-label">Total</p>
                      <p className="text-sm font-extrabold tabular-nums text-foreground">
                        {formatCurrency(
                          despesasAgrupadas.semConta.reduce(
                            (s, o) => s + (o.valor_previsto || 0),
                            0,
                          ),
                        )}
                      </p>
                    </div>
                  </div>
                </header>
                <div className="divide-y divide-border">
                  {despesasAgrupadas.semConta.map((oc) => {
                    const compObj =
                      oc.expand?.compromisso ||
                      (oc.compromisso ? compromissosMap.get(oc.compromisso) : undefined)
                    return (
                      <OcorrenciaRow
                        key={oc.id}
                        ocorrencia={oc}
                        isModoPagamento={filtroDataCompetencia === 'pagamento'}
                        compromissoFallback={compObj}
                        onBaixar={() => handleOpenBaixa(oc)}
                        onEstornar={() => setEstornando(oc)}
                        onEditarCompromisso={() => compObj && handleOpenEditarCompromisso(compObj)}
                        onDuplicarCompromisso={() =>
                          compObj && handleOpenDuplicarCompromisso(compObj)
                        }
                        onExcluirCompromisso={() => compObj && setDeletandoCompromisso(compObj)}
                        onExcluirOcorrencia={() => setDeletandoOcorrencia(oc)}
                        onDesativarCompromisso={() =>
                          compObj && handleOpenDesativarCompromisso(compObj)
                        }
                        onReativarCompromisso={() => compObj && handleReativarCompromisso(compObj)}
                        onVerCronograma={() => handleOpenCronograma(oc, compObj)}
                        canEdit={can(user?.role, 'writeFinance')}
                      />
                    )
                  })}
                </div>
              </div>
            </section>
          )}
      </div>

      {/* MODAIS */}
      {/* Modal Cronograma de Parcelas */}
      <CronogramaParcelasDialog
        open={cronogramaModalOpen}
        onOpenChange={setCronogramaModalOpen}
        compromisso={cronogramaCompromisso}
        conta={cronogramaConta}
        ocorrenciaContexto={cronogramaOcorrencia}
      />

      <BaixaOcorrenciaDialog
        open={baixaModal}
        onOpenChange={setBaixaModal}
        ocorrencia={ocorrenciaParaBaixar}
        compromisso={compromissoParaBaixar}
        contas={contas}
        onSuccess={loadData}
      />

      {/* Diálogo de Pagamento de Fatura de Cartão */}
      <PagarFaturaDialog
        open={payFaturaOpen}
        onOpenChange={(open) => {
          setPayFaturaOpen(open)
          if (!open) {
            setFaturaToPay(null)
          }
        }}
        fatura={faturaToPay}
        contas={contas}
        categorias={categorias}
        modo={modoPagamentoFatura}
        onSuccess={(info) => {
          if (info && faturaToPay) {
            setConfirmacaoFatura({
              cartaoNome: faturaToPay.conta.nome,
              mes: nomeMesCompetencia(faturaToPay.competencia),
              valor: info.valor,
              contaPagadoraNome:
                contasPorId.get(info.contaPagadoraId)?.nome || 'conta pagadora',
              data: info.data,
              parcial: info.parcial,
              restante: info.restante,
            })
            window.scrollTo({ top: 0, behavior: 'smooth' })
          }
          loadData()
          carregarResumoCartoes()
          setFaturaToPay(null)
        }}
      />

      <DespesaCompromissoDialog
        open={compromissoModal}
        onOpenChange={(open) => {
          setCompromissoModal(open)
          if (!open) {
            setIsDuplicandoCompromisso(false)
          }
        }}
        compromisso={compromissoEditando}
        isDuplicating={isDuplicandoCompromisso}
        categorias={categorias}
        tags={tags}
        tiposDespesa={tiposDespesa}
        metodosPagamento={metodosPagamento}
        tiposDizimo={tiposDizimo}
        contas={contas}
        pessoas={pessoas}
        empresas={empresas}
        defaultSecao={defaultSecaoCompromisso}
        defaultContaId={defaultContaCompromissoId}
        defaultMetodoId={defaultMetodoCompromissoId}
        onSuccess={loadData}
      />

      {/* Confirmar Estorno */}
      <AlertDialog open={!!estornando} onOpenChange={(o) => !o && setEstornando(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Desfazer baixa de pagamento?</AlertDialogTitle>
            <AlertDialogDescription>
              A despesa voltará para o status "prevista" e o lançamento gerado no saldo financeiro
              será estornado.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction className="bg-primary hover:bg-primary/90" onClick={handleEstornar}>
              Confirmar estorno
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirmar Exclusão da Ocorrência Individual */}
      <AlertDialog
        open={!!deletandoOcorrencia}
        onOpenChange={(o) => !o && setDeletandoOcorrencia(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deletandoOcorrencia?.isAtrasada ||
              deletandoOcorrencia?.competencia < currentCompetencia
                ? 'Excluir pendência atrasada?'
                : 'Excluir ocorrência desta competência?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              Tem certeza que deseja excluir esta ocorrência de{' '}
              <strong>{deletandoOcorrencia?.competencia}</strong> do compromisso "
              {deletandoOcorrencia?.expand?.compromisso?.descricao ||
                deletandoOcorrencia?.observacoes ||
                'Despesa'}
              "?
              <br />
              <br />
              <span className="text-foreground font-medium">
                O compromisso continuará ativo e nenhuma outra ocorrência (nem as pagas, nem as
                futuras) será afetada.
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive hover:bg-destructive/90"
              onClick={handleDeleteOcorrencia}
            >
              Excluir ocorrência
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirmar Desativação do Compromisso */}
      <AlertDialog
        open={!!desativandoCompromisso}
        onOpenChange={(o) => !o && setDesativandoCompromisso(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Desativar compromisso?</AlertDialogTitle>
            <AlertDialogDescription className="space-y-3 text-left">
              <span>
                Tem certeza que deseja desativar o compromisso "
                <strong>{desativandoCompromisso?.descricao}</strong>"?
              </span>
              <br />
              <br />
              <span>
                O compromisso deixará de gerar novas ocorrências nos próximos meses. Ocorrências{' '}
                <strong>PAGAS</strong> permanecem intactas no histórico.
              </span>
              <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-border bg-secondary/30 p-3">
                <Checkbox
                  id="chk-excluir-previstas"
                  checked={excluirPrevistasAoDesativar}
                  onCheckedChange={(checked) => setExcluirPrevistasAoDesativar(checked === true)}
                  className="mt-0.5"
                />
                <label
                  htmlFor="chk-excluir-previstas"
                  className="text-xs font-medium text-foreground cursor-pointer leading-tight select-none"
                >
                  Também excluir as ocorrências previstas futuras
                  <span className="block text-[11px] text-muted-foreground font-normal mt-0.5">
                    Remove ocorrências não pagas já geradas deste compromisso.
                  </span>
                </label>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isTogglingAtivo}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-primary hover:bg-primary/90 text-white"
              onClick={handleConfirmDesativarCompromisso}
              disabled={isTogglingAtivo}
            >
              {isTogglingAtivo ? 'Desativando...' : 'Desativar compromisso'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirmar Exclusão do Compromisso Todo */}
      <AlertDialog
        open={!!deletandoCompromisso}
        onOpenChange={(o) => !o && setDeletandoCompromisso(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir compromisso recorrente?</AlertDialogTitle>
            <AlertDialogDescription>
              Isso excluirá o compromisso inteiro "{deletandoCompromisso?.descricao}" e suas
              ocorrências vinculadas.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive hover:bg-destructive/90"
              onClick={handleDeleteCompromisso}
            >
              Excluir compromisso
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

/**
 * Linha de exibição da ocorrência com colunas fiéis à planilha
 */
interface OcorrenciaRowProps {
  ocorrencia: DespesaOcorrencia
  isAtrasada?: boolean
  isModoPagamento?: boolean
  compromissoFallback?: DespesaCompromisso
  onBaixar: () => void
  onEstornar: () => void
  onEditarCompromisso: () => void
  onDuplicarCompromisso?: () => void
  onExcluirCompromisso: () => void
  onExcluirOcorrencia?: () => void
  onDesativarCompromisso?: () => void
  onReativarCompromisso?: () => void
  onVerCronograma?: () => void
  canEdit: boolean
}

function OcorrenciaRow({
  ocorrencia,
  isAtrasada = false,
  isModoPagamento = false,
  compromissoFallback,
  onBaixar,
  onEstornar,
  onEditarCompromisso,
  onDuplicarCompromisso,
  onExcluirCompromisso,
  onExcluirOcorrencia,
  onDesativarCompromisso,
  onReativarCompromisso,
  onVerCronograma,
  canEdit,
}: OcorrenciaRowProps) {
  const comp = ocorrencia.expand?.compromisso || compromissoFallback
  const isPaga = ocorrencia.status === 'paga'

  const tag = comp?.expand?.tag // Destino da despesa / Centro de custo
  const categoria = comp?.expand?.categoria // Finalidade
  const metodoPag = comp?.expand?.metodo_pagamento
  const metodoPagNome =
    extrairNomeMetodoPagamento(ocorrencia) ||
    metodoPag?.nome ||
    comp?.expand?.metodo_pagamento?.nome
  const badgeDizimo = formatarBadgeDizimoDespesa(ocorrencia)
  const contaPag = ocorrencia.expand?.conta || comp?.expand?.conta_padrao

  // Ocorrência só é considerada em atraso se NÃO estiver paga e a data de vencimento for anterior à data REAL de hoje
  const todayStr = getLocalDateStr()
  const dueStr = ocorrencia.data_vencimento ? ocorrencia.data_vencimento.slice(0, 10) : ''
  const isRealmenteAtrasada = !isPaga && dueStr !== '' && dueStr < todayStr
  const metodoEhCredito = isMetodoCredito(metodoPag)
  const isCartao =
    (contaPag?.tipo === 'cartao' || ocorrencia.secao === 'cartoes_credito') && metodoEhCredito

  // Badge do ciclo da fatura do cartão (apenas para despesas em método Crédito)
  // O selo deve SEMPRE refletir a fatura da própria ocorrência clicada / exibida na linha
  // (competência da parcela + vencimento dela), e não recalcular a partir da data_inicio do compromisso.
  const faturaCicloBadge = useMemo(() => {
    return formatarSeloFaturaOcorrencia({
      conta: contaPag,
      metodoEhCredito,
      competencia: ocorrencia.competencia,
      dataVencimento: ocorrencia.data_vencimento,
      dataPagamento: ocorrencia.data_pagamento,
      dataCompraFallback: comp?.data_inicio,
    })
  }, [
    contaPag,
    metodoEhCredito,
    ocorrencia.competencia,
    ocorrencia.data_vencimento,
    ocorrencia.data_pagamento,
    comp?.data_inicio,
  ])

  // Titular da obrigação
  const titularTipo = comp?.titular_tipo || (comp?.empresa ? 'cnpj' : 'cpf')
  const titularNome =
    titularTipo === 'cnpj'
      ? comp?.expand?.titular_empresa?.nome_fantasia ||
        comp?.expand?.empresa?.nome_fantasia ||
        'Empresa (CNPJ)'
      : comp?.expand?.titular_pessoa?.nome || comp?.expand?.pessoa?.nome || 'Pessoal (CPF)'

  const isDizimo = ocorrencia.dizimo || comp?.dizimo
  const linkPag = ocorrencia.link_pagamento || comp?.link_pagamento

  const parcelaLabel =
    ocorrencia.numero_parcela && ocorrencia.total_parcelas
      ? `${ocorrencia.numero_parcela}/${ocorrencia.total_parcelas}`
      : null

  const isValorVariavel = comp?.tipo_valor === 'variavel'

  // Data da compra do compromisso / parcela correspondente
  const dataCompraFormatada = useMemo(() => {
    const dataBase = comp?.data_inicio?.slice(0, 10)
    if (!dataBase) return null

    const isParcelado =
      comp.modalidade_parcelamento === 'parcelado' || comp.regra_repeticao === 'parcelado'
    const pNum =
      ocorrencia.numero_parcela && ocorrencia.numero_parcela > 0 ? ocorrencia.numero_parcela : 1
    const pInicial = comp.parcela_inicial || 1
    const offset = isParcelado ? pNum - pInicial : 0

    if (offset === 0) {
      return formatDate(dataBase)
    }

    const [anoStr, mesStr, diaStr] = dataBase.split('-')
    const cAno = parseInt(anoStr, 10)
    const cMesZero = parseInt(mesStr, 10) - 1
    const cDia = parseInt(diaStr, 10)

    if (isNaN(cAno) || isNaN(cMesZero) || isNaN(cDia)) {
      return formatDate(dataBase)
    }

    const parcelaDate = despesasService.calcularDataVencimentoNoMes(cAno, cMesZero + offset, cDia)
    return formatDate(parcelaDate)
  }, [
    comp?.data_inicio,
    comp?.modalidade_parcelamento,
    comp?.regra_repeticao,
    comp?.parcela_inicial,
    ocorrencia.numero_parcela,
  ])

  return (
    <div
      className={`group flex flex-col gap-3 p-3.5 transition hover:bg-secondary/40 sm:flex-row sm:items-center sm:justify-between sm:p-4 ${
        isAtrasada ? 'bg-destructive/[0.03]' : ''
      }`}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        {/* Marcador de cor ou status */}
        <span
          className={`mt-1 h-3 w-3 shrink-0 rounded-full ${
            isPaga
              ? 'bg-success ring-4 ring-success/15'
              : isRealmenteAtrasada
                ? 'bg-destructive ring-4 ring-destructive/20 animate-pulse'
                : 'bg-primary ring-4 ring-primary/15'
          }`}
          title={isPaga ? 'Paga' : isRealmenteAtrasada ? 'Prevista (Atrasada)' : 'Prevista'}
        />

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-extrabold text-foreground text-sm">
              {comp?.descricao || ocorrencia.observacoes || 'Despesa'}
            </span>

            {/* Badge do Ciclo da Fatura do Cartão */}
            {faturaCicloBadge && (
              <Badge
                variant="outline"
                className="border-primary/40 bg-primary/10 text-primary font-bold text-[10px] px-2 py-0.5"
                title="Fatura em que esta parcela cai"
              >
                {faturaCicloBadge}
              </Badge>
            )}

            {/* Badge Titular da Despesa */}
            <Badge
              variant="outline"
              className="text-[10px] font-semibold flex items-center gap-1 border-primary/30 bg-primary/5 text-primary"
              title="Titular da obrigação"
            >
              {titularTipo === 'cnpj' ? (
                <Building2 className="h-3 w-3" />
              ) : (
                <UserRound className="h-3 w-3" />
              )}
              {titularNome}
            </Badge>

            {/* Badge Destino da Despesa / Centro de Custo */}
            {tag && (
              <Badge
                variant="secondary"
                className="text-[10px] font-medium"
                style={{ borderColor: tag.cor, color: tag.cor }}
                title="Destino da despesa / Centro de custo"
              >
                Destino: {tag.nome}
              </Badge>
            )}

            {/* Badge Categoria Financeira (Finalidade) */}
            {categoria && (
              <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                {categoria.nome}
              </span>
            )}

            {isRealmenteAtrasada && (
              <Badge
                variant="destructive"
                className="text-[10px] font-bold uppercase tracking-wider flex items-center gap-1"
              >
                <Clock className="h-3 w-3" /> Atrasada
              </Badge>
            )}

            {parcelaLabel && (
              <Badge
                variant="outline"
                className="font-mono text-[10px] font-bold cursor-pointer hover:bg-primary/10 hover:border-primary transition"
                onClick={onVerCronograma}
                title="Clique para ver o cronograma completo de parcelas"
              >
                <Calendar className="mr-1 h-3 w-3 text-primary inline" />
                Parc. {parcelaLabel}
              </Badge>
            )}

            {isValorVariavel && (
              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                Variável
              </span>
            )}

            {isModoPagamento && !isPaga && (
              <span className="rounded border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                Prevista para esta competência (vencimento)
              </span>
            )}

            {metodoPagNome && (
              <span className="rounded bg-secondary/80 px-1.5 py-0.5 text-[10px] font-medium text-foreground">
                {metodoPagNome}
              </span>
            )}

            {badgeDizimo ? (
              <Badge
                variant="outline"
                className="text-[10px] font-semibold flex items-center gap-1 border-[#DF5830]/30 bg-[#DF5830]/10 text-[#DF5830] hover:bg-[#DF5830]/15"
                title={`Dízimo: ${badgeDizimo.percentualTexto}${badgeDizimo.classificacao ? ` · Classificação: ${badgeDizimo.classificacao}` : ''}${badgeDizimo.direcionamento ? ` · Direcionamento: ${badgeDizimo.direcionamento}` : ''}`}
              >
                <HeartHandshake className="h-3 w-3 shrink-0 text-[#DF5830]" />
                <span>{badgeDizimo.rotuloBadge}</span>
              </Badge>
            ) : isDizimo ? (
              <Badge
                variant="outline"
                className="text-[10px] font-semibold flex items-center gap-1 border-[#DF5830]/30 bg-[#DF5830]/10 text-[#DF5830] hover:bg-[#DF5830]/15"
              >
                <HeartHandshake className="h-3 w-3 shrink-0 text-[#DF5830]" />
                {ocorrencia.expand?.tipo_dizimo?.nome ||
                  comp?.expand?.tipo_dizimo?.nome ||
                  'Dízimo: Sim'}
              </Badge>
            ) : null}

            {comp?.ativo === false && (
              <Badge
                variant="outline"
                className="text-[10px] font-semibold border-muted-foreground/30 bg-muted/60 text-muted-foreground"
                title="Compromisso inativo — não gera novas ocorrências"
              >
                Inativo
              </Badge>
            )}

            {comp?.precisa_revisao && (
              <Badge
                variant="outline"
                className="text-[9px] border-amber-400 bg-amber-50 text-amber-700"
              >
                Revisão necessária
              </Badge>
            )}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {comp?.fornecedor && (
              <span>
                Para: <strong>{comp.fornecedor}</strong>
              </span>
            )}

            {contaPag && (
              <span>
                Sai de: <strong>{contaPag.nome}</strong>
              </span>
            )}

            {dataCompraFormatada && (
              <span className={isCartao ? 'text-success font-semibold' : ''}>
                Compra:{' '}
                <strong className={isCartao ? 'text-success font-bold' : ''}>
                  {dataCompraFormatada}
                </strong>
              </span>
            )}

            {!isCartao && (
              <span>
                Venc: <strong>{formatDate(ocorrencia.data_vencimento)}</strong>
                {comp?.regra_vencimento_texto && ` (${comp.regra_vencimento_texto})`}
              </span>
            )}
            {ocorrencia.competencia && (
              <span className="font-mono text-[11px] text-muted-foreground/80">
                Comp: {ocorrencia.competencia}
              </span>
            )}
            {isCartao ? (
              // Compras no Crédito:
              // - O vencimento da fatura aparece como texto secundário discreto (ex.: "Fatura: vence 23/10") ou quitada se paga
              isPaga && ocorrencia.data_pagamento ? (
                <span className="text-muted-foreground">
                  Fatura: quitada ({formatDate(ocorrencia.data_pagamento).slice(0, 5)})
                </span>
              ) : ocorrencia.data_vencimento ? (
                <span className="text-muted-foreground">
                  Fatura: vence {formatDate(ocorrencia.data_vencimento).slice(0, 5)}
                </span>
              ) : null
            ) : // Demais métodos (débito, Pix, dinheiro, boleto etc.): mantém o padrão com destaque
            isPaga && ocorrencia.data_pagamento ? (
              <span className="text-success font-medium">
                Pago em: {formatDate(ocorrencia.data_pagamento)}
              </span>
            ) : null}
            {linkPag && (
              <a
                href={linkPag}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-primary underline hover:text-primary/80"
              >
                <ExternalLink className="h-3 w-3" />
                Link de pagamento
              </a>
            )}

            {/* Anexo da conta a pagar (compromisso) - visível tanto para pendentes quanto pagas */}
            {comp?.anexo_conta && (
              <a
                href={getFileUrl('despesas_compromisso', comp.id, comp.anexo_conta)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                title="Ver fatura / conta a pagar anexada"
              >
                <FileText className="h-3 w-3" />
                Ver conta
              </a>
            )}

            {/* Comprovante da baixa de pagamento - visível quando anexado */}
            {ocorrencia.comprovante_pagamento && (
              <a
                href={getFileUrl(
                  'despesas_ocorrencias',
                  ocorrencia.id,
                  ocorrencia.comprovante_pagamento,
                )}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                title="Ver comprovante de pagamento"
              >
                <FileText className="h-3 w-3" />
                Comprovante
              </a>
            )}
          </div>

          {(ocorrencia.observacoes || comp?.observacoes) && (
            <p className="mt-1 text-[11px] text-muted-foreground line-clamp-1 italic">
              {ocorrencia.observacoes || comp?.observacoes}
            </p>
          )}
        </div>
      </div>

      {/* Valores e Botões de Baixa */}
      <div className="flex items-center justify-between gap-4 border-t border-border pt-2 sm:border-0 sm:pt-0 sm:justify-end">
        <div className="text-left sm:text-right">
          <p className="text-[10px] uppercase font-bold text-muted-foreground">
            {isPaga ? 'Valor Pago' : 'Valor Previsto'}
          </p>
          <p
            className={`text-sm font-extrabold tabular-nums sm:text-base ${
              isPaga ? 'text-success' : 'text-primary'
            }`}
          >
            {formatCurrency(
              isPaga
                ? ocorrencia.valor_pago || ocorrencia.valor_previsto
                : ocorrencia.valor_previsto,
            )}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          {canEdit && (
            <>
              {isPaga ? null : (
                <Button
                  size="sm"
                  className="h-8 bg-success hover:bg-success/90 text-xs font-bold"
                  onClick={onBaixar}
                >
                  <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> Baixar
                </Button>
              )}

              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground hover:text-primary sm:opacity-0 sm:group-hover:opacity-100"
                onClick={onDuplicarCompromisso}
                title="Duplicar despesa (criar nova a partir desta)"
              >
                <Copy className="h-3.5 w-3.5" />
              </Button>

              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground sm:opacity-0 sm:group-hover:opacity-100"
                onClick={onEditarCompromisso}
                title="Editar regra de compromisso"
              >
                <Pencil className="h-3.5 w-3.5" />
              </Button>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-muted-foreground hover:text-foreground sm:opacity-0 sm:group-hover:opacity-100"
                    title="Mais ações do compromisso"
                  >
                    <MoreVertical className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  {isPaga && (
                    <>
                      <DropdownMenuItem
                        onClick={onEstornar}
                        className="cursor-pointer font-medium text-foreground"
                      >
                        <Undo2 className="mr-2 h-4 w-4 text-muted-foreground" />
                        Desfazer baixa (Estornar)
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                    </>
                  )}
                  {(parcelaLabel ||
                    comp?.modalidade_parcelamento === 'parcelado' ||
                    comp?.regra_repeticao === 'parcelado') && (
                    <>
                      <DropdownMenuItem
                        onClick={onVerCronograma}
                        className="cursor-pointer font-medium"
                      >
                        <Calendar className="mr-2 h-4 w-4 text-[#DF5830]" />
                        Cronograma de parcelas
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                    </>
                  )}
                  {comp && (
                    <>
                      {comp.ativo === false ? (
                        <DropdownMenuItem
                          onClick={onReativarCompromisso}
                          className="cursor-pointer text-success focus:text-success"
                        >
                          <Power className="mr-2 h-4 w-4 text-success" />
                          Reativar compromisso
                        </DropdownMenuItem>
                      ) : (
                        <DropdownMenuItem
                          onClick={onDesativarCompromisso}
                          className="cursor-pointer text-amber-700 focus:text-amber-800"
                        >
                          <PowerOff className="mr-2 h-4 w-4 text-amber-600" />
                          Desativar compromisso
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuSeparator />
                    </>
                  )}
                  {onExcluirOcorrencia && (
                    <DropdownMenuItem
                      onClick={onExcluirOcorrencia}
                      className="cursor-pointer text-destructive focus:text-destructive"
                    >
                      <Trash2 className="mr-2 h-4 w-4" />
                      {isAtrasada
                        ? 'Excluir pendência atrasada'
                        : 'Excluir ocorrência desta competência'}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem
                    onClick={onExcluirCompromisso}
                    className="cursor-pointer text-destructive focus:text-destructive"
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    Excluir compromisso inteiro
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-destructive sm:opacity-0 sm:group-hover:opacity-100"
                onClick={onExcluirOcorrencia || onExcluirCompromisso}
                title={
                  onExcluirOcorrencia
                    ? isAtrasada
                      ? 'Excluir pendência atrasada'
                      : 'Excluir ocorrência desta competência'
                    : 'Excluir compromisso'
                }
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
