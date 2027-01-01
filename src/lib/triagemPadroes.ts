// Valores que a Triagem (/pendentes → Definir destino) já traz preenchidos.
// Pedido do Mario em 01/01/2027: a Triagem só cria DESPESA (lançamentos de caixa
// ficam em /lancamentos) e abre com:
//   Destino da despesa / Centro de custo = Eu (antes Casa; trocado a pedido no mesmo dia)
//   Tipo do titular = Pessoal / CPF
//   Pessoa titular = Mario Eduardo (a não ser que o celular tenha mandado outra)
//   Repetição = Pagamento único · Previsibilidade = Valor fixo · Parcelamento = À vista
//   Pessoa responsável = Mario Eduardo (só com titular Pessoal/CPF)

import type {
  ModalidadeParcelamento,
  RegraRepeticao,
  TipoValorDespesa,
  TitularTipo,
} from '@/types/domain'

export const NOME_DESTINO_PADRAO = 'eu'
export const NOME_TITULAR_PADRAO = 'mario eduardo'

interface ComNome {
  id: string
  nome?: string | null
}

export interface PadroesTriagemDespesa {
  tag: string
  titular_tipo: TitularTipo
  titular_pessoa: string
  titular_empresa: string
  pessoa_responsavel: string
  regra_repeticao: RegraRepeticao
  tipo_valor: TipoValorDespesa
  modalidade_parcelamento: ModalidadeParcelamento
}

/** Minúsculas, sem acento e sem espaços repetidos. */
export function normalizarNome(nome: string | null | undefined): string {
  return (nome || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/** Destino "Eu": nome igual; senão o que tem a palavra "eu" (ex.: "Eu/Casa"); senão o primeiro. */
export function acharDestinoPadrao(tags: ComNome[]): string {
  const igual = tags.find((t) => normalizarNome(t.nome) === NOME_DESTINO_PADRAO)
  if (igual) return igual.id
  const contem = tags.find((t) =>
    normalizarNome(t.nome)
      .split(/[^a-z0-9]+/)
      .includes(NOME_DESTINO_PADRAO),
  )
  return contem?.id || tags[0]?.id || ''
}

/** Titular "Mario Eduardo": nome começa com ele; senão contém "mario"; senão a primeira pessoa. */
export function acharTitularPadrao(pessoas: ComNome[]): string {
  const comeca = pessoas.find((p) => normalizarNome(p.nome).startsWith(NOME_TITULAR_PADRAO))
  if (comeca) return comeca.id
  const contem = pessoas.find((p) => normalizarNome(p.nome).includes('mario'))
  return contem?.id || pessoas[0]?.id || ''
}

/**
 * Pessoa responsável já marcada: Mario. Com titular Empresa fica vazia, porque ela é
 * gravada em `pessoa` e faria a despesa da empresa aparecer também na visão pessoal.
 */
export function responsavelPadrao(titularTipo: TitularTipo, pessoas: ComNome[]): string {
  return titularTipo === 'cpf' ? acharTitularPadrao(pessoas) : ''
}

export function padroesTriagemDespesa(params: {
  tags: ComNome[]
  pessoas: ComNome[]
  /** Pessoa que veio do celular (contexto escolhido na Despesa Rápida), se houver. */
  pessoaDoCelular?: string | null
  empresaPadrao?: string
}): PadroesTriagemDespesa {
  const { tags, pessoas, pessoaDoCelular, empresaPadrao = '' } = params
  const pessoaValida =
    pessoaDoCelular && pessoas.some((p) => p.id === pessoaDoCelular) ? pessoaDoCelular : ''
  return {
    tag: acharDestinoPadrao(tags),
    titular_tipo: 'cpf',
    titular_pessoa: pessoaValida || acharTitularPadrao(pessoas),
    titular_empresa: empresaPadrao,
    pessoa_responsavel: responsavelPadrao('cpf', pessoas),
    regra_repeticao: 'avulso',
    tipo_valor: 'fixo',
    modalidade_parcelamento: 'a_vista',
  }
}

/**
 * Pagamento único (à vista) gera também o lançamento, e `lancamentos.categoria` é
 * obrigatório no banco: sem categoria o servidor recusa.
 */
export function faltaCategoriaNoPagamentoUnico(form: {
  regra_repeticao: RegraRepeticao
  modalidade_parcelamento: ModalidadeParcelamento
  categoria?: string | null
}): boolean {
  const pagamentoUnico =
    form.regra_repeticao === 'avulso' && form.modalidade_parcelamento !== 'parcelado'
  return pagamentoUnico && !form.categoria
}
