/**
 * Regras da página Receitas e da Entrada Rápida (pedido do Mario, 24/12/2026).
 * Todo dinheiro que entra é lançado por aqui: no computador entra direto; no celular
 * fica "a conferir" até alguém confirmar na página Receitas.
 */
import type { Categoria, Conta, Lancamento, TelegramRegistroPendente } from '@/types/domain'
import { ehDescontoFatura } from '@/lib/faturas'

export type TipoOrigem = 'canal' | 'cliente' | 'outro'

export interface ReceitaForm {
  valor: number
  tipoOrigem: TipoOrigem
  /** Nome do canal, do cliente ou descrição livre. */
  origem: string
  conta: string
  data: string // 'YYYY-MM-DD'
  categoria: string
  observacoes: string
}

export const receitaVazia = (hoje: string, conta = ''): ReceitaForm => ({
  valor: 0,
  tipoOrigem: 'canal',
  origem: '',
  conta,
  data: hoje,
  categoria: '',
  observacoes: '',
})

const limpar = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 120)

/** Como a receita aparece no sistema. */
export function descricaoReceita(tipo: TipoOrigem, origem: string): string {
  const nome = limpar(origem)
  if (tipo === 'canal') return `Saque ${nome}`
  if (tipo === 'cliente') return nome ? `Recebimento de ${nome}` : 'Recebimento de cliente'
  return nome
}

/** Caminho inverso, para reabrir um registro no formulário. */
export function origemDaDescricao(descricao: string): Pick<ReceitaForm, 'tipoOrigem' | 'origem'> {
  if (descricao.startsWith('Saque '))
    return { tipoOrigem: 'canal', origem: descricao.slice('Saque '.length) }
  if (descricao === 'Recebimento de cliente') return { tipoOrigem: 'cliente', origem: '' }
  if (descricao.startsWith('Recebimento de '))
    return { tipoOrigem: 'cliente', origem: descricao.slice('Recebimento de '.length) }
  return { tipoOrigem: 'outro', origem: descricao }
}

/** Categoria sugerida pela origem; quem lança pode trocar. */
export function categoriaSugerida(tipo: TipoOrigem, categorias: Categoria[]): string {
  const receitas = categorias.filter((c) => c.tipo === 'receita')
  const por = (nome: string) => receitas.find((c) => c.nome.toLowerCase() === nome)?.id
  if (tipo === 'canal') return por('vendas marketplace') || receitas[0]?.id || ''
  if (tipo === 'cliente') return por('vendas diretas') || receitas[0]?.id || ''
  return ''
}

export function validarReceita(f: ReceitaForm, exigirCategoria = true): string | null {
  if (!(f.valor > 0)) return 'Informe o valor recebido.'
  if (f.tipoOrigem === 'canal' && !limpar(f.origem)) return 'Escolha de qual canal veio.'
  if (f.tipoOrigem === 'outro' && !limpar(f.origem)) return 'Escreva do que é esta receita.'
  if (!f.conta) return 'Escolha em qual conta o dinheiro entrou.'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.data)) return 'Informe a data em que o dinheiro entrou.'
  if (exigirCategoria && !f.categoria) return 'Escolha a categoria.'
  return null
}

/**
 * Dados do lançamento. Receita é sempre dinheiro que já entrou: status "pago" em qualquer
 * conta. (A tela antiga gravava "pendente" quando a conta também era cartão, como o
 * Sicred, e o valor nunca chegava ao saldo.)
 */
export function dadosLancamentoReceita(f: ReceitaForm) {
  return {
    descricao: descricaoReceita(f.tipoOrigem, f.origem),
    valor: Math.round(f.valor * 100) / 100,
    tipo: 'receita' as const,
    status: 'pago' as const,
    data: `${f.data} 12:00:00.000Z`,
    competencia: f.data.slice(0, 7),
    conta: f.conta,
    categoria: f.categoria,
    observacoes: f.observacoes.trim(),
  }
}

export const formDoRegistro = (
  r: Pick<
    Lancamento | TelegramRegistroPendente,
    'descricao' | 'valor' | 'conta' | 'data' | 'categoria' | 'observacoes'
  >,
): ReceitaForm => ({
  ...origemDaDescricao(r.descricao || ''),
  valor: r.valor || 0,
  conta: r.conta || '',
  data: String(r.data || '').slice(0, 10),
  categoria: r.categoria || '',
  observacoes: r.observacoes || '',
})

/** Entradas de verdade: desconto de fatura é acerto com o banco, não dinheiro recebido. */
export const ehReceitaDeVerdade = (l: Lancamento) => l.tipo === 'receita' && !ehDescontoFatura(l)

/** Contas que recebem dinheiro, na ordem do cadastro. */
export const contasParaReceber = (contas: Conta[]) => contas.filter((c) => c.ativa)
