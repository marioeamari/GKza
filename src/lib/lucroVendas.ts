/**
 * Regras puras da tela de Lucro por venda — ETAPA 6, fase 2.
 *
 * O lucro de cada venda é calculado e congelado no servidor
 * (pocketbase/hooks/lucro_vendas.js). Aqui ficam só: períodos, totais por
 * canal e por produto, agrupamento das pendências e leitura da planilha de
 * vendas (alternativa à integração).
 */

export type SituacaoVenda =
  | 'ok'
  | 'sem_vinculo'
  | 'sem_preco'
  | 'escolher_modalidade'
  | 'canal_desconhecido'

export interface VendaLucro {
  id: string
  data_venda: string
  canal: string
  canal_nome: string
  pedido: string
  sku_canal: string
  quantidade: number
  produto: string
  preco_unitario: number
  lucro_unitario: number
  lucro_total: number
  situacao: SituacaoVenda
}

export type TipoPeriodo = 'hoje' | 'ontem' | 'semana' | 'mes' | 'intervalo'

export interface Periodo {
  /** AAAA-MM-DD, inclusive. */
  inicio: string
  /** AAAA-MM-DD, inclusive. */
  fim: string
}

function ymd(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const dia = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${dia}`
}

/**
 * Período a partir de "hoje" (data local). Semana começa na segunda-feira.
 * Para 'intervalo', use inicio/fim informados (trocados se vierem invertidos).
 */
export function calcularPeriodo(tipo: TipoPeriodo, hoje: Date, intervalo?: Periodo): Periodo {
  const base = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate())
  if (tipo === 'ontem') {
    const d = new Date(base)
    d.setDate(d.getDate() - 1)
    return { inicio: ymd(d), fim: ymd(d) }
  }
  if (tipo === 'semana') {
    const d = new Date(base)
    const diasDesdeSegunda = (d.getDay() + 6) % 7
    d.setDate(d.getDate() - diasDesdeSegunda)
    const fim = new Date(d)
    fim.setDate(fim.getDate() + 6)
    return { inicio: ymd(d), fim: ymd(fim) }
  }
  if (tipo === 'mes') {
    const inicio = new Date(base.getFullYear(), base.getMonth(), 1)
    const fim = new Date(base.getFullYear(), base.getMonth() + 1, 0)
    return { inicio: ymd(inicio), fim: ymd(fim) }
  }
  if (tipo === 'intervalo' && intervalo?.inicio && intervalo?.fim) {
    return intervalo.inicio <= intervalo.fim
      ? { inicio: intervalo.inicio, fim: intervalo.fim }
      : { inicio: intervalo.fim, fim: intervalo.inicio }
  }
  return { inicio: ymd(base), fim: ymd(base) }
}

/** Filtro PocketBase do período (data_venda é gravada ao meio-dia UTC). */
export function filtroPeriodo(p: Periodo): { filtro: string; params: Record<string, string> } {
  return {
    filtro: 'data_venda >= {:ini} && data_venda <= {:fim}',
    params: { ini: `${p.inicio} 00:00:00.000Z`, fim: `${p.fim} 23:59:59.999Z` },
  }
}

const arred = (n: number) => Math.round((Number(n) || 0) * 100) / 100

export interface TotaisLucro {
  pedidos: number
  unidades: number
  receita: number
  lucro: number
  /** Vendas ainda sem lucro calculado (pendências). */
  pendentes: number
}

export interface LinhaCanal extends TotaisLucro {
  canal: string
  canalNome: string
}

export interface LinhaProduto {
  produto: string
  unidades: number
  receita: number
  lucro: number
  porCanal: Record<string, { unidades: number; lucro: number }>
}

/** Totais gerais, por canal e por produto. Vendas pendentes entram só na contagem. */
export function resumirVendas(vendas: VendaLucro[]): {
  total: TotaisLucro
  porCanal: LinhaCanal[]
  porProduto: LinhaProduto[]
} {
  const total: TotaisLucro = { pedidos: 0, unidades: 0, receita: 0, lucro: 0, pendentes: 0 }
  const pedidos = new Set<string>()
  const canais = new Map<string, LinhaCanal & { _pedidos: Set<string> }>()
  const produtos = new Map<string, LinhaProduto>()

  for (const v of vendas) {
    const chaveCanal = v.canal || `nome:${v.canal_nome}`
    pedidos.add(`${chaveCanal}|${v.pedido}`)
    let c = canais.get(chaveCanal)
    if (!c) {
      c = {
        canal: v.canal,
        canalNome: v.canal_nome,
        pedidos: 0,
        unidades: 0,
        receita: 0,
        lucro: 0,
        pendentes: 0,
        _pedidos: new Set(),
      }
      canais.set(chaveCanal, c)
    }
    c._pedidos.add(v.pedido)
    c.unidades += v.quantidade
    total.unidades += v.quantidade
    if (v.situacao !== 'ok') {
      c.pendentes += 1
      total.pendentes += 1
      continue
    }
    const receita = (Number(v.preco_unitario) || 0) * v.quantidade
    c.receita += receita
    c.lucro += Number(v.lucro_total) || 0
    total.receita += receita
    total.lucro += Number(v.lucro_total) || 0

    let p = produtos.get(v.produto)
    if (!p) {
      p = { produto: v.produto, unidades: 0, receita: 0, lucro: 0, porCanal: {} }
      produtos.set(v.produto, p)
    }
    p.unidades += v.quantidade
    p.receita += receita
    p.lucro += Number(v.lucro_total) || 0
    const pc = (p.porCanal[chaveCanal] ??= { unidades: 0, lucro: 0 })
    pc.unidades += v.quantidade
    pc.lucro = arred(pc.lucro + (Number(v.lucro_total) || 0))
  }

  total.pedidos = pedidos.size
  total.receita = arred(total.receita)
  total.lucro = arred(total.lucro)
  const porCanal = [...canais.values()]
    .map(({ _pedidos, ...c }) => ({
      ...c,
      pedidos: _pedidos.size,
      receita: arred(c.receita),
      lucro: arred(c.lucro),
    }))
    .sort((a, b) => b.lucro - a.lucro)
  const porProduto = [...produtos.values()]
    .map((p) => ({ ...p, receita: arred(p.receita), lucro: arred(p.lucro) }))
    .sort((a, b) => b.lucro - a.lucro)
  return { total, porCanal, porProduto }
}

export interface Pendencia {
  situacao: Exclude<SituacaoVenda, 'ok'>
  /** Agrupamento: código do canal (sem vínculo/canal), produto+canal (preço/modalidade). */
  chave: string
  canal: string
  canalNome: string
  skuCanal: string
  produto: string
  vendas: number
  unidades: number
}

/**
 * Agrupa as vendas pendentes para resolver de uma vez:
 * - sem_vinculo: por canal + código do canal;
 * - sem_preco / escolher_modalidade: por produto + canal;
 * - canal_desconhecido: pelo nome do canal.
 * Ordem: mais unidades primeiro (resolve o que mais pesa).
 */
export function agruparPendencias(vendas: VendaLucro[]): Pendencia[] {
  const grupos = new Map<string, Pendencia>()
  for (const v of vendas) {
    if (v.situacao === 'ok') continue
    let chave: string
    if (v.situacao === 'sem_vinculo') chave = `sem_vinculo|${v.canal}|${v.sku_canal.toLowerCase()}`
    else if (v.situacao === 'canal_desconhecido')
      chave = `canal_desconhecido|${v.canal_nome.toLowerCase()}`
    else chave = `${v.situacao}|${v.produto}|${v.canal}`
    let g = grupos.get(chave)
    if (!g) {
      g = {
        situacao: v.situacao,
        chave,
        canal: v.canal,
        canalNome: v.canal_nome,
        skuCanal: v.sku_canal,
        produto: v.produto,
        vendas: 0,
        unidades: 0,
      }
      grupos.set(chave, g)
    }
    g.vendas += 1
    g.unidades += v.quantidade
  }
  return [...grupos.values()].sort((a, b) => b.unidades - a.unidades || b.vendas - a.vendas)
}

export interface VendaPlanilha {
  data_venda: string
  canal: string
  pedido: string
  sku: string
  quantidade: number
}

function chaveColuna(c: string): string {
  return c
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
}

const SINONIMOS: Record<string, keyof VendaPlanilha> = {
  data_da_venda: 'data_venda',
  data_venda: 'data_venda',
  data: 'data_venda',
  canal: 'canal',
  loja: 'canal',
  n_do_pedido: 'pedido',
  no_do_pedido: 'pedido',
  numero_do_pedido: 'pedido',
  pedido: 'pedido',
  sku: 'sku',
  codigo: 'sku',
  quantidade: 'quantidade',
  qtd: 'quantidade',
}

/** Converte data da planilha (AAAA-MM-DD, DD/MM/AAAA ou número do Excel) para AAAA-MM-DD. */
export function normalizarDataPlanilha(valor: unknown): string {
  if (typeof valor === 'number' && valor > 20000 && valor < 80000) {
    const d = new Date(Math.round((valor - 25569) * 86400000))
    return d.toISOString().slice(0, 10)
  }
  const t = String(valor ?? '').trim()
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(t)
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t)
  if (br) return `${br[3]}-${br[2].padStart(2, '0')}-${br[1].padStart(2, '0')}`
  return ''
}

/**
 * Lê as linhas da planilha de vendas (colunas: Data da venda | Canal | Nº do
 * pedido | SKU | Quantidade). Linhas iguais (canal+pedido+SKU) somam a
 * quantidade. Devolve as vendas e as linhas ignoradas (número da linha).
 */
export function lerVendasPlanilha(registros: Array<Record<string, unknown>>): {
  vendas: VendaPlanilha[]
  ignoradas: number[]
} {
  const porChave = new Map<string, VendaPlanilha>()
  const ignoradas: number[] = []
  registros.forEach((reg, i) => {
    const linha: Partial<Record<keyof VendaPlanilha, unknown>> = {}
    for (const [cab, valor] of Object.entries(reg)) {
      const campo = SINONIMOS[chaveColuna(cab)]
      if (campo) linha[campo] = valor
    }
    const data = normalizarDataPlanilha(linha.data_venda)
    const canal = String(linha.canal ?? '').trim()
    const pedido = String(linha.pedido ?? '').trim()
    const sku = String(linha.sku ?? '').trim()
    const qtd = Number(String(linha.quantidade ?? '').replace(',', '.'))
    if (!data || !canal || !pedido || !sku || !(qtd >= 1) || !Number.isInteger(qtd)) {
      const vazia = !canal && !pedido && !sku
      if (!vazia) ignoradas.push(i + 2)
      return
    }
    const chave = `${canal.toLowerCase()}|${pedido}|${sku.toLowerCase()}`
    const existente = porChave.get(chave)
    if (existente) existente.quantidade += qtd
    else porChave.set(chave, { data_venda: data, canal, pedido, sku, quantidade: qtd })
  })
  return { vendas: [...porChave.values()], ignoradas }
}

export const ROTULO_SITUACAO: Record<Exclude<SituacaoVenda, 'ok'>, string> = {
  sem_vinculo: 'SKU sem vínculo',
  sem_preco: 'Sem preço aprovado',
  escolher_modalidade: 'Escolher modalidade',
  canal_desconhecido: 'Canal desconhecido',
}
