import { useState, useEffect, useMemo, useCallback } from 'react'
import {
  Users,
  Plus,
  Calendar,
  Clock,
  DollarSign,
  TrendingDown,
  Edit2,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  ExternalLink,
  Receipt,
  FileSpreadsheet,
  Lock,
  Unlock,
  ShieldCheck,
  Building,
  RefreshCw,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useToast } from '@/hooks/use-toast'
import { useAuth } from '@/contexts/AuthContext'
import {
  funcionariosService,
  type FuncionarioRecord,
  type FuncionarioDividaRecord,
  type FuncionarioPontoRecord,
  type FuncionarioEstacaoRecord,
  type FuncionarioFolhaRecord,
} from '@/services/funcionarios'
import {
  calcularValorHoraBase,
  calcularEspelhoFolha,
  formatarDataExtensoPlanilha,
  normalizarDataPonto,
  filtrarPontosPeriodoAberto,
  isDataCobertaPorFolhaQuitada,
  isPeriodoSobrepostoAFolhaQuitada,
  calcularProximoPeriodoAberto,
  obterStatusPontoEspelho,
  type StatusPontoEspelho,
  validarConfirmacoesFechamento,
  formatarDataDDMMAAAA,
  formatarDataDDMM,
  criarDescontoDivergenciaPassada,
  type EspelhoFolhaCalculado,
  type DescontoAvulsoItem,
  type ValidacaoFechamentoFolha,
  validarPinFuncionario,
} from '@/lib/funcionarios'
import { definirPinFuncionario } from '@/services/pontoApi'
import { formatCurrency, getLocalDateStr } from '@/lib/format'
import { type FuncionarioConfirmacaoRecord } from '@/services/funcionarios'
import { Info, CalendarCheck, Eye, History, ListChecks, Pencil, Briefcase } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import {
  funcionariosChecklistsService,
  type FuncionarioFuncaoRecord,
  type FuncionarioChecklistRecord,
  type FuncionarioChecklistExecucaoRecord,
} from '@/services/funcionariosChecklists'
import {
  calcularStatusExecucao,
  contarItensPendentes,
  formatarPeriodoChecklist,
  PERIODOS_CHECKLIST,
  DIAS_SEMANA_LABELS,
  STATUS_EXECUCAO_LABELS,
  type PeriodoChecklist,
} from '@/lib/funcionariosChecklists'
import { Checkbox } from '@/components/ui/checkbox'

export default function FuncionariosPage() {
  const { user } = useAuth()
  const { toast } = useToast()

  // Tabs principais: folha | funcionarios | dividas | estacoes | historico_folhas
  const [activeTab, setActiveTab] = useState<
    'folha' | 'funcionarios' | 'dividas' | 'estacoes' | 'folhas' | 'checklists'
  >('folha')

  // Estado geral
  const [loading, setLoading] = useState(true)
  const [funcionarios, setFuncionarios] = useState<FuncionarioRecord[]>([])
  const [selectedFuncionarioId, setSelectedFuncionarioId] = useState<string>('')
  const [dividas, setDividas] = useState<FuncionarioDividaRecord[]>([])
  const [estacoes, setEstacoes] = useState<FuncionarioEstacaoRecord[]>([])
  const [pontos, setPontos] = useState<FuncionarioPontoRecord[]>([])
  const [folhas, setFolhas] = useState<FuncionarioFolhaRecord[]>([])
  const [confirmacoes, setConfirmacoes] = useState<FuncionarioConfirmacaoRecord[]>([])

  // Filtros da Folha do Período (personalizado, semanal, quinzenal, etc.)
  const [periodoInicio, setPeriodoInicio] = useState<string>('')
  const [periodoFim, setPeriodoFim] = useState<string>('')
  const [saldoNegativoAnteriorInput, setSaldoNegativoAnteriorInput] = useState<string>('0')
  const [descontosAvulsos, setDescontosAvulsos] = useState<DescontoAvulsoItem[]>([])
  const [novoDescontoDesc, setNovoDescontoDesc] = useState('')
  const [novoDescontoValor, setNovoDescontoValor] = useState('')

  // Modal Detalhes do Período Fechado / Histórico (Regra 2)
  const [folhaHistoricoSelecionada, setFolhaHistoricoSelecionada] =
    useState<FuncionarioFolhaRecord | null>(null)
  const [pontosHistoricoModal, setPontosHistoricoModal] = useState<FuncionarioPontoRecord[]>([])
  const [carregandoDetalheHistorico, setCarregandoDetalheHistorico] = useState(false)

  // Modal Lançar Divergência Passada como Despesa/Vale no Período Aberto (Regra 3)
  const [isDivergenciaModalOpen, setIsDivergenciaModalOpen] = useState(false)
  const [divergenciaForm, setDivergenciaForm] = useState({
    folhaPassadaId: '',
    periodoInicio: '',
    periodoFim: '',
    valor: '',
    motivo: '',
  })

  // Modais de Criação e Edição
  const [isFuncionarioModalOpen, setIsFuncionarioModalOpen] = useState(false)
  const [editingFuncionario, setEditingFuncionario] = useState<FuncionarioRecord | null>(null)
  const [funcForm, setFuncForm] = useState({
    nome: '',
    cargo: '',
    salario_base: 1760,
    dias_mes: 22,
    horas_dia: 8,
    valor_hora: 10,
    hora_almoco_conta: true,
    ciclo_pagamento: 'semanal' as 'semanal' | 'quinzenal' | 'mensal' | 'personalizado',
    pix: '',
    telefone: '',
    pin: '',
    ativo: true,
    funcoes: [] as string[],
  })

  // Modal Dívidas
  const [isDividaModalOpen, setIsDividaModalOpen] = useState(false)
  const [editingDivida, setEditingDivida] = useState<FuncionarioDividaRecord | null>(null)
  const [dividaForm, setDividaForm] = useState({
    funcionario: '',
    descricao: '',
    valor_total: 0,
    saldo_atual: 0,
    percentual_abatimento: 60,
    ativa: true,
  })

  // Modal Ponto Manual / Correção
  const [isPontoModalOpen, setIsPontoModalOpen] = useState(false)
  const [editingPonto, setEditingPonto] = useState<FuncionarioPontoRecord | null>(null)
  const [pontoForm, setPontoForm] = useState({
    funcionario: '',
    data: '',
    entrada: '',
    saida: '',
    observacao: '',
  })

  // Aparelhos autorizados (estação de ponto) — autorizar/revogar
  const podeGerenciarAparelho = user?.role === 'admin' || user?.role === 'gestor'
  const [autorizarAparelhoEst, setAutorizarAparelhoEst] = useState<FuncionarioEstacaoRecord | null>(
    null,
  )
  const [autorizarDescricao, setAutorizarDescricao] = useState('')
  const [autorizarConfirma, setAutorizarConfirma] = useState(false)
  const [autorizando, setAutorizando] = useState(false)
  const [revogandoAparelhoId, setRevogandoAparelhoId] = useState<string | null>(null)
  const [aparelhoAutorizadoPronto, setAparelhoAutorizadoPronto] = useState(false)

  // --- CHECKLISTS (funções, checklists e histórico de execuções) ---
  const [funcoes, setFuncoes] = useState<FuncionarioFuncaoRecord[]>([])
  const [checklists, setChecklists] = useState<FuncionarioChecklistRecord[]>([])
  const [execucoesChecklist, setExecucoesChecklist] = useState<
    FuncionarioChecklistExecucaoRecord[]
  >([])
  const [novoNomeFuncao, setNovoNomeFuncao] = useState('')
  const [editingFuncaoId, setEditingFuncaoId] = useState<string | null>(null)
  const [checklistForm, setChecklistForm] = useState<{
    nome: string
    periodo: PeriodoChecklist
    dia_semana: number
    dia_mes: number
    funcoes: string[]
    itens: { texto: string }[]
  }>({ nome: '', periodo: 'diario', dia_semana: 1, dia_mes: 1, funcoes: [], itens: [] })
  const [novoItemTexto, setNovoItemTexto] = useState('')
  const [editingChecklistId, setEditingChecklistId] = useState<string | null>(null)
  const [isChecklistModalOpen, setIsChecklistModalOpen] = useState(false)
  const [salvandoChecklist, setSalvandoChecklist] = useState(false)
  const [dataExecucoes, setDataExecucoes] = useState<string>(getLocalDateStr())

  // Modal Fechamento de Folha
  const [isFecharFolhaModalOpen, setIsFecharFolhaModalOpen] = useState(false)
  const [gerarLancamentoFinanceiro, setGerarLancamentoFinanceiro] = useState(false)
  const [contasFinanceiro, setContasFinanceiro] = useState<any[]>([])
  const [selectedContaId, setSelectedContaId] = useState<string>('')

  // 1. Carregar listas base
  const carregarDadosIniciais = useCallback(async () => {
    setLoading(true)
    try {
      const [funcs, ests, conts] = await Promise.all([
        funcionariosService.listarFuncionarios(),
        funcionariosService.listarEstacoes(),
        pb.collection('contas').getFullList({ filter: 'ativa = true', sort: 'nome' }),
      ])
      setFuncionarios(funcs)
      setEstacoes(ests)
      setContasFinanceiro(conts)

      if (funcs.length > 0 && !selectedFuncionarioId) {
        setSelectedFuncionarioId(funcs[0].id)
      }

      // Definir período padrão se não estiver definido (últimos 7 dias no fuso oficial)
      if (!periodoInicio || !periodoFim) {
        const hojeStr = getLocalDateStr()
        const inicio = new Date()
        inicio.setDate(inicio.getDate() - 7)
        setPeriodoInicio(getLocalDateStr(inicio))
        setPeriodoFim(hojeStr)
      }
    } catch (err) {
      console.error('Erro ao carregar dados de funcionários:', err)
      toast({
        title: 'Erro ao carregar dados',
        description: 'Não foi possível carregar a lista de colaboradores.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }, [selectedFuncionarioId, periodoInicio, periodoFim, toast])

  useEffect(() => {
    carregarDadosIniciais()
  }, [carregarDadosIniciais])

  // 2. Carregar pontos e dívidas quando o funcionário selecionado mudar
  const carregarDadosDoFuncionario = useCallback(async (funcId: string) => {
    if (!funcId) return
    try {
      const [pontosList, dividasList, folhasList, ultimaFolha, confsList] = await Promise.all([
        funcionariosService.listarPontos({ funcionarioId: funcId }),
        funcionariosService.listarDividas(funcId),
        funcionariosService.listarFolhas(funcId),
        funcionariosService.buscarUltimaFolhaQuitada(funcId),
        funcionariosService.listarConfirmacoes({ funcionarioId: funcId }),
      ])
      setPontos(pontosList)
      setDividas(dividasList)
      setFolhas(folhasList)
      setConfirmacoes(confsList)

      // Ajuste automático do seletor para período ABERTO válido
      const folhasQuitadas = folhasList.filter((f) => f.quitada)
      const proximoAberto = calcularProximoPeriodoAberto(folhasQuitadas)
      setPeriodoInicio(proximoAberto.inicio)
      setPeriodoFim(proximoAberto.fim)

      // Se a última folha fechada tinha saldo a receber negativo, pré-carrega como saldo negativo anterior!
      if (ultimaFolha && ultimaFolha.a_receber < 0) {
        setSaldoNegativoAnteriorInput(String(Math.abs(ultimaFolha.a_receber)))
      } else {
        setSaldoNegativoAnteriorInput('0')
      }
    } catch (err) {
      console.error('Erro ao carregar dados do funcionário selecionado:', err)
    }
  }, [])

  useEffect(() => {
    if (selectedFuncionarioId) {
      carregarDadosDoFuncionario(selectedFuncionarioId)
    }
  }, [selectedFuncionarioId, carregarDadosDoFuncionario])

  // Funcionário selecionado atual
  const funcionarioAtual = useMemo(() => {
    return funcionarios.find((f) => f.id === selectedFuncionarioId) || null
  }, [funcionarios, selectedFuncionarioId])

  // Folhas quitadas do colaborador
  const folhasQuitadas = useMemo(() => {
    return folhas.filter((f) => f.quitada)
  }, [folhas])

  // REGRA (1): Espelho da folha mostra APENAS pontos de períodos abertos (nunca cobertos por folha quitada)
  const pontosPeriodoAberto = useMemo(() => {
    return filtrarPontosPeriodoAberto(pontos, folhasQuitadas)
  }, [pontos, folhasQuitadas])

  // Pontos filtrados pelo período selecionado no espelho (APENAS ABERTOS)
  const pontosFiltradosPeriodo = useMemo(() => {
    if (!periodoInicio || !periodoFim) return pontosPeriodoAberto
    const ini = normalizarDataPonto(periodoInicio)
    const fim = normalizarDataPonto(periodoFim)
    return pontosPeriodoAberto.filter((p) => {
      const dataP = normalizarDataPonto(p.data)
      return dataP >= ini && dataP <= fim
    })
  }, [pontosPeriodoAberto, periodoInicio, periodoFim])

  // Verificação se o período atual do seletor tenta cobrir um período já quitado
  const periodoTentativaQuitado = useMemo(() => {
    if (!periodoInicio || !periodoFim) return false
    return isPeriodoSobrepostoAFolhaQuitada(periodoInicio, periodoFim, folhasQuitadas)
  }, [periodoInicio, periodoFim, folhasQuitadas])

  // REGRA (0.0.357): tag de status de cada ponto no espelho — 'pago' quando o
  // ponto está coberto por folha quitada, 'aberto' quando pertence ao período
  // em aberto (inclui pontos batidos após a quitação no mesmo dia do fechamento).
  const statusPontosEspelho = useMemo(() => {
    const mapa: Record<string, StatusPontoEspelho> = {}
    for (const p of pontos) {
      if (p.id) mapa[p.id] = obterStatusPontoEspelho(p, folhasQuitadas)
    }
    return mapa
  }, [pontos, folhasQuitadas])

  // Mapa de confirmações por data
  const mapConfirmacoes = useMemo(() => {
    const mapa: Record<string, { confirmado: boolean; divergenciaApontada?: boolean }> = {}
    for (const c of confirmacoes) {
      mapa[normalizarDataPonto(c.data)] = {
        confirmado: c.confirmado,
        divergenciaApontada: c.divergencia_apontada,
      }
    }
    return mapa
  }, [confirmacoes])

  // REGRA (4): Validação de confirmações para liberação do fechamento da folha
  const validacaoFechamento: ValidacaoFechamentoFolha = useMemo(() => {
    return validarConfirmacoesFechamento({
      pontosTrabalhados: pontosFiltradosPeriodo,
      confirmacoesPorData: mapConfirmacoes,
    })
  }, [pontosFiltradosPeriodo, mapConfirmacoes])

  // 3. Cálculo do Espelho da Folha (Regras Aritméticas da Planilha Oficial)
  const espelhoFolha: EspelhoFolhaCalculado | null = useMemo(() => {
    if (!funcionarioAtual) return null

    const saldoNegativo = parseFloat(saldoNegativoAnteriorInput) || 0

    return calcularEspelhoFolha({
      periodoInicio,
      periodoFim,
      valorHora: funcionarioAtual.valor_hora,
      horaAlmocoConta: funcionarioAtual.hora_almoco_conta ?? true,
      pontosBrutos: pontosFiltradosPeriodo.map((p) => ({
        id: p.id,
        data: p.data,
        entrada: p.entrada,
        saida: p.saida || '',
        pausas: p.pausas,
        origem: p.origem,
        estacao: p.estacao,
        localAproximado: p.local_aproximado,
        editadoPor: p.editado_por,
        observacao: p.observacao,
      })),
      dividas: dividas.map((d) => ({
        id: d.id,
        descricao: d.descricao,
        percentualAbatimento: d.percentual_abatimento,
        saldoAtual: d.saldo_atual,
        ativa: d.ativa,
      })),
      saldoNegativoAnterior: saldoNegativo,
      outrosDescontos: descontosAvulsos,
    })
  }, [
    funcionarioAtual,
    periodoInicio,
    periodoFim,
    pontosFiltradosPeriodo,
    dividas,
    saldoNegativoAnteriorInput,
    descontosAvulsos,
  ])

  // Manipular Adição de Desconto Avulso
  const handleAdicionarDescontoAvulso = (e: React.FormEvent) => {
    e.preventDefault()
    const valor = parseFloat(novoDescontoValor.replace(',', '.'))
    if (!novoDescontoDesc || isNaN(valor) || valor <= 0) {
      toast({
        title: 'Dados inválidos',
        description: 'Informe uma descrição e um valor positivo.',
        variant: 'destructive',
      })
      return
    }
    setDescontosAvulsos((prev) => [
      ...prev,
      { id: Math.random().toString(), descricao: novoDescontoDesc, valor },
    ])
    setNovoDescontoDesc('')
    setNovoDescontoValor('')
  }

  const handleRemoverDescontoAvulso = (index: number) => {
    setDescontosAvulsos((prev) => prev.filter((_, i) => i !== index))
  }

  // --- CRUD FUNCIONÁRIOS ---
  const handleOpenFuncionarioModal = (func?: FuncionarioRecord) => {
    if (func) {
      setEditingFuncionario(func)
      setFuncForm({
        nome: func.nome,
        cargo: func.cargo || '',
        salario_base: func.salario_base ?? 1760,
        dias_mes: func.dias_mes ?? 22,
        horas_dia: func.horas_dia ?? 8,
        valor_hora: func.valor_hora,
        hora_almoco_conta: func.hora_almoco_conta ?? true,
        ciclo_pagamento: func.ciclo_pagamento || 'semanal',
        pix: func.pix || '',
        telefone: func.telefone || '',
        // PIN é SÓ-ESCRITA: nunca exibimos o valor salvo. Deixe em branco para manter o PIN atual.
        pin: '',
        ativo: func.ativo ?? true,
        funcoes: func.funcoes || [],
      })
    } else {
      setEditingFuncionario(null)
      setFuncForm({
        nome: '',
        cargo: '',
        salario_base: 1760,
        dias_mes: 22,
        horas_dia: 8,
        valor_hora: 10,
        hora_almoco_conta: true,
        ciclo_pagamento: 'semanal',
        pix: '',
        telefone: '',
        pin: '',
        ativo: true,
        funcoes: [],
      })
    }
    setIsFuncionarioModalOpen(true)
  }

  const handleSalvarFuncionario = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!funcForm.nome) {
      toast({
        title: 'Nome obrigatório',
        description: 'Preencha o nome do funcionário.',
        variant: 'destructive',
      })
      return
    }

    // PIN: 4 a 8 números (a estação só aceita números). Vazio = manter o atual.
    const pinNovo = String(funcForm.pin || '').trim()
    const erroPin = validarPinFuncionario(pinNovo)
    if (erroPin) {
      toast({ title: 'PIN inválido', description: erroPin, variant: 'destructive' })
      return
    }

    try {
      // O campo pin é HIDDEN (migration 0158): o PocketBase DESCARTA o pin
      // enviado no create/update por quem não é superusuário — era por isso que
      // o PIN digitado aqui nunca valia na estação. O funcionário é salvo SEM
      // pin e o PIN vai pela rota /backend/v1/ponto/funcionario-pin, que grava
      // só o hash e libera um bloqueio por tentativas.
      const dados = { ...funcForm } as Record<string, unknown>
      delete dados.pin
      let funcionarioId = ''
      if (editingFuncionario) {
        await funcionariosService.atualizarFuncionario(
          editingFuncionario.id,
          dados as Partial<FuncionarioRecord>,
        )
        funcionarioId = editingFuncionario.id
      } else {
        const novo = await funcionariosService.criarFuncionario(
          dados as Omit<FuncionarioRecord, 'id' | 'created' | 'updated'>,
        )
        funcionarioId = novo.id
        setSelectedFuncionarioId(novo.id)
      }

      let pinGravado = false
      if (pinNovo) {
        try {
          await definirPinFuncionario(funcionarioId, pinNovo)
          pinGravado = true
        } catch (errPin) {
          toast({
            title: 'Funcionário salvo, mas o PIN NÃO foi gravado',
            description: errPin instanceof Error ? errPin.message : 'Tente novamente.',
            variant: 'destructive',
          })
          setIsFuncionarioModalOpen(false)
          carregarDadosIniciais()
          return
        }
      }

      toast({
        title: editingFuncionario
          ? 'Funcionário atualizado com sucesso!'
          : 'Funcionário cadastrado com sucesso!',
        description: pinGravado ? 'PIN gravado. Já vale na estação de ponto.' : undefined,
      })
      setIsFuncionarioModalOpen(false)
      carregarDadosIniciais()
    } catch (err: any) {
      toast({
        title: 'Erro ao salvar funcionário',
        description: err.message,
        variant: 'destructive',
      })
    }
  }

  // --- CHECKLISTS: carregamento ---
  const carregarChecklistsAdmin = useCallback(async () => {
    try {
      const [funcoesList, checklistsList, execucoesList] = await Promise.all([
        funcionariosChecklistsService.listarFuncoes(),
        funcionariosChecklistsService.listarChecklists(),
        funcionariosChecklistsService.listarExecucoes(),
      ])
      setFuncoes(funcoesList)
      setChecklists(checklistsList)
      setExecucoesChecklist(execucoesList)
    } catch (err: any) {
      console.error('Erro ao carregar checklists:', err)
      toast({
        title: 'Erro ao carregar checklists',
        description: err.message,
        variant: 'destructive',
      })
    }
  }, [toast])

  useEffect(() => {
    carregarChecklistsAdmin()
  }, [carregarChecklistsAdmin])

  // Funcionários que recebem o checklist (via funções em comum)
  const funcionariosDoChecklist = useCallback(
    (checklist: FuncionarioChecklistRecord): FuncionarioRecord[] => {
      const ids = checklist.funcoes || []
      return funcionarios.filter((f) => (f.funcoes || []).some((fid) => ids.includes(fid)))
    },
    [funcionarios],
  )

  // --- CHECKLISTS: funções ---
  const handleSalvarFuncao = async () => {
    if (!novoNomeFuncao.trim()) {
      toast({
        title: 'Nome obrigatório',
        description: 'Informe o nome da função.',
        variant: 'destructive',
      })
      return
    }
    try {
      if (editingFuncaoId) {
        await funcionariosChecklistsService.atualizarFuncao(editingFuncaoId, novoNomeFuncao)
        toast({ title: 'Função atualizada!' })
      } else {
        await funcionariosChecklistsService.criarFuncao(novoNomeFuncao)
        toast({ title: 'Função criada!' })
      }
      setNovoNomeFuncao('')
      setEditingFuncaoId(null)
      await carregarChecklistsAdmin()
    } catch (err: any) {
      toast({ title: 'Erro ao salvar função', description: err.message, variant: 'destructive' })
    }
  }

  const handleExcluirFuncao = async (id: string) => {
    if (
      !confirm('Excluir esta função? Checklists vinculados a ela deixam de atingir funcionários.')
    )
      return
    try {
      await funcionariosChecklistsService.excluirFuncao(id)
      toast({ title: 'Função excluída' })
      await carregarChecklistsAdmin()
    } catch (err: any) {
      toast({ title: 'Erro ao excluir função', description: err.message, variant: 'destructive' })
    }
  }

  // --- CHECKLISTS: CRUD ---
  const handleOpenChecklistModal = (checklist?: FuncionarioChecklistRecord) => {
    if (checklist) {
      setEditingChecklistId(checklist.id)
      setChecklistForm({
        nome: checklist.nome,
        periodo: checklist.periodo,
        dia_semana: checklist.dia_semana ?? 1,
        dia_mes: checklist.dia_mes ?? 1,
        funcoes: checklist.funcoes || [],
        itens: (checklist.itens || []).map((i) => ({ texto: i.texto })),
      })
    } else {
      setEditingChecklistId(null)
      setChecklistForm({
        nome: '',
        periodo: 'diario',
        dia_semana: 1,
        dia_mes: 1,
        funcoes: [],
        itens: [],
      })
    }
    setIsChecklistModalOpen(true)
  }

  const handleSalvarChecklist = async () => {
    if (!checklistForm.nome.trim()) {
      toast({
        title: 'Dados incompletos',
        description: 'Informe o nome do checklist.',
        variant: 'destructive',
      })
      return
    }
    if (checklistForm.funcoes.length === 0) {
      toast({
        title: 'Dados incompletos',
        description: 'Vincule o checklist a pelo menos uma função.',
        variant: 'destructive',
      })
      return
    }
    setSalvandoChecklist(true)
    try {
      const dados = {
        nome: checklistForm.nome.trim(),
        periodo: checklistForm.periodo,
        dia_semana: checklistForm.periodo === 'semanal' ? checklistForm.dia_semana : undefined,
        dia_mes: checklistForm.periodo === 'mensal' ? checklistForm.dia_mes : undefined,
        itens: checklistForm.itens.filter((i) => i.texto.trim()),
        funcoes: checklistForm.funcoes,
      }
      if (editingChecklistId) {
        await funcionariosChecklistsService.atualizarChecklist(editingChecklistId, dados)
        toast({ title: 'Checklist atualizado!' })
      } else {
        await funcionariosChecklistsService.criarChecklist(dados as any)
        toast({ title: 'Checklist criado!' })
      }
      setIsChecklistModalOpen(false)
      await carregarChecklistsAdmin()
    } catch (err: any) {
      toast({ title: 'Erro ao salvar checklist', description: err.message, variant: 'destructive' })
    } finally {
      setSalvandoChecklist(false)
    }
  }

  const handleExcluirChecklist = async (id: string) => {
    if (!confirm('Excluir este checklist? Execuções existentes ficarão sem o template original.'))
      return
    try {
      await funcionariosChecklistsService.excluirChecklist(id)
      toast({ title: 'Checklist excluído' })
      await carregarChecklistsAdmin()
    } catch (err: any) {
      toast({
        title: 'Erro ao excluir checklist',
        description: err.message,
        variant: 'destructive',
      })
    }
  }

  // Recalcular valor hora na mudança de salário base, dias ou horas
  const handleAtualizarBaseSalarial = (salarioBase: number, diasMes: number, horasDia: number) => {
    const calc = calcularValorHoraBase(salarioBase, diasMes, horasDia)
    setFuncForm((prev) => ({
      ...prev,
      salario_base: salarioBase,
      dias_mes: diasMes,
      horas_dia: horasDia,
      valor_hora: calc,
    }))
  }

  // --- CRUD DÍVIDAS ---
  const handleOpenDividaModal = (divida?: FuncionarioDividaRecord) => {
    if (divida) {
      setEditingDivida(divida)
      setDividaForm({
        funcionario: divida.funcionario,
        descricao: divida.descricao,
        valor_total: divida.valor_total,
        saldo_atual: divida.saldo_atual,
        percentual_abatimento: divida.percentual_abatimento,
        ativa: divida.ativa,
      })
    } else {
      setEditingDivida(null)
      setDividaForm({
        funcionario: selectedFuncionarioId,
        descricao: '',
        valor_total: 0,
        saldo_atual: 0,
        percentual_abatimento: 60,
        ativa: true,
      })
    }
    setIsDividaModalOpen(true)
  }

  const handleSalvarDivida = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!dividaForm.funcionario || !dividaForm.descricao) {
      toast({
        title: 'Preencha os campos obrigatórios',
        description: 'Selecione o funcionário e preencha a descrição.',
        variant: 'destructive',
      })
      return
    }

    try {
      if (editingDivida) {
        await funcionariosService.atualizarDivida(editingDivida.id, dividaForm)
        toast({ title: 'Dívida atualizada!' })
      } else {
        await funcionariosService.criarDivida(dividaForm)
        toast({ title: 'Dívida registrada!' })
      }
      setIsDividaModalOpen(false)
      if (selectedFuncionarioId) {
        carregarDadosDoFuncionario(selectedFuncionarioId)
      }
    } catch (err: any) {
      toast({ title: 'Erro ao salvar dívida', description: err.message, variant: 'destructive' })
    }
  }

  const handleExcluirDivida = async (id: string) => {
    if (!confirm('Deseja realmente excluir este registro de dívida?')) return
    try {
      await funcionariosService.excluirDivida(id)
      toast({ title: 'Dívida excluída' })
      if (selectedFuncionarioId) {
        carregarDadosDoFuncionario(selectedFuncionarioId)
      }
    } catch (err: any) {
      toast({ title: 'Erro ao excluir', description: err.message, variant: 'destructive' })
    }
  }

  // --- CRUD PONTOS (CORREÇÃO ADMIN) ---
  const handleOpenPontoModal = (ponto?: FuncionarioPontoRecord) => {
    if (ponto) {
      setEditingPonto(ponto)
      setPontoForm({
        funcionario: ponto.funcionario,
        data: ponto.data,
        entrada: ponto.entrada,
        saida: ponto.saida || '',
        observacao: ponto.observacao || '',
      })
    } else {
      setEditingPonto(null)
      setPontoForm({
        funcionario: selectedFuncionarioId,
        data: getLocalDateStr(),
        entrada: '13:00',
        saida: '17:00',
        observacao: '',
      })
    }
    setIsPontoModalOpen(true)
  }

  const handleSalvarPonto = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!pontoForm.data || !pontoForm.entrada) {
      toast({
        title: 'Dados incompletos',
        description: 'Data e horário de entrada são obrigatórios.',
        variant: 'destructive',
      })
      return
    }

    try {
      const adminNome = user?.name || user?.email || 'Admin'
      if (editingPonto) {
        await funcionariosService.atualizarPontoManual(
          editingPonto.id,
          {
            data: pontoForm.data,
            entrada: pontoForm.entrada,
            saida: pontoForm.saida,
            observacao: pontoForm.observacao,
            origem: 'admin',
          },
          adminNome,
        )
        toast({ title: 'Ponto corrigido pelo administrador!' })
      } else {
        const dataAlvo = normalizarDataPonto(pontoForm.data)
        // REGRA (1): o espelho mostra APENAS períodos abertos. Se o admin lança
        // um ponto num dia já coberto por folha quitada, o registro é gravado
        // (visível no Histórico de Fechamentos) mas NÃO aparece no espelho —
        // avisa aqui para o lançamento nunca parecer ter "falhado em silêncio".
        if (isDataCobertaPorFolhaQuitada(dataAlvo, folhasQuitadas)) {
          toast({
            title: 'Ponto gravado em período já quitado',
            description: `O dia ${formatarDataDDMMAAAA(
              dataAlvo,
            )} pertence a uma folha já fechada. O registro foi salvo e pode ser conferido no Histórico de Fechamentos; ele não entra no espelho do período aberto.`,
            variant: 'destructive',
          })
        }
        await funcionariosService.registrarEntrada({
          funcionarioId: pontoForm.funcionario || selectedFuncionarioId,
          data: pontoForm.data,
          hora: pontoForm.entrada,
          saida: pontoForm.saida || undefined,
          origem: 'admin',
          editadoPor: adminNome,
          observacao: pontoForm.observacao,
        })
        toast({ title: 'Ponto lançado com sucesso!' })
      }
      setIsPontoModalOpen(false)
      if (selectedFuncionarioId) {
        carregarDadosDoFuncionario(selectedFuncionarioId)
      }
    } catch (err: any) {
      toast({ title: 'Erro ao salvar ponto', description: err.message, variant: 'destructive' })
    }
  }

  const handleExcluirPonto = async (id: string) => {
    if (!confirm('Deseja excluir este registro de ponto?')) return
    try {
      await funcionariosService.excluirPonto(id)
      toast({ title: 'Ponto removido!' })
      if (selectedFuncionarioId) {
        carregarDadosDoFuncionario(selectedFuncionarioId)
      }
    } catch (err: any) {
      toast({ title: 'Erro ao excluir ponto', description: err.message, variant: 'destructive' })
    }
  }

  // --- FECHAMENTO E QUITAÇÃO DA FOLHA ---
  const handleConfirmarFechamentoFolha = async () => {
    if (!espelhoFolha || !funcionarioAtual) return

    try {
      const usuarioNome = user?.name || user?.email || 'Admin'
      const novaFolha = await funcionariosService.fecharFolha({
        funcionarioId: funcionarioAtual.id,
        periodoInicio: espelhoFolha.periodoInicio,
        periodoFim: espelhoFolha.periodoFim,
        ganhoTotal: espelhoFolha.totalMonetarioTrabalhado,
        descontos: {
          dividas: espelhoFolha.descontosDividas,
          saldoNegativoAnterior: espelhoFolha.saldoNegativoAnterior,
          outros: espelhoFolha.outrosDescontos,
        },
        dividaSemanal: espelhoFolha.totalDescontos,
        aReceber: espelhoFolha.aReceber,
        quitada: true,
        diasPendentes: validacaoFechamento.diasPendentes,
        gerarLancamentoFinanceiro,
        contaId: selectedContaId,
        usuarioNome,
      })

      toast({
        title: 'Pagamento realizado com sucesso!',
        description: `Folha quitada para ${funcionarioAtual.nome}. Notificação de "Pagamento realizado" enviada ao colaborador para conferência dos valores e dias trabalhados.`,
      })
      setIsFecharFolhaModalOpen(false)
      setDescontosAvulsos([])
      carregarDadosDoFuncionario(funcionarioAtual.id)
    } catch (err: any) {
      toast({
        title: 'Falha ao fechar folha',
        description: err.message,
        variant: 'destructive',
      })
    }
  }

  // REGRA (2): Abrir detalhe completo do histórico do período
  const handleVerHistoricoPeriodo = async (folha: FuncionarioFolhaRecord) => {
    setFolhaHistoricoSelecionada(folha)
    setCarregandoDetalheHistorico(true)
    try {
      const pontosList = await funcionariosService.listarPontos({
        funcionarioId: folha.funcionario,
        dataInicio: folha.periodo_inicio,
        dataFim: folha.periodo_fim,
      })
      setPontosHistoricoModal(pontosList)
    } catch (err) {
      console.warn('Erro ao carregar pontos do histórico:', err)
      setPontosHistoricoModal([])
    } finally {
      setCarregandoDetalheHistorico(false)
    }
  }

  // REGRA (3): Lançar divergência apontada de pagamento passado como despesa/vale no período aberto
  const handleAbrirModalDivergencia = (folhaPassada?: FuncionarioFolhaRecord) => {
    if (folhaPassada) {
      setDivergenciaForm({
        folhaPassadaId: folhaPassada.id,
        periodoInicio: folhaPassada.periodo_inicio,
        periodoFim: folhaPassada.periodo_fim,
        valor: '',
        motivo: '',
      })
    } else {
      setDivergenciaForm({
        folhaPassadaId: '',
        periodoInicio: '',
        periodoFim: '',
        valor: '',
        motivo: '',
      })
    }
    setIsDivergenciaModalOpen(true)
  }

  const handleSalvarDivergenciaNoPeriodoAberto = (e: React.FormEvent) => {
    e.preventDefault()
    const valorNum = parseFloat(divergenciaForm.valor.replace(',', '.'))
    if (
      !divergenciaForm.periodoInicio ||
      !divergenciaForm.periodoFim ||
      isNaN(valorNum) ||
      valorNum <= 0
    ) {
      toast({
        title: 'Dados incompletos',
        description: 'Informe o período da divergência e um valor numérico positivo.',
        variant: 'destructive',
      })
      return
    }

    const novoDesconto = criarDescontoDivergenciaPassada({
      periodoPassadoInicio: divergenciaForm.periodoInicio,
      periodoPassadoFim: divergenciaForm.periodoFim,
      valor: valorNum,
      motivo: divergenciaForm.motivo,
    })

    setDescontosAvulsos((prev) => [...prev, novoDesconto])
    setIsDivergenciaModalOpen(false)
    setActiveTab('folha')
    toast({
      title: 'Divergência incluída no período aberto!',
      description: `Lançada como "${novoDesconto.descricao}" no valor de ${formatCurrency(novoDesconto.valor)}.`,
    })
  }

  // --- APARELHOS AUTORIZADOS (estação de ponto) ---

  const formatarDataHora = (iso?: string) => {
    if (!iso) return '—'
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return '—'
    const dd = String(d.getDate()).padStart(2, '0')
    const mm = String(d.getMonth() + 1).padStart(2, '0')
    const hhmm = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    return `${dd}/${mm}/${d.getFullYear()} ${hhmm}`
  }

  const abrirAutorizarAparelho = (est: FuncionarioEstacaoRecord) => {
    setAutorizarAparelhoEst(est)
    setAutorizarDescricao('')
    setAutorizarConfirma(false)
    setAparelhoAutorizadoPronto(false)
  }

  const confirmarAutorizarAparelho = async () => {
    if (!autorizarAparelhoEst || !autorizarDescricao.trim() || autorizando) return
    setAutorizando(true)
    try {
      const dados = await pb.send<{ chave?: string }>('/backend/v1/ponto/aparelho-autorizar', {
        method: 'POST',
        body: JSON.stringify({
          estacao_id: autorizarAparelhoEst.id,
          descricao: autorizarDescricao.trim(),
        }),
      })
      localStorage.setItem('gkza_estacao_chave', String(dados?.chave ?? ''))
      setAparelhoAutorizadoPronto(true)
      const ests = await funcionariosService.listarEstacoes()
      setEstacoes(ests)
    } catch (err) {
      toast({
        title: 'Erro ao autorizar aparelho',
        description: err instanceof Error ? err.message : 'Tente novamente.',
        variant: 'destructive',
      })
    } finally {
      setAutorizando(false)
    }
  }

  const revogarAparelho = async (est: FuncionarioEstacaoRecord) => {
    if (revogandoAparelhoId) return
    const ok = window.confirm(
      `Revogar o aparelho autorizado da estação "${est.nome}"? Ele deixará de registrar ponto imediatamente.`,
    )
    if (!ok) return
    setRevogandoAparelhoId(est.id)
    try {
      await pb.send('/backend/v1/ponto/aparelho-revogar', {
        method: 'POST',
        body: JSON.stringify({ estacao_id: est.id }),
      })
      // Se ESTE aparelho era o autorizado, a chave local perde a validade
      localStorage.removeItem('gkza_estacao_chave')
      toast({
        title: 'Aparelho revogado!',
        description: `Estação "${est.nome}" sem aparelho autorizado.`,
      })
      const ests = await funcionariosService.listarEstacoes()
      setEstacoes(ests)
    } catch (err) {
      toast({
        title: 'Erro ao revogar aparelho',
        description: err instanceof Error ? err.message : 'Tente novamente.',
        variant: 'destructive',
      })
    } finally {
      setRevogandoAparelhoId(null)
    }
  }

  return (
    <div className="space-y-6 pb-12">
      {/* CABEÇALHO DA PÁGINA */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-border/60 pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-gray-900 flex items-center gap-2.5">
            <Users className="h-7 w-7 text-[#DF5830]" />
            Módulo de Funcionários & Ponto
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Gestão de colaboradores, espelho de ponto eletrônico, folha de pagamento e dívidas
            contratuais.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            onClick={() => handleOpenFuncionarioModal()}
            className="bg-[#DF5830] hover:bg-[#c94b26] text-white shadow-xs font-semibold gap-1.5"
          >
            <Plus className="h-4 w-4" />
            Novo Funcionário
          </Button>
        </div>
      </div>

      {/* TABS DE NAVEGAÇÃO DO MÓDULO */}
      <Tabs value={activeTab} onValueChange={(v: any) => setActiveTab(v)} className="space-y-5">
        <TabsList className="bg-muted/60 p-1 border border-border/50">
          <TabsTrigger value="folha" className="gap-2 font-semibold">
            <FileSpreadsheet className="h-4 w-4" />
            Espelho da Folha
          </TabsTrigger>
          <TabsTrigger value="funcionarios" className="gap-2 font-semibold">
            <Users className="h-4 w-4" />
            Colaboradores ({funcionarios.length})
          </TabsTrigger>
          <TabsTrigger value="dividas" className="gap-2 font-semibold">
            <TrendingDown className="h-4 w-4" />
            Dívidas & Vales ({dividas.length})
          </TabsTrigger>
          <TabsTrigger value="estacoes" className="gap-2 font-semibold">
            <ShieldCheck className="h-4 w-4" />
            Estações de Ponto ({estacoes.length})
          </TabsTrigger>
          <TabsTrigger value="folhas" className="gap-2 font-semibold">
            <Receipt className="h-4 w-4" />
            Histórico Fechamentos
          </TabsTrigger>
          <TabsTrigger value="checklists" className="gap-2 font-semibold">
            <ListChecks className="h-4 w-4" />
            Checklists ({checklists.length})
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: ESPELHO DA FOLHA (REPLICAÇÃO EXATA DA PLANILHA) */}
        <TabsContent value="folha" className="space-y-6 focus-visible:outline-none">
          {/* BARRA DE CONTROLE: SELEÇÃO DE COLABORADOR E PERÍODO */}
          <Card className="border border-border/80 bg-white shadow-xs">
            <CardContent className="pt-4 pb-4">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-gray-700">Colaborador</Label>
                  <Select value={selectedFuncionarioId} onValueChange={setSelectedFuncionarioId}>
                    <SelectTrigger className="h-10 bg-white font-medium">
                      <SelectValue placeholder="Selecione o funcionário..." />
                    </SelectTrigger>
                    <SelectContent>
                      {funcionarios.map((f) => (
                        <SelectItem key={f.id} value={f.id}>
                          {f.nome} ({f.cargo || 'Geral'})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-gray-700">Início do Período</Label>
                  <Input
                    type="date"
                    value={periodoInicio}
                    onChange={(e) => setPeriodoInicio(e.target.value)}
                    className="h-10 bg-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-gray-700">Fim do Período</Label>
                  <Input
                    type="date"
                    value={periodoFim}
                    onChange={(e) => setPeriodoFim(e.target.value)}
                    className="h-10 bg-white"
                  />
                </div>

                <div className="flex gap-2">
                  <Button
                    onClick={() => handleOpenPontoModal()}
                    variant="outline"
                    className="h-10 border-border font-semibold gap-1 text-xs shrink-0"
                  >
                    <Plus className="h-3.5 w-3.5 text-[#DF5830]" />
                    Ponto
                  </Button>
                  <Button
                    onClick={() => setIsFecharFolhaModalOpen(true)}
                    disabled={periodoTentativaQuitado}
                    title={
                      periodoTentativaQuitado
                        ? 'Período já quitado'
                        : validacaoFechamento.temPendencias
                          ? 'Realizar pagamento (colaborador confirmará depois)'
                          : 'Fechar e pagar folha'
                    }
                    className={`h-10 text-white font-bold gap-1.5 text-xs shadow-xs flex-1 ${
                      !periodoTentativaQuitado
                        ? 'bg-emerald-600 hover:bg-emerald-700'
                        : 'bg-gray-400 cursor-not-allowed opacity-75'
                    }`}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {validacaoFechamento.temPendencias ? 'Pagar & Notificar' : 'Fechar Folha'}
                  </Button>{' '}
                </div>
              </div>

              {/* Parâmetros do Colaborador Selecionado */}
              {funcionarioAtual && (
                <div className="mt-3 pt-3 border-t border-border/50 flex flex-wrap items-center justify-between gap-4 text-xs text-muted-foreground">
                  <div className="flex items-center gap-4">
                    <span>
                      <strong className="text-gray-900">Base Salarial:</strong>{' '}
                      {formatCurrency(funcionarioAtual.salario_base ?? 1760)}
                    </span>
                    <span>
                      <strong className="text-gray-900">Dias/Mês:</strong>{' '}
                      {funcionarioAtual.dias_mes ?? 22}
                    </span>
                    <span>
                      <strong className="text-gray-900">Horas/Dia:</strong>{' '}
                      {funcionarioAtual.horas_dia ?? 8}
                    </span>
                    <span>
                      <strong className="text-gray-900">Valor Hora:</strong>{' '}
                      <span className="font-bold text-[#DF5830]">
                        {formatCurrency(funcionarioAtual.valor_hora)}
                      </span>
                    </span>
                    <span>
                      <strong className="text-gray-900">Almoço conta:</strong>{' '}
                      {funcionarioAtual.hora_almoco_conta ? 'Sim' : 'Não'}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-gray-900 font-semibold">Ciclo:</span>
                    <Badge variant="outline" className="capitalize">
                      {funcionarioAtual.ciclo_pagamento}
                    </Badge>
                  </div>
                </div>
              )}

              {/* AVISO DE CONFERÊNCIA DO FUNCIONÁRIO (REGRA 4 INVERTIDA) */}
              {espelhoFolha && (
                <div className="mt-3 pt-3 border-t border-border/50 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {!validacaoFechamento.temPendencias ? (
                      <Badge className="bg-emerald-100 text-emerald-800 border-emerald-300 gap-1 text-xs py-1">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        Todas as {validacaoFechamento.totalDiasTrabalhados} datas trabalhadas
                        confirmadas pelo funcionário
                      </Badge>
                    ) : (
                      <Badge
                        variant="outline"
                        className="bg-amber-50 text-amber-900 border-amber-300 gap-1.5 text-xs py-1"
                      >
                        <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                        Aguardando confirmação do colaborador (
                        {validacaoFechamento.totalDiasConfirmados} de{' '}
                        {validacaoFechamento.totalDiasTrabalhados} confirmados)
                      </Badge>
                    )}
                  </div>

                  {validacaoFechamento.temPendencias && (
                    <span className="text-[11px] text-muted-foreground">
                      O pagamento pode ser realizado agora sem bloqueio; a notificação será enviada
                      ao colaborador para conferência posterior.
                    </span>
                  )}
                </div>
              )}

              {/* AVISO CASO SEJA SELECIONADO PERÍODO JÁ QUITADO */}
              {periodoTentativaQuitado && (
                <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 flex items-start gap-2">
                  <Info className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold">Este período já está coberto por folha quitada!</p>
                    <p className="text-amber-800 mt-0.5">
                      Conforme a regra do sistema, períodos fechados e quitados vivem exclusivamente
                      no{' '}
                      <button
                        onClick={() => setActiveTab('folhas')}
                        className="underline font-bold text-amber-950 hover:text-black"
                      >
                        Histórico de Fechamentos
                      </button>{' '}
                      e não podem ser reabertos.
                    </p>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* ESPELHO PRINCIPAL IDÊNTICO À PLANILHA OFICIAL */}
          {espelhoFolha ? (
            <div className="space-y-6">
              {/* CARTÃO DA PLANILHA */}
              <div className="rounded-2xl border border-gray-300 bg-white shadow-sm overflow-hidden font-sans">
                {/* CABEÇALHO DO ESPELHO COM O NOME DO FUNCIONÁRIO */}
                <div className="bg-gray-100/80 px-6 py-3 border-b border-gray-300 flex items-center justify-between">
                  <div className="text-center w-full">
                    <h2 className="text-xl font-bold tracking-tight text-gray-900">
                      {funcionarioAtual?.nome}
                    </h2>
                    <span className="text-xs text-muted-foreground">
                      Período de {formatarDataExtensoPlanilha(periodoInicio)} até{' '}
                      {formatarDataExtensoPlanilha(periodoFim)}
                    </span>
                  </div>
                </div>

                {/* TABELA DE DIAS TRABALHADOS (EXATAMENTE AS COLUNAS DA PLANILHA) */}
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="border-b border-gray-300 bg-gray-50 text-gray-700 font-bold uppercase tracking-wider text-[11px]">
                        <th className="py-2.5 px-4">Dia</th>
                        <th className="py-2.5 px-3 text-center">H.Entrada</th>
                        <th className="py-2.5 px-3 text-center">H.Saída</th>
                        <th className="py-2.5 px-3 text-center">H.Total</th>
                        <th className="py-2.5 px-3 text-right">Conv.H.em.$</th>
                        <th className="py-2.5 px-4 text-right">$.Total.Dia</th>
                        <th className="py-2.5 px-3 text-center">Origem / Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                      {espelhoFolha.pontos.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-6 text-center text-muted-foreground">
                            Nenhum ponto registrado no período selecionado.
                          </td>
                        </tr>
                      ) : (
                        espelhoFolha.pontos.map((p) => (
                          <tr key={p.id || p.data} className="hover:bg-gray-50/60 transition">
                            <td className="py-2.5 px-4 font-medium text-gray-900">
                              {p.diaSemanaFormatado}{' '}
                              {p.id && statusPontosEspelho[p.id] === 'pago' ? (
                                <Badge
                                  variant="outline"
                                  className="ml-1 align-middle text-[9px] font-semibold text-emerald-700 bg-emerald-50 border-emerald-300"
                                  title="Ponto coberto por folha já quitada"
                                >
                                  Pago
                                </Badge>
                              ) : (
                                <Badge
                                  variant="outline"
                                  className="ml-1 align-middle text-[9px] font-semibold text-sky-700 bg-sky-50 border-sky-300"
                                  title="Ponto do período em aberto"
                                >
                                  Em aberto
                                </Badge>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono">{p.entrada}</td>
                            <td className="py-2.5 px-3 text-center font-mono">
                              {p.saida || (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] text-amber-700 border-amber-300"
                                >
                                  Em aberto
                                </Badge>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono font-semibold">
                              {p.horasFormatadas}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono">
                              {p.horasDecimais.toFixed(2).replace('.', ',')}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono font-bold text-gray-900">
                              {formatCurrency(p.valorTotalDia)}
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <div className="flex items-center justify-center gap-1">
                                {p.origem === 'fora_do_local' && (
                                  <Badge
                                    variant="outline"
                                    className="text-[9px] text-amber-800 bg-amber-50 border-amber-300"
                                    title="Batida registrada fora da estação QR (histórico)"
                                  >
                                    Fora do local
                                  </Badge>
                                )}
                                {p.editadoPor && (
                                  <Badge
                                    variant="secondary"
                                    className="text-[9px]"
                                    title={`Editado por ${p.editadoPor}`}
                                  >
                                    Editado
                                  </Badge>
                                )}
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-6 w-6 text-muted-foreground hover:text-foreground"
                                  onClick={() => {
                                    const original = pontos.find((item) => item.id === p.id)
                                    if (original) handleOpenPontoModal(original)
                                  }}
                                >
                                  <Edit2 className="h-3 w-3" />
                                </Button>
                                {p.id && (
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-6 w-6 text-red-500 hover:text-red-700"
                                    onClick={() => handleExcluirPonto(p.id!)}
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </Button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                    {/* LINHA DE TOTAL MONETÁRIO TRABALHADO */}
                    <tfoot>
                      <tr className="bg-gray-100/90 font-bold text-gray-900 border-t-2 border-gray-300">
                        <td colSpan={5} className="py-2.5 px-4 text-right uppercase tracking-wider">
                          Total Monetário Trabalhado
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono text-sm text-[#DF5830]">
                          {formatCurrency(espelhoFolha.totalMonetarioTrabalhado)}
                        </td>
                        <td></td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {/* BLOCO VERDE: DESCONTOS SEMANAIS (CONFORME PRINT DA PLANILHA) */}
                <div className="bg-[#107C41] text-white px-4 py-2 font-bold text-xs uppercase tracking-wider text-center">
                  Descontos Semanais
                </div>

                <div className="p-4 bg-white space-y-3 text-xs border-b border-gray-300">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2">
                    {/* Linhas de Dívidas com Percentual */}
                    {espelhoFolha.descontosDividas.map((d) => (
                      <div
                        key={d.dividaId}
                        className="flex items-center justify-between border-b border-dashed border-gray-200 py-1"
                      >
                        <span className="text-gray-700">
                          {d.descricao} = {d.percentual}% do pagamento:
                        </span>
                        <span className="font-mono font-bold text-gray-900">
                          {formatCurrency(d.valorAbatido)}
                        </span>
                      </div>
                    ))}

                    {/* Saldo Negativo da Semana Passada (Arrastado da folha anterior) */}
                    <div className="flex items-center justify-between border-b border-dashed border-gray-200 py-1">
                      <span className="text-gray-700">Saldo negativo da semana passada:</span>
                      <div className="flex items-center gap-1 font-mono font-bold text-gray-900">
                        <span>R$</span>
                        <input
                          type="number"
                          step="0.01"
                          value={saldoNegativoAnteriorInput}
                          onChange={(e) => setSaldoNegativoAnteriorInput(e.target.value)}
                          className="w-24 text-right font-mono font-bold text-gray-900 border border-gray-300 rounded px-1.5 py-0.5"
                        />
                      </div>
                    </div>

                    {/* Descontos Avulsos (Vales, etc.) */}
                    {espelhoFolha.outrosDescontos.map((desc, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between border-b border-dashed border-gray-200 py-1"
                      >
                        <span className="text-gray-700">{desc.descricao}:</span>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-gray-900">
                            {formatCurrency(desc.valor)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoverDescontoAvulso(idx)}
                            className="text-red-500 hover:text-red-700"
                          >
                            ×
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* FORMULÁRIO RÁPIDO PARA ADICIONAR VALE / OUTRA DESPESA */}
                  <form
                    onSubmit={handleAdicionarDescontoAvulso}
                    className="flex items-center gap-2 pt-2 border-t border-gray-100"
                  >
                    <span className="text-[11px] font-bold text-gray-500 uppercase">
                      + Despesa/Vale:
                    </span>
                    <Input
                      placeholder="Descrição (ex: Vale transporte, Adiantamento...)"
                      value={novoDescontoDesc}
                      onChange={(e) => setNovoDescontoDesc(e.target.value)}
                      className="h-7 text-xs flex-1"
                    />
                    <Input
                      placeholder="Valor (R$)"
                      value={novoDescontoValor}
                      onChange={(e) => setNovoDescontoValor(e.target.value)}
                      className="h-7 text-xs w-28 text-right font-mono"
                    />
                    <Button type="submit" size="sm" variant="outline" className="h-7 text-xs">
                      Adicionar
                    </Button>
                  </form>
                </div>

                {/* BLOCO ROXO / TOTALIZADOR: DÍVIDA SEMANAL E A RECEBER (EXATAMENTE COMO O PRINT) */}
                <div className="bg-gray-50 p-4 border-b border-gray-300 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    {/* Dívida Semanal */}
                    <div className="flex items-center gap-3">
                      <span className="font-bold text-gray-700 text-sm">Dívida Semanal:</span>
                      <div className="rounded bg-[#8E7CC3] text-white px-4 py-1.5 font-mono font-bold text-base shadow-xs">
                        {formatCurrency(espelhoFolha.totalDescontos)}
                      </div>
                    </div>

                    {/* A Receber (Destaque Vermelho quando negativo) */}
                    <div className="flex items-center gap-3">
                      <span className="font-bold text-gray-700 text-sm">A receber:</span>
                      <div
                        className={`rounded px-4 py-1.5 font-mono font-extrabold text-base shadow-xs ${
                          espelhoFolha.estaNegativo
                            ? 'bg-red-600 text-white'
                            : 'bg-emerald-600 text-white'
                        }`}
                      >
                        {espelhoFolha.estaNegativo
                          ? `-R$ ${Math.abs(espelhoFolha.aReceber).toFixed(2).replace('.', ',')}`
                          : formatCurrency(espelhoFolha.aReceber)}
                      </div>
                    </div>
                  </div>

                  {/* Dívida (-) Pag. Note / Saldo Atual da Dívida */}
                  {espelhoFolha.descontosDividas.map((d) => (
                    <div key={d.dividaId} className="flex items-center gap-3 pt-1 text-xs">
                      <span className="font-bold text-gray-700">Dívida(-)Pag. {d.descricao}:</span>
                      <span className="font-mono text-base font-black text-gray-900">
                        {formatCurrency(d.saldoAtual)}
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        (reduzirá para {formatCurrency(d.novoSaldoProjetado)} ao quitar a folha)
                      </span>
                    </div>
                  ))}
                </div>

                {/* RODAPÉ: PIX DO FUNCIONÁRIO E STATUS DE PAGAMENTO */}
                <div className="bg-white px-4 py-3 flex flex-wrap items-center justify-between gap-4 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-gray-700">Chave Pix:</span>
                    <span className="font-mono bg-gray-100 px-2 py-0.5 rounded text-gray-900 font-semibold select-all">
                      {funcionarioAtual?.pix || '(Pix não cadastrado)'}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="font-bold text-gray-700">Status Pagamento:</span>
                    <Badge
                      variant="outline"
                      className="border-amber-300 text-amber-800 bg-amber-50 font-bold"
                    >
                      Aguardando fechamento
                    </Badge>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="p-8 text-center bg-white rounded-xl border border-border text-muted-foreground">
              Selecione um funcionário para visualizar o espelho da folha.
            </div>
          )}
        </TabsContent>

        {/* TAB 2: GESTÃO DE COLABORADORES */}
        <TabsContent value="funcionarios" className="space-y-4 focus-visible:outline-none">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {funcionarios.map((func) => (
              <Card key={func.id} className="border border-border/80 bg-white shadow-xs">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between">
                    <div>
                      <CardTitle className="text-base font-bold text-gray-900">
                        {func.nome}
                      </CardTitle>
                      <CardDescription>{func.cargo || 'Colaborador Geral'}</CardDescription>
                    </div>
                    <Badge variant={func.ativo ? 'default' : 'secondary'}>
                      {func.ativo ? 'Ativo' : 'Inativo'}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2.5 text-xs">
                  <div className="flex justify-between py-1 border-b border-border/40">
                    <span className="text-muted-foreground">Valor da Hora:</span>
                    <span className="font-mono font-bold text-[#DF5830]">
                      {formatCurrency(func.valor_hora)}
                    </span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-border/40">
                    <span className="text-muted-foreground">Base Salarial:</span>
                    <span className="font-mono">{formatCurrency(func.salario_base ?? 1760)}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-border/40">
                    <span className="text-muted-foreground">Ciclo:</span>
                    <span className="capitalize font-semibold">{func.ciclo_pagamento}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-border/40">
                    <span className="text-muted-foreground">Chave Pix:</span>
                    <span className="font-mono">{func.pix || 'Não informado'}</span>
                  </div>

                  <div className="flex gap-2 pt-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleOpenFuncionarioModal(func)}
                      className="flex-1 text-xs"
                    >
                      Editar
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSelectedFuncionarioId(func.id)
                        setActiveTab('folha')
                      }}
                      className="flex-1 text-xs text-[#DF5830] border-[#DF5830]/30 hover:bg-[#DF5830]/10"
                    >
                      Ver Folha
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        {/* TAB 3: DÍVIDAS E ADIANTAMENTOS COM PERCENTUAIS */}
        <TabsContent value="dividas" className="space-y-4 focus-visible:outline-none">
          <div className="flex items-center justify-between">
            <p className="text-xs text-muted-foreground">
              Cada dívida possui um percentual de abatimento automático sobre o ganho da folha (ex:
              Notebook = 60%; vales avulsos = 100%).
            </p>
            <Button
              onClick={() => handleOpenDividaModal()}
              className="bg-[#DF5830] hover:bg-[#c94b26] text-white text-xs font-semibold gap-1.5"
            >
              <Plus className="h-3.5 w-3.5" />
              Nova Dívida / Acordo
            </Button>
          </div>

          <div className="rounded-xl border border-border/80 bg-white overflow-hidden shadow-xs">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-border bg-gray-50 text-gray-700 font-bold uppercase text-[11px]">
                  <th className="py-2.5 px-4">Funcionário</th>
                  <th className="py-2.5 px-4">Descrição da Dívida</th>
                  <th className="py-2.5 px-3 text-right">Valor Inicial</th>
                  <th className="py-2.5 px-3 text-right">Saldo Atual</th>
                  <th className="py-2.5 px-3 text-center">% Abatimento</th>
                  <th className="py-2.5 px-3 text-center">Status</th>
                  <th className="py-2.5 px-4 text-center">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {dividas.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-muted-foreground">
                      Nenhuma dívida cadastrada para este colaborador.
                    </td>
                  </tr>
                ) : (
                  dividas.map((d) => {
                    const func = funcionarios.find((f) => f.id === d.funcionario)
                    return (
                      <tr key={d.id} className="hover:bg-gray-50/50">
                        <td className="py-2.5 px-4 font-semibold text-gray-900">
                          {func?.nome || 'Geral'}
                        </td>
                        <td className="py-2.5 px-4 text-gray-800">{d.descricao}</td>
                        <td className="py-2.5 px-3 text-right font-mono">
                          {formatCurrency(d.valor_total)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-red-600">
                          {formatCurrency(d.saldo_atual)}
                        </td>
                        <td className="py-2.5 px-3 text-center font-bold">
                          {d.percentual_abatimento}%
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <Badge variant={d.ativa && d.saldo_atual > 0 ? 'default' : 'secondary'}>
                            {d.ativa && d.saldo_atual > 0 ? 'Em Aberto' : 'Quitada'}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-4 text-center">
                          <div className="flex items-center justify-center gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6"
                              onClick={() => handleOpenDividaModal(d)}
                            >
                              <Edit2 className="h-3 w-3" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6 text-red-500 hover:text-red-700"
                              onClick={() => handleExcluirDivida(d.id)}
                            >
                              <Trash2 className="h-3 w-3" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </TabsContent>

        {/* TAB 4: ESTAÇÕES DE PONTO (APARELHO AUTORIZADO — SEM QR, SEM TOKEN) */}
        <TabsContent value="estacoes" className="space-y-4 focus-visible:outline-none">
          <p className="text-xs text-muted-foreground max-w-3xl">
            Cada estação funciona apenas em um aparelho autorizado. Autorize o aparelho que ficará
            fixo na estação: ele guarda uma chave própria (header X-Estacao-Chave) e dispensa QR ou
            token diário. Se outro aparelho estiver autorizado, ele deixa de funcionar na hora.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {estacoes.map((est) => (
              <Card key={est.id} className="border border-border/80 bg-white shadow-xs">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between">
                    <div>
                      <CardTitle className="text-base font-bold text-gray-900">
                        {est.nome}
                      </CardTitle>
                      <CardDescription>
                        {est.local_descricao || 'Estação física na empresa'}
                      </CardDescription>
                    </div>
                    <Badge variant={est.ativa ? 'default' : 'secondary'}>
                      {est.ativa ? 'Ativa' : 'Inativa'}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="rounded-xl border border-border/70 bg-gray-50 p-3 space-y-1">
                    {est.aparelho_autorizado_em ? (
                      <>
                        <p className="text-xs font-semibold text-emerald-800 flex items-center gap-1.5">
                          <ShieldCheck className="h-4 w-4 text-emerald-600" />
                          Aparelho autorizado
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {est.aparelho_descricao || 'Sem descrição'} em{' '}
                          {formatarDataHora(est.aparelho_autorizado_em)}
                          {est.aparelho_ultimo_uso
                            ? ` · último uso ${formatarDataHora(est.aparelho_ultimo_uso)}`
                            : ''}
                        </p>
                      </>
                    ) : (
                      <p className="text-xs font-semibold text-amber-800 flex items-center gap-1.5">
                        <AlertTriangle className="h-4 w-4 text-amber-600" />
                        Nenhum aparelho autorizado
                      </p>
                    )}
                  </div>

                  {podeGerenciarAparelho && (
                    <div className="flex flex-col gap-2">
                      <Button
                        onClick={() => abrirAutorizarAparelho(est)}
                        className="w-full bg-[#DF5830] hover:bg-[#c94b26] text-white text-xs font-bold gap-1.5"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Autorizar ESTE aparelho
                      </Button>
                      {est.aparelho_autorizado_em && (
                        <Button
                          onClick={() => revogarAparelho(est)}
                          disabled={revogandoAparelhoId === est.id}
                          variant="outline"
                          className="w-full text-xs font-bold gap-1.5 border-red-200 text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Revogar aparelho
                        </Button>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
            {estacoes.length === 0 && (
              <p className="text-sm text-muted-foreground">Nenhuma estação cadastrada.</p>
            )}
          </div>
        </TabsContent>

        {/* TAB 5: HISTÓRICO DE FOLHAS FECHADAS (REGRAS 2 E 3) */}
        <TabsContent value="folhas" className="space-y-4 focus-visible:outline-none">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-gray-900">
                Histórico de Fechamentos Concluídos
              </h3>
              <p className="text-xs text-muted-foreground">
                Folhas quitadas são imutáveis (pagamentos já realizados). Para qualquer divergência,
                lance um ajuste no período aberto.
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleAbrirModalDivergencia()}
              className="text-xs font-semibold gap-1.5 border-amber-300 text-amber-900 hover:bg-amber-50"
            >
              <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
              Lançar Divergência Passada
            </Button>
          </div>

          <div className="rounded-xl border border-border/80 bg-white overflow-hidden shadow-xs">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-border bg-gray-50 text-gray-700 font-bold uppercase text-[11px]">
                  <th className="py-2.5 px-4">Período</th>
                  <th className="py-2.5 px-4">Funcionário</th>
                  <th className="py-2.5 px-3 text-right">Ganho Total</th>
                  <th className="py-2.5 px-3 text-right">Dívida Semanal</th>
                  <th className="py-2.5 px-3 text-right">Valor Pago / A Receber</th>
                  <th className="py-2.5 px-3 text-center">Status & Quitação</th>
                  <th className="py-2.5 px-4 text-center">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {folhas.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-muted-foreground">
                      Nenhuma folha fechada encontrada.
                    </td>
                  </tr>
                ) : (
                  folhas.map((f) => {
                    const dataQuitacaoFormatada = f.data_quitacao
                      ? formatarDataDDMMAAAA(f.data_quitacao)
                      : '—'
                    const dataQuitacaoCurta = f.data_quitacao
                      ? formatarDataDDMM(f.data_quitacao)
                      : ''

                    return (
                      <tr key={f.id} className="hover:bg-gray-50/50">
                        <td className="py-2.5 px-4 font-mono font-semibold">
                          {formatarDataDDMMAAAA(f.periodo_inicio)} até{' '}
                          {formatarDataDDMMAAAA(f.periodo_fim)}
                        </td>
                        <td className="py-2.5 px-4 font-semibold text-gray-900">
                          {f.expand?.funcionario?.nome || funcionarioAtual?.nome}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-gray-900">
                          {formatCurrency(f.ganho_total)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono">
                          {formatCurrency(f.divida_semanal)}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono font-bold ${
                            f.a_receber < 0 ? 'text-red-600' : 'text-emerald-700'
                          }`}
                        >
                          {formatCurrency(f.a_receber)}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <div className="flex flex-col items-center gap-1">
                            {f.quitada ? (
                              <Badge className="bg-emerald-600 hover:bg-emerald-600 text-white font-semibold text-[10px] gap-1">
                                ✅ Quitada em {dataQuitacaoCurta || dataQuitacaoFormatada}
                              </Badge>
                            ) : (
                              <Badge
                                variant="outline"
                                className="border-amber-300 text-amber-800 bg-amber-50"
                              >
                                Em aberto
                              </Badge>
                            )}

                            {f.quitada &&
                              (f.status_conferencia_colaborador === 'confirmado' ? (
                                <Badge
                                  variant="outline"
                                  className="text-[9px] bg-emerald-50 text-emerald-800 border-emerald-300"
                                >
                                  Conferido pelo colaborador
                                </Badge>
                              ) : f.status_conferencia_colaborador === 'divergente' ? (
                                <Badge
                                  variant="outline"
                                  className="text-[9px] bg-red-50 text-red-800 border-red-300"
                                >
                                  Divergência apontada
                                </Badge>
                              ) : (
                                <Badge
                                  variant="outline"
                                  className="text-[9px] bg-amber-50 text-amber-800 border-amber-300"
                                >
                                  Aguardando confirmação do colaborador
                                </Badge>
                              ))}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleVerHistoricoPeriodo(f)}
                              className="h-7 text-xs font-semibold gap-1 text-gray-800 hover:bg-gray-100"
                            >
                              <Eye className="h-3.5 w-3.5 text-[#DF5830]" />
                              Ver histórico do período
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              title="Apontar divergência para este pagamento"
                              onClick={() => handleAbrirModalDivergencia(f)}
                              className="h-7 text-xs text-amber-800 hover:bg-amber-100"
                            >
                              Divergência
                            </Button>
                          </div>
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* BANNER VERDE NO RODAPÉ DO HISTÓRICO COM O STATUS REAL (REGRA 2) */}
          {folhas.length > 0 && (
            <div className="rounded-xl border border-emerald-300 bg-emerald-50/80 p-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-emerald-950">
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 rounded-full bg-emerald-600 text-white flex items-center justify-center font-bold shrink-0">
                  ✓
                </div>
                <div>
                  <p className="font-bold text-sm">
                    {folhas.filter((f) => f.quitada).length} fechamento(s) quitado(s) com
                    imutabilidade garantida
                  </p>
                  <p className="text-xs text-emerald-800">
                    Última quitação:{' '}
                    {folhas[0]?.data_quitacao
                      ? `✅ Quitada em ${formatarDataDDMM(folhas[0].data_quitacao)} (${formatarDataDDMMAAAA(folhas[0].data_quitacao)})`
                      : 'Sem registro de data'}
                  </p>
                </div>
              </div>

              <div className="text-xs text-emerald-900 flex items-center gap-1 font-semibold">
                <Lock className="h-4 w-4 text-emerald-700" />
                Registros protegidos contra reabertura
              </div>
            </div>
          )}
        </TabsContent>

        {/* TAB CHECKLISTS: funções, checklists e histórico de execuções */}
        <TabsContent value="checklists" className="space-y-6 focus-visible:outline-none">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-gray-900 flex items-center gap-2">
                <ListChecks className="h-5 w-5 text-[#DF5830]" />
                Checklists Diários por Função
              </h3>
              <p className="text-sm text-muted-foreground">
                Crie funções, monte checklists com itens e períodos e veja quem os recebe. O
                funcionário executa no check-in do Ponto Eletrônico.
              </p>
            </div>
            <Button
              onClick={() => handleOpenChecklistModal()}
              className="bg-[#DF5830] hover:bg-[#c94b26] text-white"
            >
              <Plus className="h-4 w-4 mr-1" /> Novo Checklist
            </Button>
          </div>

          {/* FUNÇÕES */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <Briefcase className="h-4 w-4 text-[#DF5830]" /> Funções
              </CardTitle>
              <CardDescription>
                Cargos usados para atribuir checklists aos funcionários.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex gap-2">
                <Input
                  value={novoNomeFuncao}
                  onChange={(e) => setNovoNomeFuncao(e.target.value)}
                  placeholder={
                    editingFuncaoId ? 'Editando função...' : 'Nova função (ex: Costureira)'
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      handleSalvarFuncao()
                    }
                  }}
                />
                <Button
                  onClick={handleSalvarFuncao}
                  className="bg-[#DF5830] hover:bg-[#c94b26] text-white"
                >
                  {editingFuncaoId ? 'Salvar' : 'Criar'}
                </Button>
                {editingFuncaoId && (
                  <Button
                    variant="outline"
                    onClick={() => {
                      setEditingFuncaoId(null)
                      setNovoNomeFuncao('')
                    }}
                  >
                    Cancelar
                  </Button>
                )}
              </div>
              {funcoes.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhuma função cadastrada.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {funcoes.map((fn) => (
                    <div
                      key={fn.id}
                      className="flex items-center gap-2 rounded-full border border-border bg-[#FBF9F7] pl-3 pr-1 py-1"
                    >
                      <span className="text-xs font-semibold text-gray-800">{fn.nome}</span>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6"
                        onClick={() => {
                          setEditingFuncaoId(fn.id)
                          setNovoNomeFuncao(fn.nome)
                        }}
                      >
                        <Pencil className="h-3 w-3" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 text-red-600"
                        onClick={() => handleExcluirFuncao(fn.id)}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* CHECKLISTS */}
          {checklists.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                Nenhum checklist criado ainda.
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {checklists.map((cl) => {
                const recebem = funcionariosDoChecklist(cl)
                return (
                  <Card key={cl.id}>
                    <CardHeader className="pb-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <CardTitle className="text-sm font-bold">{cl.nome}</CardTitle>
                          <CardDescription className="text-xs">
                            {formatarPeriodoChecklist(cl)} ·{' '}
                            {(cl.funcoes || [])
                              .map((id) => funcoes.find((f) => f.id === id)?.nome)
                              .filter(Boolean)
                              .join(', ') || 'sem função'}
                          </CardDescription>
                        </div>
                        <div className="flex gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            onClick={() => handleOpenChecklistModal(cl)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-red-600"
                            onClick={() => handleExcluirChecklist(cl.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      <ul className="space-y-1">
                        {(cl.itens || []).map((item, idx) => (
                          <li key={idx} className="text-xs text-gray-700 flex items-center gap-2">
                            <span className="h-1.5 w-1.5 rounded-full bg-[#DF5830] shrink-0" />
                            {item.texto}
                          </li>
                        ))}
                        {(cl.itens || []).length === 0 && (
                          <li className="text-xs text-muted-foreground">Sem itens.</li>
                        )}
                      </ul>
                      <div className="pt-1 border-t border-border/50 text-xs text-gray-600">
                        <span className="font-semibold">Recebem:</span>{' '}
                        {recebem.length === 0 ? (
                          <span className="text-muted-foreground">
                            ninguém (sem funções em comum)
                          </span>
                        ) : (
                          recebem.map((f) => f.nome).join(', ')
                        )}
                      </div>
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          )}

          {/* HISTÓRICO DE EXECUÇÕES POR FUNCIONÁRIO/DATA */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <History className="h-4 w-4 text-[#DF5830]" /> Execuções por Funcionário / Data
              </CardTitle>
              <CardDescription>
                Status das execuções dos checklists (badge: concluído, parcial ou não feito).
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-center gap-2 max-w-xs">
                <Label className="text-xs font-semibold shrink-0">Data</Label>
                <Input
                  type="date"
                  value={dataExecucoes}
                  onChange={(e) => setDataExecucoes(e.target.value)}
                />
              </div>
              {(() => {
                const doDia = execucoesChecklist.filter((ex) => ex.data === dataExecucoes)
                if (doDia.length === 0) {
                  return (
                    <p className="text-sm text-muted-foreground">
                      Nenhuma execução registrada nesta data.
                    </p>
                  )
                }
                const porFuncionario = new Map<string, FuncionarioChecklistExecucaoRecord[]>()
                for (const ex of doDia) {
                  const lista = porFuncionario.get(ex.funcionario) || []
                  lista.push(ex)
                  porFuncionario.set(ex.funcionario, lista)
                }
                return (
                  <div className="space-y-2">
                    {[...porFuncionario.entries()].map(([funcId, lista]) => {
                      const nome =
                        funcionarios.find((f) => f.id === funcId)?.nome || `(${funcId.slice(0, 6)})`
                      return (
                        <div
                          key={funcId}
                          className="rounded-lg border border-border/60 bg-[#FBF9F7] p-3 space-y-2"
                        >
                          <p className="text-xs font-bold text-gray-900">{nome}</p>
                          <div className="space-y-1.5">
                            {lista.map((ex) => {
                              const status = calcularStatusExecucao(ex.itens)
                              const template = checklists.find((c) => c.id === ex.checklist)
                              return (
                                <div
                                  key={ex.id}
                                  className="flex items-center justify-between text-xs rounded-md bg-white border border-border/50 px-2.5 py-1.5"
                                >
                                  <span className="truncate">
                                    {template?.nome || '(checklist excluído)'}
                                    <span className="text-muted-foreground ml-1">
                                      ({contarItensPendentes(ex.itens)} pendente
                                      {contarItensPendentes(ex.itens) === 1 ? '' : 's'})
                                    </span>
                                  </span>
                                  <span
                                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                      status === 'concluido'
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : status === 'parcial'
                                          ? 'bg-amber-100 text-amber-800'
                                          : 'bg-red-100 text-red-800'
                                    }`}
                                  >
                                    {STATUS_EXECUCAO_LABELS[status]}
                                  </span>
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )
              })()}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
      <Dialog open={isFuncionarioModalOpen} onOpenChange={setIsFuncionarioModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold">
              {editingFuncionario ? 'Editar Funcionário' : 'Novo Funcionário'}
            </DialogTitle>
            <DialogDescription>
              Preencha os dados e parâmetros da base de cálculo deste colaborador.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSalvarFuncionario} className="space-y-3.5 text-xs">
            <div className="space-y-1">
              <Label className="font-semibold">Nome Completo</Label>
              <Input
                required
                value={funcForm.nome}
                onChange={(e) => setFuncForm({ ...funcForm, nome: e.target.value })}
                placeholder="Ex: Lara Silva"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="font-semibold">Cargo</Label>
                <Input
                  value={funcForm.cargo}
                  onChange={(e) => setFuncForm({ ...funcForm, cargo: e.target.value })}
                  placeholder="Ex: Costureira"
                />
              </div>

              <div className="space-y-1">
                <Label className="font-semibold">Ciclo de Pagamento</Label>
                <Select
                  value={funcForm.ciclo_pagamento}
                  onValueChange={(v: any) => setFuncForm({ ...funcForm, ciclo_pagamento: v })}
                >
                  <SelectTrigger className="bg-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="semanal">Semanal</SelectItem>
                    <SelectItem value="quinzenal">Quinzenal</SelectItem>
                    <SelectItem value="mensal">Mensal</SelectItem>
                    <SelectItem value="personalizado">Personalizado</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Aritmética Base Salarial */}
            <div className="rounded-xl border border-border/80 bg-gray-50/70 p-3 space-y-2.5">
              <span className="font-bold text-gray-900 block text-[11px] uppercase tracking-wider">
                Base de Cálculo (Fórmula da Planilha)
              </span>
              <div className="grid grid-cols-3 gap-2">
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">Salário Base (R$)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={funcForm.salario_base}
                    onChange={(e) =>
                      handleAtualizarBaseSalarial(
                        parseFloat(e.target.value) || 0,
                        funcForm.dias_mes,
                        funcForm.horas_dia,
                      )
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">Dias Mês</Label>
                  <Input
                    type="number"
                    value={funcForm.dias_mes}
                    onChange={(e) =>
                      handleAtualizarBaseSalarial(
                        funcForm.salario_base,
                        parseInt(e.target.value) || 1,
                        funcForm.horas_dia,
                      )
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">Horas/Dia</Label>
                  <Input
                    type="number"
                    value={funcForm.horas_dia}
                    onChange={(e) =>
                      handleAtualizarBaseSalarial(
                        funcForm.salario_base,
                        funcForm.dias_mes,
                        parseInt(e.target.value) || 1,
                      )
                    }
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <Label className="font-bold text-gray-800">Valor da Hora Final (R$):</Label>
                <div className="flex items-center gap-1">
                  <span className="font-mono font-bold text-sm text-[#DF5830]">
                    {formatCurrency(funcForm.valor_hora)}
                  </span>
                  <Input
                    type="number"
                    step="0.01"
                    className="w-20 h-7 text-right text-xs"
                    value={funcForm.valor_hora}
                    onChange={(e) =>
                      setFuncForm({
                        ...funcForm,
                        valor_hora: parseFloat(e.target.value) || 0,
                      })
                    }
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-1 border-t border-border/50">
                <Label className="text-[11px] text-gray-700">
                  Hora de almoço conta como trabalhada
                </Label>
                <Switch
                  checked={funcForm.hora_almoco_conta}
                  onCheckedChange={(c) => setFuncForm({ ...funcForm, hora_almoco_conta: c })}
                />
              </div>
            </div>

            {/* Funções para checklists (relation multi) */}
            <div className="space-y-1">
              <Label className="font-semibold">Funções (para checklists diários)</Label>
              {funcoes.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">
                  Nenhuma função cadastrada — crie na aba Checklists.
                </p>
              ) : (
                <div className="flex flex-wrap gap-3 pt-1">
                  {funcoes.map((fn) => (
                    <label
                      key={fn.id}
                      className="flex items-center gap-2 text-xs font-medium text-gray-700 cursor-pointer"
                    >
                      <Checkbox
                        checked={funcForm.funcoes.includes(fn.id)}
                        onCheckedChange={(c) =>
                          setFuncForm({
                            ...funcForm,
                            funcoes: c
                              ? [...funcForm.funcoes, fn.id]
                              : funcForm.funcoes.filter((id) => id !== fn.id),
                          })
                        }
                      />
                      {fn.nome}
                    </label>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="font-semibold">Chave Pix</Label>
                <Input
                  value={funcForm.pix}
                  onChange={(e) => setFuncForm({ ...funcForm, pix: e.target.value })}
                  placeholder="CPF, celular ou e-mail"
                />
              </div>

              {podeGerenciarAparelho && (
                <div className="space-y-1">
                  <Label htmlFor="func-pin" className="font-semibold">
                    {editingFuncionario ? 'Novo PIN (opcional)' : 'PIN Pessoal (opcional)'}
                  </Label>
                  <Input
                    id="func-pin"
                    type="password"
                    inputMode="numeric"
                    autoComplete="new-password"
                    maxLength={8}
                    value={funcForm.pin}
                    onChange={(e) =>
                      setFuncForm({
                        ...funcForm,
                        pin: e.target.value.replace(/\D/g, '').slice(0, 8),
                      })
                    }
                    placeholder={editingFuncionario ? 'Em branco = manter' : 'Ex: 1234'}
                  />
                  <p className="text-xs text-muted-foreground">4 a 8 números.</p>
                </div>
              )}
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsFuncionarioModalOpen(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" className="bg-[#DF5830] hover:bg-[#c94b26] text-white">
                Salvar Funcionário
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL: CADASTRAR / EDITAR CHECKLIST */}
      <Dialog open={isChecklistModalOpen} onOpenChange={setIsChecklistModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold">
              {editingChecklistId ? 'Editar Checklist' : 'Novo Checklist'}
            </DialogTitle>
            <DialogDescription>
              Defina nome, período (com campos condicionais), itens e as funções que o recebem.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3.5 text-xs">
            <div className="space-y-1">
              <Label className="font-semibold">Nome do Checklist</Label>
              <Input
                value={checklistForm.nome}
                onChange={(e) => setChecklistForm({ ...checklistForm, nome: e.target.value })}
                placeholder="Ex: Abertura da Loja"
              />
            </div>

            <div className="space-y-1">
              <Label className="font-semibold">Período</Label>
              <Select
                value={checklistForm.periodo}
                onValueChange={(v: PeriodoChecklist) =>
                  setChecklistForm({ ...checklistForm, periodo: v })
                }
              >
                <SelectTrigger className="bg-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PERIODOS_CHECKLIST.map((p) => (
                    <SelectItem key={p.valor} value={p.valor}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {checklistForm.periodo === 'semanal' && (
                <Select
                  value={String(checklistForm.dia_semana)}
                  onValueChange={(v) =>
                    setChecklistForm({ ...checklistForm, dia_semana: parseInt(v, 10) })
                  }
                >
                  <SelectTrigger className="bg-white mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DIAS_SEMANA_LABELS.map((label, idx) => (
                      <SelectItem key={idx} value={String(idx)}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {checklistForm.periodo === 'mensal' && (
                <Select
                  value={String(checklistForm.dia_mes)}
                  onValueChange={(v) =>
                    setChecklistForm({ ...checklistForm, dia_mes: parseInt(v, 10) })
                  }
                >
                  <SelectTrigger className="bg-white mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                      <SelectItem key={d} value={String(d)}>
                        Dia {d}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            <div className="space-y-1">
              <Label className="font-semibold">Funções que recebem</Label>
              {funcoes.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">
                  Nenhuma função cadastrada — crie funções antes.
                </p>
              ) : (
                <div className="flex flex-wrap gap-3 pt-1">
                  {funcoes.map((fn) => (
                    <label key={fn.id} className="flex items-center gap-2 cursor-pointer">
                      <Checkbox
                        checked={checklistForm.funcoes.includes(fn.id)}
                        onCheckedChange={(c) =>
                          setChecklistForm({
                            ...checklistForm,
                            funcoes: c
                              ? [...checklistForm.funcoes, fn.id]
                              : checklistForm.funcoes.filter((id) => id !== fn.id),
                          })
                        }
                      />
                      {fn.nome}
                    </label>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-1">
              <Label className="font-semibold">Itens</Label>
              <div className="flex gap-2">
                <Input
                  value={novoItemTexto}
                  onChange={(e) => setNovoItemTexto(e.target.value)}
                  placeholder="Ex: Ligar o ar-condicionado"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      if (novoItemTexto.trim()) {
                        setChecklistForm({
                          ...checklistForm,
                          itens: [...checklistForm.itens, { texto: novoItemTexto.trim() }],
                        })
                        setNovoItemTexto('')
                      }
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    if (novoItemTexto.trim()) {
                      setChecklistForm({
                        ...checklistForm,
                        itens: [...checklistForm.itens, { texto: novoItemTexto.trim() }],
                      })
                      setNovoItemTexto('')
                    }
                  }}
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
              <ul className="space-y-1">
                {checklistForm.itens.map((item, idx) => (
                  <li
                    key={idx}
                    className="flex items-center justify-between rounded-md border border-border/50 bg-[#FBF9F7] px-2.5 py-1.5"
                  >
                    <span className="text-xs text-gray-800">{item.texto}</span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 text-red-600"
                      onClick={() =>
                        setChecklistForm({
                          ...checklistForm,
                          itens: checklistForm.itens.filter((_, i) => i !== idx),
                        })
                      }
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </li>
                ))}
                {checklistForm.itens.length === 0 && (
                  <li className="text-[11px] text-muted-foreground">Nenhum item adicionado.</li>
                )}
              </ul>
            </div>

            <DialogFooter className="pt-2">
              <Button variant="outline" onClick={() => setIsChecklistModalOpen(false)}>
                Cancelar
              </Button>
              <Button
                onClick={handleSalvarChecklist}
                disabled={salvandoChecklist}
                className="bg-[#DF5830] hover:bg-[#c94b26] text-white"
              >
                {salvandoChecklist ? <RefreshCw className="h-4 w-4 animate-spin" /> : 'Salvar'}
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      {/* MODAL 2: CADASTRAR / EDITAR DÍVIDA */}
      <Dialog open={isDividaModalOpen} onOpenChange={setIsDividaModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold">
              {editingDivida ? 'Editar Dívida' : 'Nova Dívida / Adiantamento'}
            </DialogTitle>
            <DialogDescription>
              Defina a descrição, saldo e o percentual de desconto automático por folha.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSalvarDivida} className="space-y-3.5 text-xs">
            <div className="space-y-1">
              <Label className="font-semibold">Colaborador</Label>
              <Select
                value={dividaForm.funcionario}
                onValueChange={(v) => setDividaForm({ ...dividaForm, funcionario: v })}
              >
                <SelectTrigger className="bg-white">
                  <SelectValue placeholder="Selecione..." />
                </SelectTrigger>
                <SelectContent>
                  {funcionarios.map((f) => (
                    <SelectItem key={f.id} value={f.id}>
                      {f.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label className="font-semibold">Descrição do Bem / Adiantamento</Label>
              <Input
                required
                value={dividaForm.descricao}
                onChange={(e) => setDividaForm({ ...dividaForm, descricao: e.target.value })}
                placeholder="Ex: Notebook Dell, Celular corporativo, Empréstimo..."
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="font-semibold">Valor Total da Dívida (R$)</Label>
                <Input
                  type="number"
                  step="0.01"
                  required
                  value={dividaForm.valor_total}
                  onChange={(e) =>
                    setDividaForm({
                      ...dividaForm,
                      valor_total: parseFloat(e.target.value) || 0,
                      saldo_atual: editingDivida
                        ? dividaForm.saldo_atual
                        : parseFloat(e.target.value) || 0,
                    })
                  }
                />
              </div>

              <div className="space-y-1">
                <Label className="font-semibold">Saldo Devedor Atual (R$)</Label>
                <Input
                  type="number"
                  step="0.01"
                  required
                  value={dividaForm.saldo_atual}
                  onChange={(e) =>
                    setDividaForm({
                      ...dividaForm,
                      saldo_atual: parseFloat(e.target.value) || 0,
                    })
                  }
                />
              </div>
            </div>

            <div className="space-y-1 rounded-lg border border-border p-2.5 bg-gray-50/60">
              <div className="flex justify-between items-center">
                <Label className="font-bold text-gray-900">
                  Percentual de Abatimento da Folha:
                </Label>
                <span className="font-mono font-bold text-sm text-[#DF5830]">
                  {dividaForm.percentual_abatimento}%
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Exemplo real: Notebook = 60% do ganho total da folha; Vale avulso = 100%.
              </p>
              <Input
                type="number"
                min={1}
                max={100}
                required
                value={dividaForm.percentual_abatimento}
                onChange={(e) =>
                  setDividaForm({
                    ...dividaForm,
                    percentual_abatimento: parseFloat(e.target.value) || 60,
                  })
                }
                className="mt-1"
              />
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setIsDividaModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" className="bg-[#DF5830] hover:bg-[#c94b26] text-white">
                Salvar Dívida
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL 3: LANÇAMENTO / CORREÇÃO DE PONTO ADMIN */}
      <Dialog open={isPontoModalOpen} onOpenChange={setIsPontoModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold">
              {editingPonto ? 'Corrigir Ponto do Colaborador' : 'Lançar Ponto Manual'}
            </DialogTitle>
            <DialogDescription>
              Ajustes manuais ficam com registro de auditoria indicando o administrador responsável.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSalvarPonto} className="space-y-3.5 text-xs">
            <div className="space-y-1">
              <Label className="font-semibold">Colaborador</Label>
              <Select
                value={pontoForm.funcionario || selectedFuncionarioId}
                onValueChange={(v) => setPontoForm({ ...pontoForm, funcionario: v })}
              >
                <SelectTrigger className="bg-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {funcionarios.map((f) => (
                    <SelectItem key={f.id} value={f.id}>
                      {f.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label className="font-semibold">Data</Label>
              <Input
                type="date"
                required
                value={pontoForm.data}
                onChange={(e) => setPontoForm({ ...pontoForm, data: e.target.value })}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="font-semibold">Horário de Entrada (HH:mm)</Label>
                <Input
                  type="time"
                  required
                  value={pontoForm.entrada}
                  onChange={(e) => setPontoForm({ ...pontoForm, entrada: e.target.value })}
                />
              </div>

              <div className="space-y-1">
                <Label className="font-semibold">Horário de Saída (HH:mm)</Label>
                <Input
                  type="time"
                  value={pontoForm.saida}
                  onChange={(e) => setPontoForm({ ...pontoForm, saida: e.target.value })}
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label className="font-semibold">Motivo da Correção / Observação</Label>
              <Input
                value={pontoForm.observacao}
                onChange={(e) => setPontoForm({ ...pontoForm, observacao: e.target.value })}
                placeholder="Ex: Esqueceu de bater saída; Falta justificada..."
              />
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setIsPontoModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" className="bg-[#DF5830] hover:bg-[#c94b26] text-white">
                Salvar Registro
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL: AUTORIZAR APARELHO DA ESTAÇÃO */}
      <Dialog
        open={Boolean(autorizarAparelhoEst)}
        onOpenChange={(open) => {
          if (!open) setAutorizarAparelhoEst(null)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-gray-900 flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-[#DF5830]" />
              Autorizar aparelho — {autorizarAparelhoEst?.nome}
            </DialogTitle>
            <DialogDescription>
              Este aparelho (o que você está usando agora) passará a ser a estação{' '}
              {autorizarAparelhoEst?.nome}.
            </DialogDescription>
          </DialogHeader>

          {aparelhoAutorizadoPronto ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-900 text-sm">
                Pronto. Agora saia da sua conta neste aparelho e deixe-o aberto na tela de ponto.
              </div>
              <DialogFooter>
                <Button
                  onClick={() => {
                    pb.authStore.clear()
                    window.location.href = '/funcionarios/ponto'
                  }}
                  className="bg-[#DF5830] hover:bg-[#c94b26] text-white font-bold gap-1.5"
                >
                  <ExternalLink className="h-4 w-4" />
                  Sair da conta e abrir a tela de ponto
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault()
                void confirmarAutorizarAparelho()
              }}
            >
              <div className="space-y-1">
                <Label htmlFor="aparelho-descricao" className="font-semibold">
                  Descrição do aparelho
                </Label>
                <Input
                  id="aparelho-descricao"
                  value={autorizarDescricao}
                  onChange={(e) => setAutorizarDescricao(e.target.value)}
                  placeholder="Ex: Tablet da produção"
                  maxLength={80}
                  autoComplete="off"
                />
              </div>

              <label className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autorizarConfirma}
                  onChange={(e) => setAutorizarConfirma(e.target.checked)}
                  className="mt-0.5 h-4 w-4"
                />
                <span>
                  Este aparelho passará a ser a estação{' '}
                  <strong>{autorizarAparelhoEst?.nome}</strong>. Se outro aparelho estiver
                  autorizado nela, ele deixará de funcionar.
                </span>
              </label>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setAutorizarAparelhoEst(null)}
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={!autorizarConfirma || !autorizarDescricao.trim() || autorizando}
                  className="bg-[#DF5830] hover:bg-[#c94b26] text-white font-bold"
                >
                  {autorizando ? 'Autorizando…' : 'Autorizar'}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* MODAL 5: CONFIRMAR FECHAMENTO / QUITAÇÃO DA FOLHA */}
      {espelhoFolha && (
        <Dialog open={isFecharFolhaModalOpen} onOpenChange={setIsFecharFolhaModalOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="text-lg font-bold text-gray-900">
                Fechar & Quitar Folha de Pagamento
              </DialogTitle>
              <DialogDescription>
                Realize o pagamento da folha calculada. O colaborador receberá notificação imediata
                para conferir valor x dias trabalhados.
              </DialogDescription>
            </DialogHeader>

            {validacaoFechamento.temPendencias && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900 text-xs flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Dias pendentes de confirmação pelo colaborador</p>
                  <p className="text-[11px] text-amber-800 mt-0.5">
                    O pagamento não é bloqueado: você pode quitar agora. O colaborador será
                    notificado para conferir se o valor recebido condiz com os dias trabalhados.
                  </p>
                </div>
              </div>
            )}

            <div className="space-y-3 text-xs">
              <div className="rounded-xl border border-border/80 bg-gray-50/80 p-3.5 space-y-2">
                <div className="flex justify-between font-medium">
                  <span className="text-muted-foreground">Colaborador:</span>
                  <span className="font-bold text-gray-900">{funcionarioAtual?.nome}</span>
                </div>
                <div className="flex justify-between font-medium">
                  <span className="text-muted-foreground">Período:</span>
                  <span className="font-mono">
                    {espelhoFolha.periodoInicio} a {espelhoFolha.periodoFim}
                  </span>
                </div>
                <div className="flex justify-between font-medium">
                  <span className="text-muted-foreground">Ganho Total Trabalhado:</span>
                  <span className="font-mono font-bold text-[#DF5830]">
                    {formatCurrency(espelhoFolha.totalMonetarioTrabalhado)}
                  </span>
                </div>
                <div className="flex justify-between font-medium">
                  <span className="text-muted-foreground">
                    Total de Descontos (Dívida Semanal):
                  </span>
                  <span className="font-mono font-bold text-gray-900">
                    {formatCurrency(espelhoFolha.totalDescontos)}
                  </span>
                </div>
                <div className="flex justify-between font-medium pt-1 border-t border-border/60">
                  <span className="font-bold text-gray-900">Valor Final a Receber:</span>
                  <span
                    className={`font-mono font-black text-sm ${
                      espelhoFolha.estaNegativo ? 'text-red-600' : 'text-emerald-700'
                    }`}
                  >
                    {espelhoFolha.estaNegativo
                      ? `-R$ ${Math.abs(espelhoFolha.aReceber).toFixed(2).replace('.', ',')}`
                      : formatCurrency(espelhoFolha.aReceber)}
                  </span>
                </div>
              </div>

              {/* Opção de Gerar Despesa no Módulo Financeiro */}
              {espelhoFolha.aReceber > 0 && (
                <div className="rounded-xl border border-border/80 p-3 bg-white space-y-2">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="font-bold text-gray-900 block">Lançar no Financeiro</span>
                      <span className="text-[11px] text-muted-foreground">
                        Gera uma despesa paga em Lançamentos
                      </span>
                    </div>
                    <Switch
                      checked={gerarLancamentoFinanceiro}
                      onCheckedChange={setGerarLancamentoFinanceiro}
                    />
                  </div>

                  {gerarLancamentoFinanceiro && (
                    <div className="space-y-1 pt-1">
                      <Label className="text-[11px] font-semibold">Conta de Saída:</Label>
                      <Select value={selectedContaId} onValueChange={setSelectedContaId}>
                        <SelectTrigger className="h-8 bg-white text-xs">
                          <SelectValue placeholder="Selecione a conta bancária..." />
                        </SelectTrigger>
                        <SelectContent>
                          {contasFinanceiro.map((c) => (
                            <SelectItem key={c.id} value={c.id}>
                              {c.nome}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </div>
              )}

              {espelhoFolha.estaNegativo && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-red-900">
                  <p className="font-bold">Atenção: Saldo devedor!</p>
                  <p className="text-[11px] text-red-800 mt-0.5">
                    Como o ganho foi menor que os descontos, o valor devedor de{' '}
                    <strong>
                      R$ {Math.abs(espelhoFolha.aReceber).toFixed(2).replace('.', ',')}
                    </strong>{' '}
                    será automaticamente sugerido como o saldo negativo anterior na próxima folha
                    deste funcionário.
                  </p>
                </div>
              )}
            </div>

            <DialogFooter className="pt-3">
              <Button
                variant="outline"
                onClick={() => setIsFecharFolhaModalOpen(false)}
                className="text-xs"
              >
                Voltar
              </Button>
              <Button
                onClick={handleConfirmarFechamentoFolha}
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs"
              >
                Confirmar Fechamento
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* MODAL 6: DETALHE COMPLETO DO HISTÓRICO DO PERÍODO (REGRA 2) */}
      <Dialog
        open={Boolean(folhaHistoricoSelecionada)}
        onOpenChange={(aberto) => !aberto && setFolhaHistoricoSelecionada(null)}
      >
        <DialogContent className="max-w-2xl bg-white max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <div className="flex items-center justify-between pr-6">
              <DialogTitle className="text-lg font-bold text-gray-900 flex items-center gap-2">
                <History className="h-5 w-5 text-[#DF5830]" />
                Histórico Completo do Período Fechado
              </DialogTitle>
              {folhaHistoricoSelecionada?.quitada && (
                <Badge className="bg-emerald-600 text-white text-xs">
                  ✅ Quitada em {formatarDataDDMM(folhaHistoricoSelecionada.data_quitacao || '')}
                </Badge>
              )}
            </div>
            <DialogDescription className="text-xs">
              {folhaHistoricoSelecionada && (
                <span>
                  Período:{' '}
                  <strong>{formatarDataDDMMAAAA(folhaHistoricoSelecionada.periodo_inicio)}</strong>{' '}
                  até <strong>{formatarDataDDMMAAAA(folhaHistoricoSelecionada.periodo_fim)}</strong>{' '}
                  • {folhaHistoricoSelecionada.expand?.funcionario?.nome || funcionarioAtual?.nome}
                </span>
              )}
            </DialogDescription>
          </DialogHeader>

          {folhaHistoricoSelecionada && (
            <div className="space-y-4 text-xs py-2">
              {/* RESUMO MONETÁRIO */}
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="p-3 rounded-xl bg-gray-50 border border-gray-200">
                  <span className="text-[11px] text-muted-foreground font-semibold">
                    Ganho Total
                  </span>
                  <div className="font-mono font-bold text-base text-[#DF5830] mt-0.5">
                    {formatCurrency(folhaHistoricoSelecionada.ganho_total)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-gray-50 border border-gray-200">
                  <span className="text-[11px] text-muted-foreground font-semibold">
                    Descontos / Dívida
                  </span>
                  <div className="font-mono font-bold text-base text-gray-900 mt-0.5">
                    {formatCurrency(folhaHistoricoSelecionada.divida_semanal)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-gray-50 border border-gray-200">
                  <span className="text-[11px] text-muted-foreground font-semibold">
                    Valor Pago
                  </span>
                  <div
                    className={`font-mono font-black text-base mt-0.5 ${
                      folhaHistoricoSelecionada.a_receber < 0 ? 'text-red-600' : 'text-emerald-700'
                    }`}
                  >
                    {formatCurrency(folhaHistoricoSelecionada.a_receber)}
                  </div>
                </div>
              </div>

              {/* PONTOS BATIDOS DO PERÍODO */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-gray-900 text-xs">
                    Pontos Batidos no Período ({pontosHistoricoModal.length} registros)
                  </span>
                  {carregandoDetalheHistorico && (
                    <span className="text-[11px] text-muted-foreground">Carregando pontos...</span>
                  )}
                </div>

                <div className="rounded-lg border border-border overflow-hidden">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-gray-50 border-b border-border text-[11px] font-bold text-gray-700">
                      <tr>
                        <th className="py-2 px-3">Data</th>
                        <th className="py-2 px-2 text-center">Entrada</th>
                        <th className="py-2 px-2 text-center">Saída</th>
                        <th className="py-2 px-2 text-center">Origem</th>
                        <th className="py-2 px-3 text-right">Observação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {pontosHistoricoModal.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-4 text-center text-muted-foreground">
                            Nenhum ponto registrado neste período.
                          </td>
                        </tr>
                      ) : (
                        pontosHistoricoModal.map((p) => (
                          <tr key={p.id}>
                            <td className="py-2 px-3 font-medium text-gray-900">
                              {formatarDataExtensoPlanilha(p.data)} ({formatarDataDDMMAAAA(p.data)}){' '}
                              {folhaHistoricoSelecionada.quitada ? (
                                <Badge
                                  variant="outline"
                                  className="ml-1 align-middle text-[9px] font-semibold text-emerald-700 bg-emerald-50 border-emerald-300"
                                  title="Ponto coberto por folha já quitada"
                                >
                                  Pago
                                </Badge>
                              ) : (
                                <Badge
                                  variant="outline"
                                  className="ml-1 align-middle text-[9px] font-semibold text-sky-700 bg-sky-50 border-sky-300"
                                  title="Ponto do período em aberto"
                                >
                                  Em aberto
                                </Badge>
                              )}
                            </td>
                            <td className="py-2 px-2 text-center font-mono">{p.entrada}</td>
                            <td className="py-2 px-2 text-center font-mono">{p.saida || '—'}</td>
                            <td className="py-2 px-2 text-center">
                              <Badge
                                variant="outline"
                                className={
                                  p.origem === 'fora_do_local'
                                    ? 'text-[10px] text-amber-800 bg-amber-50 border-amber-300'
                                    : 'text-[10px]'
                                }
                                title={
                                  p.origem === 'fora_do_local'
                                    ? 'Batida registrada fora da estação QR (histórico)'
                                    : undefined
                                }
                              >
                                {p.origem === 'estacao_qr'
                                  ? 'Estação QR'
                                  : p.origem === 'admin'
                                    ? 'Admin'
                                    : 'Fora do local'}
                              </Badge>
                            </td>
                            <td className="py-2 px-3 text-right text-muted-foreground">
                              {p.observacao || '—'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* DETALHAMENTO DE DESCONTOS DA FOLHA */}
              {folhaHistoricoSelecionada.descontos && (
                <div className="space-y-2 pt-2 border-t border-border/60">
                  <span className="font-bold text-gray-900 text-xs">Descontos Aplicados</span>
                  <div className="rounded-lg border border-border p-3 bg-gray-50/50 space-y-1.5">
                    {/* Dívidas */}
                    {folhaHistoricoSelecionada.descontos.dividas?.map((d: any, i: number) => (
                      <div key={i} className="flex justify-between">
                        <span className="text-gray-700">
                          {d.descricao} ({d.percentual}% do ganho):
                        </span>
                        <span className="font-mono font-bold text-gray-900">
                          {formatCurrency(d.valorAbatido)}
                        </span>
                      </div>
                    ))}
                    {/* Saldo Negativo Anterior */}
                    {folhaHistoricoSelecionada.descontos.saldoNegativoAnterior > 0 && (
                      <div className="flex justify-between">
                        <span className="text-gray-700">Saldo Negativo Folha Anterior:</span>
                        <span className="font-mono font-bold text-gray-900">
                          {formatCurrency(
                            folhaHistoricoSelecionada.descontos.saldoNegativoAnterior,
                          )}
                        </span>
                      </div>
                    )}
                    {/* Outros / Vales */}
                    {folhaHistoricoSelecionada.descontos.outros?.map((o: any, i: number) => (
                      <div key={i} className="flex justify-between">
                        <span className="text-gray-700">{o.descricao}:</span>
                        <span className="font-mono font-bold text-gray-900">
                          {formatCurrency(o.valor)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* AVISO DE IMUTABILIDADE */}
              <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-[11px] text-muted-foreground flex items-center justify-between">
                <span>Esta folha está liquidada e seu registro histórico é imutável.</span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    handleAbrirModalDivergencia(folhaHistoricoSelecionada)
                    setFolhaHistoricoSelecionada(null)
                  }}
                  className="text-xs text-amber-800 border-amber-300 hover:bg-amber-50 gap-1"
                >
                  <AlertTriangle className="h-3 w-3 text-amber-600" />
                  Apontar Divergência
                </Button>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setFolhaHistoricoSelecionada(null)}
              className="text-xs"
            >
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL 7: LANÇAR DIVERGÊNCIA DE FOLHA PASSADA COMO DESPESA NO PERÍODO ABERTO (REGRA 3) */}
      <Dialog open={isDivergenciaModalOpen} onOpenChange={setIsDivergenciaModalOpen}>
        <DialogContent className="sm:max-w-md bg-white">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-gray-900 flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-600" />
              Lançar Divergência de Período Passado
            </DialogTitle>
            <DialogDescription className="text-xs">
              Conforme as regras do sistema, folhas fechadas não são reabertas. A divergência é
              lançada como item de desconto/vale no período <strong>EM ABERTO</strong> do
              colaborador.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={handleSalvarDivergenciaNoPeriodoAberto}
            className="space-y-3.5 text-xs py-2"
          >
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="font-semibold text-gray-800">Início Período Passado</Label>
                <Input
                  type="date"
                  required
                  value={divergenciaForm.periodoInicio}
                  onChange={(e) =>
                    setDivergenciaForm({ ...divergenciaForm, periodoInicio: e.target.value })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label className="font-semibold text-gray-800">Fim Período Passado</Label>
                <Input
                  type="date"
                  required
                  value={divergenciaForm.periodoFim}
                  onChange={(e) =>
                    setDivergenciaForm({ ...divergenciaForm, periodoFim: e.target.value })
                  }
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label className="font-semibold text-gray-800">
                Valor do Ajuste / Divergência (R$)
              </Label>
              <Input
                type="number"
                step="0.01"
                required
                placeholder="Ex: 50.00"
                value={divergenciaForm.valor}
                onChange={(e) => setDivergenciaForm({ ...divergenciaForm, valor: e.target.value })}
              />
            </div>

            <div className="space-y-1">
              <Label className="font-semibold text-gray-800">
                Motivo da Divergência (opcional)
              </Label>
              <Input
                placeholder="Ex: Diferença de horas extras, pagamento a menor..."
                value={divergenciaForm.motivo}
                onChange={(e) => setDivergenciaForm({ ...divergenciaForm, motivo: e.target.value })}
              />
            </div>

            <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
              Será criado no espelho da folha aberta o item:
              <br />
              <strong className="font-mono text-gray-900">
                "Divergência do período{' '}
                {divergenciaForm.periodoInicio
                  ? formatarDataDDMM(divergenciaForm.periodoInicio)
                  : 'dd/mm'}
                –
                {divergenciaForm.periodoFim
                  ? formatarDataDDMM(divergenciaForm.periodoFim)
                  : 'dd/mm'}
                "
              </strong>
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsDivergenciaModalOpen(false)}
                className="text-xs"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                className="bg-[#DF5830] hover:bg-[#c94b26] text-white text-xs font-bold"
              >
                Lançar no Período Aberto
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
