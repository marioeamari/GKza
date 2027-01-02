import type {
  PrecCanalModalidadeRecord,
  PrecCanalRecord,
  PrecKitRecord,
  PrecPrecificacaoRecord,
  PrecProdutoRecord,
  PrecTaxaRecord,
} from '@/types/precificacao'
import {
  calcularDemonstrativo,
  resolverTributosModalidade,
  type DemonstrativoResultado,
} from './calculo'

/**
 * Refaz a conta de um cenário salvo com o custo e as taxas de hoje (tela
 * Cenários & Repositório). Os impostos vêm só da modalidade, como no
 * Comparador, que grava o lucro na aprovação: é esse lucro que o Lucro por
 * Canais usa. Nunca assumir um valor de MEI para loja do Simples Nacional.
 */
export function demonstrativoDoCenario(p: {
  cenario: PrecPrecificacaoRecord
  produto: PrecProdutoRecord
  canal?: PrecCanalRecord | null
  modalidade?: PrecCanalModalidadeRecord | null
  taxas: PrecTaxaRecord[]
  /** Obrigatório para kit/combo: sem ele o custo dos itens fica de fora */
  kit?: Pick<PrecKitRecord, 'itens' | 'custos_adicionais'> | null
}): DemonstrativoResultado {
  const { cenario, produto, canal, modalidade, taxas, kit } = p
  return calcularDemonstrativo({
    produto: {
      sku: produto.sku,
      nome: produto.nome,
      tipo: produto.tipo,
      categoria: produto.categoria,
      peso_g: produto.peso_g,
      dimensao_comprimento_cm: produto.dimensao_comprimento_cm,
      dimensao_largura_cm: produto.dimensao_largura_cm,
      dimensao_altura_cm: produto.dimensao_altura_cm,
      composicao: produto.composicao,
      perda_pct: produto.perda_pct,
      custo_aquisicao_unitario: produto.custo_aquisicao_unitario,
      despesas_compra: produto.despesas_compra,
      custo_etiqueta: produto.custo_etiqueta,
      custo_adicional_embalagem: produto.custo_adicional_embalagem,
      kit_itens: kit?.itens?.map((it) => ({
        produto_id: it.produto_id,
        nome: it.nome,
        qtd_efetiva: it.qtd_efetiva,
        perda_pct: it.perda_pct,
        custo_unitario: it.custo_unitario,
      })),
      kit_custos_adicionais: kit?.custos_adicionais,
    },
    preco_anunciado: cenario.preco_aprovado || cenario.premissas?.preco_venda || 0,
    descontos: Array.isArray(cenario.premissas?.descontos)
      ? cenario.premissas.descontos.map((d) => ({
          nome: d.nome || 'Desconto',
          tipo: d.tipo || ('percentual' as const),
          valor: d.valor || 0,
          financiado_por: d.financiado_por || ('vendedor' as const),
        }))
      : [],
    taxas: taxas
      .filter(
        (t) => t.canal === cenario.canal && (!t.modalidade || t.modalidade === cenario.modalidade),
      )
      .map((t) => ({
        id: t.id,
        nome: t.nome,
        base_calculo: t.base_calculo,
        tipo_valor: t.tipo_valor,
        valor: t.valor,
        condicao: t.condicao,
        responsavel: t.responsavel,
        tipo_regra: t.tipo_regra,
        financiado_por: t.financiado_por,
        status_conferencia: t.status_conferencia,
      })),
    tributos: resolverTributosModalidade({ modalidade, canal }).tributos,
    prazo_recebimento_dias: modalidade?.prazo_recebimento_dias || 0,
  })
}
