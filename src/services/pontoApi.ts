/**
 * pontoApi — cliente de fetch para as rotas POST /backend/v1/ponto/* (backend
 * PocketBase/Skip Cloud).
 *
 * A tela de ponto (/funcionarios/ponto) roda SEM usuário PocketBase logado e
 * SEM token na URL: o aparelho se identifica pelo header X-Estacao-Chave (a
 * chave opaca devolvida uma única vez por /ponto/aparelho-autorizar, guardada
 * em localStorage 'gkza_estacao_chave'). O token_sessao do colaborador (campo
 * HIDDEN da coleção funcionarios, mig 0158) vive SOMENTE em memória na tela e
 * vai no header
 * X-Ponto-Token — nunca em localStorage/sessionStorage nem no corpo. O PIN
 * nunca é comparado no navegador e o banco guarda só o hash (mig 0158).
 *
 * Erros são lançados como PontoApiError com mensagem em português pronta para
 * exibição e com `codigo` propagado (ex.: 'aparelho_nao_autorizado' na 401 de
 * estação revogada/troca de chave). Bloqueio de PIN (5 erros = 15 min,
 * migração 0155) chega como status 423 e é sinalizado por `bloqueado` +
 * `minutosRestantes`.
 */
import pb from '@/lib/pocketbase/client'
import { resolvePocketBaseBaseUrl } from '@/lib/pocketbaseBaseUrl'

/** Chave do aparelho autorizado (localStorage). NUNCA guardar token_sessao aqui. */
export const CHAVE_ESTACAO_STORAGE_KEY = 'gkza_estacao_chave'

export function lerChaveEstacao(): string {
  try {
    return localStorage.getItem(CHAVE_ESTACAO_STORAGE_KEY) || ''
  } catch {
    return ''
  }
}

export function salvarChaveEstacao(chave: string): void {
  try {
    localStorage.setItem(CHAVE_ESTACAO_STORAGE_KEY, chave)
  } catch {
    /* storage indisponível */
  }
}

export function limparChaveEstacao(): void {
  try {
    localStorage.removeItem(CHAVE_ESTACAO_STORAGE_KEY)
  } catch {
    /* storage indisponível */
  }
}

// ---------------------------------------------------------------------------
// Token de sessão do colaborador — SOMENTE em memória (espelho do estado React)
// ---------------------------------------------------------------------------

let tokenSessaoMemoria: string | null = null

/** Chamado pela tela ao entrar/sair para espelhar o estado React aqui. */
export function definirTokenSessao(token: string | null): void {
  tokenSessaoMemoria = token
}

export interface PontoEstacaoInfo {
  id: string
  nome: string
}

export interface PontoLoginResultado {
  token: string
  funcionarioId: string
}

export interface PausaPonto {
  inicio: string
  fim?: string
}

export interface ChecklistItemExecucao {
  index: number
  marcado: boolean
  observacao?: string
}

export class PontoApiError extends Error {
  status: number
  /** True quando o erro é o bloqueio de PIN (423) — a tela mostra quanto falta. */
  bloqueado: boolean
  /** Código de erro do backend (ex.: 'aparelho_nao_autorizado'). */
  codigo?: string
  minutosRestantes?: number
  tentativasRestantes?: number

  constructor(
    message: string,
    status = 0,
    opts?: {
      bloqueado?: boolean
      codigo?: string
      minutosRestantes?: number
      tentativasRestantes?: number
    },
  ) {
    super(message)
    this.name = 'PontoApiError'
    this.status = status
    this.bloqueado = opts?.bloqueado ?? false
    this.codigo = opts?.codigo
    this.minutosRestantes = opts?.minutosRestantes
    this.tentativasRestantes = opts?.tentativasRestantes
  }
}

// ---------------------------------------------------------------------------
// Núcleo de fetch
// ---------------------------------------------------------------------------

function mensagemDeStatus(status: number): string {
  switch (status) {
    case 400:
      return 'Dados incompletos na requisição.'
    case 401:
      return 'Aparelho ou sessão não autorizados.'
    case 403:
      return 'Ação não permitida.'
    case 404:
      return 'Registro não encontrado.'
    case 409:
      return 'Registro duplicado ou já finalizado.'
    case 423:
      return 'Muitas tentativas incorretas. Tente novamente mais tarde.'
    default:
      return status >= 500
        ? 'Erro interno do servidor. Tente novamente.'
        : 'Não foi possível concluir a operação.'
  }
}

async function chamar<T>(
  acao: string,
  corpo: Record<string, unknown>,
  opts?: { tokenSessao?: string; autenticado?: boolean },
): Promise<T> {
  const base = resolvePocketBaseBaseUrl()

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Estacao-Chave': lerChaveEstacao(),
  }
  const tokenSessao = opts?.tokenSessao ?? tokenSessaoMemoria
  if (tokenSessao) headers['X-Ponto-Token'] = tokenSessao
  if (opts?.autenticado && pb.authStore.token) headers['Authorization'] = pb.authStore.token

  let resp: Response
  try {
    resp = await fetch(`${base}/backend/v1/ponto/${acao}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(corpo),
    })
  } catch {
    throw new PontoApiError('Falha de conexão com o servidor. Verifique sua internet.')
  }

  let data: any = null
  try {
    data = await resp.json()
  } catch {
    data = null
  }

  if (!resp.ok) {
    const codigo = data && typeof data.codigo === 'string' ? data.codigo : undefined
    const msg =
      (data && typeof data.error === 'string' && data.error) ||
      (codigo === 'aparelho_nao_autorizado'
        ? 'Este aparelho não está autorizado para registrar ponto. Peça ao administrador.'
        : mensagemDeStatus(resp.status))
    throw new PontoApiError(msg, resp.status, {
      bloqueado: resp.status === 423,
      codigo,
      minutosRestantes: data?.minutos_restantes,
      tentativasRestantes: data?.tentativas_restantes,
    })
  }

  return data as T
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

/** Lista [{id, nome}] dos funcionários ativos da estação (via X-Estacao-Chave). */
export async function listarFuncionariosEstacao(): Promise<PontoEstacaoInfo[]> {
  const lista = await chamar<PontoEstacaoInfo[]>('estacao', {})
  return Array.isArray(lista) ? lista : []
}

/**
 * Login do colaborador: o PIN é comparado SOMENTE no servidor; em caso de
 * sucesso devolve o token_sessao — que a tela guarda apenas no estado React
 * (via definirTokenSessao). Roteamento da estação é feito pelo header
 * X-Estacao-Chave.
 */
export async function loginPonto(params: {
  funcionarioId: string
  pin: string
}): Promise<PontoLoginResultado> {
  const resp = await chamar<{ token: string }>('login', {
    funcionario_id: params.funcionarioId,
    pin: params.pin,
  })
  if (!resp?.token) {
    throw new PontoApiError('Não foi possível iniciar a sessão. Tente novamente.', 500)
  }
  return { token: resp.token, funcionarioId: params.funcionarioId }
}

// ---------------------------------------------------------------------------
// Autorização do aparelho (requer usuário admin/gestor logado no PocketBase)
// ---------------------------------------------------------------------------

/**
 * Autoriza ESTE aparelho como estação. Devolve { chave } uma única vez — a
 * tela grava em localStorage 'gkza_estacao_chave'. Se outro aparelho já
 * estiver autorizado na estação, o hash dele é substituído e ele para de
 * funcionar.
 */
export async function autorizarAparelho(
  estacaoId: string,
  descricao: string,
): Promise<{ chave: string }> {
  const resp = await chamar<{ chave: string }>(
    'aparelho-autorizar',
    { estacao_id: estacaoId, descricao },
    { autenticado: true },
  )
  if (!resp?.chave) {
    throw new PontoApiError('O servidor não devolveu a chave do aparelho.', 500)
  }
  return resp
}

/**
 * Define/troca o PIN do funcionário (tela de Funcionários, admin ou gestor).
 * O campo pin é HIDDEN (mig 0158): o PocketBase descarta o pin enviado no
 * create/update da coleção por quem não é superusuário — por isso o PIN vai
 * por esta rota, que grava só sha256(id + ':' + pin) e libera o bloqueio.
 */
export async function definirPinFuncionario(funcionarioId: string, pin: string): Promise<void> {
  await chamar('funcionario-pin', { funcionario_id: funcionarioId, pin }, { autenticado: true })
}

/** Revoga o aparelho autorizado da estação (o aparelho deixa de funcionar). */
export async function revogarAparelho(estacaoId: string): Promise<void> {
  await chamar('aparelho-revogar', { estacao_id: estacaoId }, { autenticado: true })
}

/** Encerra a sessão do colaborador neste aparelho (exige chave + token). */
export async function logoutPonto(): Promise<void> {
  try {
    await chamar('logout', {})
  } finally {
    definirTokenSessao(null)
  }
}

// ---------------------------------------------------------------------------
// Ponto (ações) — exigem X-Estacao-Chave + X-Ponto-Token
// ---------------------------------------------------------------------------

export interface PontoRegistroApi {
  id: string
  data: string
  entrada: string
  saida?: string
  pausas?: PausaPonto[]
  origem: string
}

export async function registrarEntrada(observacao?: string): Promise<PontoRegistroApi> {
  const resp = await chamar<{ ponto: PontoRegistroApi }>(
    'ponto/entrada',
    observacao ? { observacao } : {},
  )
  return resp.ponto
}

export async function registrarSaida(observacao?: string): Promise<PontoRegistroApi> {
  const resp = await chamar<{ ponto: PontoRegistroApi }>(
    'ponto/saida',
    observacao ? { observacao } : {},
  )
  return resp.ponto
}

export async function iniciarPausa(): Promise<PontoRegistroApi> {
  const resp = await chamar<{ ponto: PontoRegistroApi }>('ponto/pausa', {})
  return resp.ponto
}

export async function retomarPausa(): Promise<PontoRegistroApi> {
  const resp = await chamar<{ ponto: PontoRegistroApi }>('ponto/retomar', {})
  return resp.ponto
}

// ---------------------------------------------------------------------------
// Consultas (X-Ponto-Token) — devolvem SOMENTE os registros do próprio funcionário
// ---------------------------------------------------------------------------

export interface PontoDiaItem extends PontoRegistroApi {
  estacao?: string
  observacao?: string
  horas?: number
}

export interface PontoDiaResposta {
  data: string
  pontos: PontoDiaItem[]
  minutos_total: number
  horas_total: number
}

export async function pontosDoDia(data?: string): Promise<PontoDiaResposta> {
  return await chamar<PontoDiaResposta>('pontos-dia', data ? { data } : {})
}

export interface PontoHistoricoItem {
  id: string
  data: string
  entrada: string
  saida: string
  pausas?: PausaPonto[]
  origem: string
  observacao?: string
}

export async function pontosHistorico(page = 1, perPage = 30): Promise<PontoHistoricoItem[]> {
  const resp = await chamar<{ items: PontoHistoricoItem[] }>('pontos-historico', {
    page,
    per_page: perPage,
  })
  return resp?.items || []
}

export interface PontoConfirmacaoApi {
  id: string
  data: string
  confirmado: boolean
  divergencia_apontada: boolean
  motivo_divergencia?: string
  observacao?: string
}

export async function listarConfirmacoes(): Promise<PontoConfirmacaoApi[]> {
  const resp = await chamar<{ items: PontoConfirmacaoApi[] }>('confirmacoes-listar', {})
  return resp?.items || []
}

/** Confirma um dia trabalhado (ou aponta divergência). Data YYYY-MM-DD. */
export async function salvarConfirmacao(
  data: string,
  divergencia: boolean,
  motivo?: string,
): Promise<void> {
  await chamar('confirmacao-salvar', { data, divergencia, ...(motivo ? { motivo } : {}) })
}

export interface PontoDividaApi {
  id: string
  descricao: string
  valor_total: number
  saldo_atual: number
  percentual_abatimento: number
}

export async function listarDividas(): Promise<PontoDividaApi[]> {
  const resp = await chamar<{ items: PontoDividaApi[] }>('dividas', {})
  return resp?.items || []
}

export interface PontoFolhaApi {
  id: string
  periodo_inicio: string
  periodo_fim: string
  ganho_total: number
  descontos?: unknown[]
  divida_semanal: number
  a_receber: number
  quitada: boolean
  data_quitacao?: string
  status_conferencia_colaborador?: string
  conferido_colaborador_em?: string
  motivo_divergencia_colaborador?: string
  dias_pendentes_fechamento?: string[]
}

export async function listarFolhas(): Promise<PontoFolhaApi[]> {
  const resp = await chamar<{ items: PontoFolhaApi[] }>('folha', {})
  return resp?.items || []
}

export interface FolhaConferenciaResultado {
  id: string
  status_conferencia_colaborador: 'confirmado' | 'divergente'
}

export async function conferirFolha(
  folhaId: string,
  status: 'confirmado' | 'divergente',
  motivo?: string,
): Promise<FolhaConferenciaResultado> {
  return await chamar<FolhaConferenciaResultado>('folha-conferir', {
    folha_id: folhaId,
    status,
    ...(motivo ? { motivo } : {}),
  })
}

// ---------------------------------------------------------------------------
// Checklists (X-Ponto-Token)
// ---------------------------------------------------------------------------

export interface PontoChecklistApi {
  id: string
  nome: string
  periodo: string
  dia_semana: number
  dia_mes: number
  itens: { texto: string }[]
}

export async function listarChecklistsDoDia(data?: string): Promise<PontoChecklistApi[]> {
  const resp = await chamar<{ items: PontoChecklistApi[] }>('checklists', data ? { data } : {})
  return resp?.items || []
}

export interface PontoChecklistExecucaoApi {
  id: string
  checklist: string
  data: string
  itens: ChecklistItemExecucao[]
  observacao?: string
}

export async function listarExecucoesDoDia(data?: string): Promise<PontoChecklistExecucaoApi[]> {
  const resp = await chamar<{ items: PontoChecklistExecucaoApi[] }>(
    'checklist-execucoes',
    data ? { data } : {},
  )
  return resp?.items || []
}

/**
 * Marca/desmarca item do checklist do PRÓPRIO funcionário (execução nasce
 * preguiçosamente no servidor). Devolve a execução atualizada.
 */
export async function marcarItemChecklist(
  checklistId: string,
  index: number,
  marcado: boolean,
  data?: string,
): Promise<PontoChecklistExecucaoApi> {
  return await chamar<PontoChecklistExecucaoApi>('checklist-marcar', {
    checklist_id: checklistId,
    index,
    marcado,
    ...(data ? { data } : {}),
  })
}
