import type { OrcamentoPrecoCanalItem } from '@/types/orcamento'

// Conta da peça cortada a laser. Peso da chapa + corte (tempo ou metro) + extras.
// Os valores ficam congelados em cada item: mudar a tabela não mexe em orçamento antigo.

export type MaterialLaser = 'aco_carbono' | 'galvanizado' | 'aluminio'

export const MATERIAIS_LASER: Record<MaterialLaser, { nome: string; densidade: number }> = {
  aco_carbono: { nome: 'Aço carbono', densidade: 7.85 },
  galvanizado: { nome: 'Aço galvanizado', densidade: 7.85 },
  aluminio: { nome: 'Alumínio', densidade: 2.7 },
}

/** Mesma estimativa de comissão do painel "Montante Consolidado": site 0%, demais 18%. */
export const TAXA_MARKETPLACE_PCT = 18

export interface LinhaTabelaLaser {
  material: MaterialLaser
  espessura_mm: number
  preco_kg: number | null
  velocidade_m_min: number | null
  furo_seg: number | null
  preco_metro: number | null
}

export interface ExtraLaser {
  id: string
  nome: string
  unidade: string
  valor: number | null
  /** peca: multiplica por peça. pedido: divide pela quantidade de peças. */
  rateio: 'peca' | 'pedido'
  /** aparece na descrição do cliente (sem valor) */
  mostrar: boolean
}

export interface ExtraLaserConfig extends ExtraLaser {
  /** já entra quando o item é chapa decorativa */
  chapa: boolean
}

export interface ExtraLaserItem extends ExtraLaser {
  qtd: number
}

export interface ConfigLaser {
  valor_hora: number | null
  preparo_min: number | null
  perda_pct: number | null
  margem_pct: number | null
  imposto_pct: number | null
  tabela: LinhaTabelaLaser[]
  extras: ExtraLaserConfig[]
}

export interface ValoresLaser {
  preco_kg: number | null
  velocidade_m_min: number | null
  furo_seg: number | null
  preco_metro: number | null
  valor_hora: number | null
  preparo_min: number | null
  perda_pct: number | null
  imposto_pct: number | null
}

export interface DadosLaser {
  tipo: 'corte' | 'chapa'
  material: MaterialLaser
  espessura_mm: number | null
  largura_mm: number | null
  altura_mm: number | null
  metros_corte: number | null
  furos: number | null
  modo_corte: 'tempo' | 'metro'
  /** minutos por peça lidos na máquina; quando preenchido vale no lugar da estimativa */
  minutos_manual: number | null
  margem_pct: number | null
  extras: ExtraLaserItem[]
  acabamento: string
  detalhe: string
  arquivo?: string
  /** preço unitário digitado por canal; sem entrada = preço sugerido */
  precos_manuais: Record<string, number>
  valores: ValoresLaser
}

const extra = (
  id: string,
  nome: string,
  unidade: string,
  rateio: 'peca' | 'pedido',
  mostrar: boolean,
  chapa: boolean,
): ExtraLaserConfig => ({ id, nome, unidade, valor: null, rateio, mostrar, chapa })

/** Preços começam vazios de propósito: quem informa é a empresa. */
export function configLaserInicial(): ConfigLaser {
  return {
    valor_hora: null,
    preparo_min: null,
    perda_pct: null,
    margem_pct: null,
    imposto_pct: 4,
    tabela: [],
    extras: [
      extra('pintura', 'Pintura', 'peça', 'peca', false, true),
      extra('led', 'Fita de LED', 'metro', 'peca', true, true),
      extra('fonte', 'Fonte do LED', 'un', 'peca', true, true),
      extra('fixacao', 'Fixação na parede', 'peça', 'peca', true, true),
      extra('solda', 'Solda', 'ponto', 'peca', false, false),
      extra('dobra', 'Dobra', 'dobra', 'peca', false, false),
      extra('embalagem', 'Embalagem', 'peça', 'peca', false, true),
      extra('arte', 'Desenho / arte', 'pedido', 'pedido', false, false),
      extra('instalacao', 'Instalação', 'pedido', 'pedido', true, false),
    ],
  }
}

const numeroOuNulo = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null

/** Aceita o que vier do banco (inclusive incompleto) sem quebrar a tela. */
export function normalizarConfigLaser(raw: unknown): ConfigLaser {
  const base = configLaserInicial()
  if (!raw || typeof raw !== 'object') return base
  const r = raw as Partial<ConfigLaser>
  return {
    valor_hora: numeroOuNulo(r.valor_hora),
    preparo_min: numeroOuNulo(r.preparo_min),
    perda_pct: numeroOuNulo(r.perda_pct),
    margem_pct: numeroOuNulo(r.margem_pct),
    imposto_pct: r.imposto_pct === undefined ? base.imposto_pct : numeroOuNulo(r.imposto_pct),
    tabela: Array.isArray(r.tabela)
      ? r.tabela
          .filter((l) => l && l.material in MATERIAIS_LASER && Number(l.espessura_mm) > 0)
          .map((l) => ({
            material: l.material,
            espessura_mm: Number(l.espessura_mm),
            preco_kg: numeroOuNulo(l.preco_kg),
            velocidade_m_min: numeroOuNulo(l.velocidade_m_min),
            furo_seg: numeroOuNulo(l.furo_seg),
            preco_metro: numeroOuNulo(l.preco_metro),
          }))
      : base.tabela,
    extras: Array.isArray(r.extras) ? r.extras.filter((e) => e && e.id && e.nome) : base.extras,
  }
}

export function valoresDaTabela(
  config: ConfigLaser,
  material: MaterialLaser,
  espessura: number | null,
): ValoresLaser {
  const linha = config.tabela.find((l) => l.material === material && l.espessura_mm === espessura)
  return {
    preco_kg: linha?.preco_kg ?? null,
    velocidade_m_min: linha?.velocidade_m_min ?? null,
    furo_seg: linha?.furo_seg ?? null,
    preco_metro: linha?.preco_metro ?? null,
    valor_hora: config.valor_hora,
    preparo_min: config.preparo_min,
    perda_pct: config.perda_pct,
    imposto_pct: config.imposto_pct,
  }
}

const extraDoCadastro = ({ chapa: _chapa, ...e }: ExtraLaserConfig): ExtraLaserItem => ({
  ...e,
  qtd: 1,
})

export function novosDadosLaser(tipo: 'corte' | 'chapa', config: ConfigLaser): DadosLaser {
  const primeira = config.tabela[0]
  const material = primeira?.material ?? 'aco_carbono'
  const espessura = primeira?.espessura_mm ?? null
  return {
    tipo,
    material,
    espessura_mm: espessura,
    largura_mm: null,
    altura_mm: null,
    metros_corte: null,
    furos: null,
    modo_corte: 'tempo',
    minutos_manual: null,
    margem_pct: config.margem_pct,
    extras: tipo === 'chapa' ? config.extras.filter((e) => e.chapa).map(extraDoCadastro) : [],
    acabamento: '',
    detalhe: '',
    precos_manuais: {},
    valores: valoresDaTabela(config, material, espessura),
  }
}

export function adicionarExtra(dados: DadosLaser, e: ExtraLaserConfig): DadosLaser {
  if (dados.extras.some((x) => x.id === e.id)) return dados
  return { ...dados, extras: [...dados.extras, extraDoCadastro(e)] }
}

/** Traz os preços atuais da tabela para o item (só quando a pessoa pede ou troca o material). */
export function atualizarValores(dados: DadosLaser, config: ConfigLaser): DadosLaser {
  return {
    ...dados,
    margem_pct: dados.margem_pct ?? config.margem_pct,
    valores: valoresDaTabela(config, dados.material, dados.espessura_mm),
    extras: dados.extras.map((x) => {
      const c = config.extras.find((e) => e.id === x.id)
      return c ? { ...x, valor: c.valor } : x
    }),
  }
}

export interface CustoLaser {
  peso_kg: number
  minutos: number
  material: number
  corte: number
  extras: number
  /** custo de uma peça */
  unitario: number
  /** o que ainda precisa ser preenchido; com algo aqui não há preço sugerido */
  faltas: string[]
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

export function calcularCustoLaser(d: DadosLaser, quantidade: number): CustoLaser {
  const qtd = Math.max(1, Number(quantidade) || 1)
  const v = d.valores
  const faltas: string[] = []
  const exigir = (valor: number | null, nome: string, aceitaZero = false): number => {
    if (valor === null || valor === undefined || (!aceitaZero && valor <= 0)) {
      faltas.push(nome)
      return 0
    }
    return valor
  }

  const largura = exigir(d.largura_mm, 'largura')
  const altura = exigir(d.altura_mm, 'altura')
  const espessura = exigir(d.espessura_mm, 'espessura')
  // mm³ → cm³ (÷1000) × g/cm³ → g → kg (÷1000)
  const peso = (largura * altura * espessura * MATERIAIS_LASER[d.material].densidade) / 1e6
  const material =
    peso *
    (1 + exigir(v.perda_pct, 'perda da chapa', true) / 100) *
    exigir(v.preco_kg, 'preço do kg da chapa')

  let minutos = 0
  let corte = 0
  if (d.modo_corte === 'metro') {
    corte = exigir(d.metros_corte, 'metros de corte') * exigir(v.preco_metro, 'preço do metro')
  } else {
    if (d.minutos_manual !== null && d.minutos_manual > 0) {
      minutos = d.minutos_manual
    } else {
      const metros = exigir(d.metros_corte, 'metros de corte')
      const velocidade = exigir(v.velocidade_m_min, 'velocidade de corte')
      const furos = d.furos ?? 0
      const segundos = furos > 0 ? exigir(v.furo_seg, 'tempo por furo', true) : 0
      minutos = (velocidade > 0 ? metros / velocidade : 0) + (furos * segundos) / 60
    }
    const preparo = exigir(v.preparo_min, 'tempo de preparo', true) / qtd
    corte = ((minutos + preparo) / 60) * exigir(v.valor_hora, 'valor da hora da máquina')
  }

  let extras = 0
  for (const e of d.extras) {
    const total = (Number(e.qtd) || 0) * exigir(e.valor, e.nome, true)
    extras += e.rateio === 'pedido' ? total / qtd : total
  }

  return {
    peso_kg: peso,
    minutos,
    material: r2(material),
    corte: r2(corte),
    extras: r2(extras),
    unitario: r2(material + corte + extras),
    faltas,
  }
}

export const taxaDoCanal = (tipo?: string) => (tipo === 'site_proprio' ? 0 : TAXA_MARKETPLACE_PCT)

/** Preço que deixa a margem pedida depois de imposto e comissão. Margem é sobre o preço de venda. */
export function precoSugeridoLaser(
  custo: number,
  margemPct: number | null,
  impostoPct: number | null,
  taxaPct: number,
): number | null {
  if (margemPct === null || custo <= 0) return null
  const sobra = 1 - (margemPct + (impostoPct ?? 0) + taxaPct) / 100
  if (sobra <= 0) return null
  return Math.ceil(Math.round((custo / sobra) * 1e6) / 1e4) / 100
}

const n1 = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })

/** Texto que o cliente lê. Nunca leva custo, margem, tempo ou metro de corte. */
export function descricaoClienteLaser(d: DadosLaser): string {
  const partes: string[] = []
  if (d.largura_mm && d.altura_mm)
    partes.push(`${n1(d.largura_mm / 10)} x ${n1(d.altura_mm / 10)} cm`)
  partes.push(
    `${MATERIAIS_LASER[d.material].nome}${d.espessura_mm ? ` ${n1(d.espessura_mm)} mm` : ''}`,
  )
  if (d.acabamento.trim()) partes.push(d.acabamento.trim())
  const inclui = d.extras.filter((e) => e.mostrar && Number(e.qtd) > 0).map((e) => e.nome)
  if (inclui.length) partes.push(`Inclui: ${inclui.join(', ')}`)
  if (d.detalhe.trim()) partes.push(d.detalhe.trim())
  return partes.join(' · ')
}

export interface ResultadoLaserCanal {
  sugerido: number | null
  unitario: number
}

export function precosLaserPorCanal(
  d: DadosLaser,
  quantidade: number,
  canais: Array<{ id: string; tipo?: string }>,
): Record<string, ResultadoLaserCanal> {
  const custo = calcularCustoLaser(d, quantidade)
  const saida: Record<string, ResultadoLaserCanal> = {}
  for (const c of canais) {
    const sugerido = custo.faltas.length
      ? null
      : precoSugeridoLaser(custo.unitario, d.margem_pct, d.valores.imposto_pct, taxaDoCanal(c.tipo))
    saida[c.id] = { sugerido, unitario: d.precos_manuais[c.id] ?? sugerido ?? 0 }
  }
  return saida
}

/**
 * Leva a conta do laser para os campos comuns do orçamento. Só vai o preço de venda:
 * custo fica em custo_unitario_interno (não é gravado no item, que o link público lê).
 */
export function aplicarLaserNoItem<
  T extends { laser?: DadosLaser; quantidade: number; descricao?: string },
>(item: T, canais: Array<{ id: string; nome: string; tipo?: string }>): T {
  if (!item.laser) return item
  const qtd = Math.max(1, Number(item.quantidade) || 1)
  const precos = precosLaserPorCanal(item.laser, qtd, canais)
  const precos_canais: Record<string, OrcamentoPrecoCanalItem> = {}
  for (const c of canais) {
    const unitario = precos[c.id].unitario
    const total = r2(unitario * qtd)
    precos_canais[c.id] = {
      canal_id: c.id,
      canal_nome: c.nome,
      preco_unitario: unitario,
      preco_cheio: total,
      preco_final: total,
    }
  }
  return {
    ...item,
    descricao: descricaoClienteLaser(item.laser),
    precos_canais,
    custo_unitario_interno: calcularCustoLaser(item.laser, qtd).unitario,
  }
}
