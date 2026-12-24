import { ClientResponseError, type RecordListOptions, type RecordOptions } from 'pocketbase'

import pb from '@/lib/pocketbase/client'
import { pagoForaDoCredito } from '@/lib/faturas'
import { alocarPagamentoFaturaFifo } from '@/lib/despesas-pipeline'
import type { Categoria, Conta, Lancamento } from '@/types/domain'

const listAll = <T>(collection: string, options?: RecordListOptions) =>
  pb.collection<T>(collection).getFullList({ ...options })

/** Categoria de despesa/receita pelo nome; cria na primeira vez que for usada. */
async function garantirCategoria(nome: string, tipo: 'despesa' | 'receita', cor: string) {
  const achadas = await pb.collection<Categoria>('categorias').getList(1, 1, {
    filter: pb.filter('nome = {:nome} && tipo = {:tipo}', { nome, tipo }),
  })
  if (achadas.items[0]) return achadas.items[0].id
  return (await pb.collection<Categoria>('categorias').create({ nome, tipo, cor })).id
}

export const financeService = {
  listLancamentos: (options?: RecordListOptions) =>
    listAll<Lancamento>('lancamentos', {
      sort: '-data,-created',
      expand:
        'conta,categoria,empresa,pessoa,cartao_fatura_conta,despesas_ocorrencias_via_lancamento.compromisso.metodo_pagamento',
      ...options,
    }),
  pageLancamentos: (page: number, perPage = 25, options?: RecordListOptions) =>
    pb.collection<Lancamento>('lancamentos').getList(page, perPage, {
      sort: '-data,-created',
      expand:
        'conta,categoria,empresa,pessoa,cartao_fatura_conta,despesas_ocorrencias_via_lancamento.compromisso.metodo_pagamento',
      ...options,
    }),
  saveLancamento: (data: Partial<Lancamento> | FormData, id?: string, options?: RecordOptions) =>
    id
      ? pb.collection<Lancamento>('lancamentos').update(id, data, options)
      : pb.collection<Lancamento>('lancamentos').create(data, options),
  deleteLancamento: (id: string) => pb.collection('lancamentos').delete(id),

  /**
   * Pagar Fatura de Cartão (Quitação Total ou Parcial com Baixa Cronológica):
   * 1. Cria um lançamento de despesa na conta pagadora (saída de caixa) na data do pagamento.
   * 2. Quando itens Detalhados (com data e valor) são fornecidos ou quando valorPago < total,
   *    ordena cronologicamente (mais antigas primeiro) e quita até esgotar o valor pago.
   *    Caso contrário, quita todos os itensIds fornecidos.
   * 3. Marca os itens quitados com fatura_paga = true, fatura_pagamento_id e status = 'pago'.
   * 4. Juros/multa viram outra saída, na categoria "Juros e multas"; desconto do banco vira
   *    registro à parte (não mexe em saldo) para a fatura fechar (Mario, 24/12/2026).
   * 5. Se algo falhar no meio, o pagamento é desfeito para não ficar pela metade.
   * 6. Preserva a idempotência HTTP 404: se o item já foi excluído, segue em frente sem falhar.
   */
  pagarFaturaCartao: async (params: {
    cartaoContaId: string
    competencia: string // 'YYYY-MM'
    valorPago: number
    dataPagamento: string // 'YYYY-MM-DD'
    contaPagadoraId: string
    descricaoFatura: string
    categoriaId?: string
    observacoes?: string
    itensIds?: string[]
    itens?: Array<{ id: string; valor?: number; data?: string; created?: string }>
    /** Pago antes que não coube em nenhuma compra (pagamento parcial anterior). */
    creditoAnterior?: number
    /** Juros e multa cobrados além de valorPago. */
    juros?: number
    /** Diferença perdoada pelo banco ao dar a fatura por quitada. */
    desconto?: number
  }) => {
    const juros = Math.max(0, params.juros || 0)
    const desconto = Math.max(0, params.desconto || 0)
    // Categorias antes de gravar qualquer dinheiro: se falhar, nada foi registrado
    const categoriaJuros =
      juros > 0 ? await garantirCategoria('Juros e multas', 'despesa', '#B7791F') : ''
    const categoriaDesconto =
      desconto > 0 ? await garantirCategoria('Descontos obtidos', 'receita', '#1E6F5C') : ''
    // Determinar os itens a serem quitados
    let itensParaQuitarIds: string[] = []

    if (params.itens && params.itens.length > 0) {
      // Ordenação cronológica: mais antigas primeiro
      const itensOrdenados = [...params.itens].sort((a, b) => {
        const dataA = (a.data || a.created || '').slice(0, 10)
        const dataB = (b.data || b.created || '').slice(0, 10)
        if (dataA !== dataB) return dataA.localeCompare(dataB)
        const valA = Number(a.valor) || 0
        const valB = Number(b.valor) || 0
        return valA - valB
      })

      const fifoRes = alocarPagamentoFaturaFifo(
        itensOrdenados.map((it) => ({
          id: it.id,
          valor: Number(it.valor) || 0,
          data: it.data,
          created: it.created,
        })),
        params.valorPago + (params.creditoAnterior || 0) + desconto,
      )
      itensParaQuitarIds = fifoRes.itensQuitadosIds
    } else if (params.itensIds && params.itensIds.length > 0) {
      itensParaQuitarIds = [...params.itensIds]
    }

    const obsTexto =
      params.observacoes ||
      `Quitação de ${itensParaQuitarIds.length} compra(s) do ciclo ${params.competencia}`

    // 1. Criar lançamento de saída de caixa na conta pagadora
    const lancamentoPagamento = await pb.collection<Lancamento>('lancamentos').create({
      descricao: `Pagamento: ${params.descricaoFatura}`,
      valor: params.valorPago,
      tipo: 'despesa',
      data: `${params.dataPagamento} 12:00:00`,
      status: 'pago',
      conta: params.contaPagadoraId,
      categoria: params.categoriaId || null,
      is_pagamento_fatura: true,
      cartao_fatura_conta: params.cartaoContaId,
      competencia: params.competencia,
      observacoes: obsTexto,
    })

    try {
      // 2. Atualizar as compras do cartão quitadas nesta fatura
      for (const itemId of itensParaQuitarIds) {
        try {
          await pb.collection('lancamentos').update(itemId, {
            fatura_paga: true,
            fatura_pagamento_id: lancamentoPagamento.id,
            status: 'pago',
          })
        } catch (err: any) {
          // Idempotência: se o item já foi excluído do banco (HTTP 404), trata como sucesso/ignora
          // e não interrompe a quitação da fatura nem deixa erro estourar na tela.
          if (
            (err instanceof ClientResponseError && err.status === 404) ||
            err?.status === 404 ||
            err?.response?.status === 404
          ) {
            console.info(
              `Item ${itemId} da fatura já não existe no banco (404) — ignorando como sucesso idempotente.`,
            )
            continue
          }
          console.warn(`Erro ao atualizar item ${itemId} da fatura:`, err)
          throw err
        }
      }

      // 3. Juros e desconto, ligados a este pagamento (saem juntos ao desfazer)
      const extra = {
        data: `${params.dataPagamento} 12:00:00`,
        status: 'pago',
        cartao_fatura_conta: params.cartaoContaId,
        fatura_pagamento_id: lancamentoPagamento.id,
        competencia: params.competencia,
      }
      if (juros > 0) {
        await pb.collection('lancamentos').create({
          ...extra,
          descricao: `Juros e multa: ${params.descricaoFatura}`,
          valor: juros,
          tipo: 'despesa',
          conta: params.contaPagadoraId,
          categoria: categoriaJuros,
        })
      }
      if (desconto > 0) {
        await pb.collection('lancamentos').create({
          ...extra,
          descricao: `Desconto: ${params.descricaoFatura}`,
          valor: desconto,
          tipo: 'receita',
          conta: params.cartaoContaId,
          categoria: categoriaDesconto,
        })
      }
    } catch (err) {
      try {
        await financeService.estornarPagamentoFaturaCartao({
          pagamentoLancamentoId: lancamentoPagamento.id,
          cartaoContaId: params.cartaoContaId,
          competencia: params.competencia,
        })
      } catch (erroAoDesfazer) {
        console.warn('Não foi possível desfazer o pagamento incompleto:', erroAoDesfazer)
      }
      throw err
    }

    return lancamentoPagamento
  },

  /**
   * Desfazer pagamento da fatura:
   * 1. Remove o lançamento de pagamento da conta bancária/caixa (estorna o dinheiro pro caixa)
   * 2. Desmarca fatura_paga dos itens vinculados a esta fatura
   */
  estornarPagamentoFaturaCartao: async (params: {
    pagamentoLancamentoId: string
    cartaoContaId: string
    competencia: string
  }) => {
    // 1. Desmarcar SÓ as compras quitadas por ESTE pagamento (R22, 16/12/2026).
    // Antes a busca incluía todas as compras do cartão na competência, e desfazer um
    // pagamento parcial desmarcava também as compras quitadas por outro pagamento.
    // Sem id de pagamento (faturas antigas, sem vínculo), desmarca apenas as compras
    // pagas da competência que não têm vínculo com nenhum pagamento.
    const filtro = params.pagamentoLancamentoId
      ? pb.filter("conta = {:conta} && fatura_pagamento_id = {:pag} && cartao_fatura_conta = ''", {
          conta: params.cartaoContaId,
          pag: params.pagamentoLancamentoId,
        })
      : pb.filter(
          "conta = {:conta} && competencia = {:comp} && fatura_paga = true && fatura_pagamento_id = ''",
          { conta: params.cartaoContaId, comp: params.competencia },
        )
    const itens = await pb.collection<Lancamento>('lancamentos').getFullList({
      filter: filtro,
      expand: 'despesas_ocorrencias_via_lancamento.compromisso.metodo_pagamento',
    })

    for (const item of itens) {
      try {
        await pb.collection('lancamentos').update(item.id, {
          fatura_paga: false,
          fatura_pagamento_id: null,
          // Boleto ou Pix marcado por engano continua pago: o dinheiro dele já saiu
          status: pagoForaDoCredito(item) ? 'pago' : 'pendente',
        })
      } catch (err: any) {
        if (
          (err instanceof ClientResponseError && err.status === 404) ||
          err?.status === 404 ||
          err?.response?.status === 404
        ) {
          continue
        }
        console.warn(`Erro ao desmarcar item ${item.id} da fatura:`, err)
      }
    }

    // 2. Excluir juros e desconto deste pagamento e, por fim, o próprio pagamento
    if (params.pagamentoLancamentoId) {
      const extras = await pb.collection<Lancamento>('lancamentos').getFullList({
        filter: pb.filter(
          'fatura_pagamento_id = {:pag} && cartao_fatura_conta = {:conta} && is_pagamento_fatura != true',
          { pag: params.pagamentoLancamentoId, conta: params.cartaoContaId },
        ),
      })
      for (const extra of extras) await pb.collection('lancamentos').delete(extra.id)
      try {
        await pb.collection('lancamentos').delete(params.pagamentoLancamentoId)
      } catch (err) {
        console.warn(`Lançamento de pagamento já havia sido removido:`, err)
      }
    }
  },

  listContas: () => listAll<Conta>('contas', { sort: 'ordem,-ativa,nome' }),
  reordenarContas: async (idsOrdenados: string[]) => {
    await Promise.all(
      idsOrdenados.map((id, index) => pb.collection('contas').update(id, { ordem: index + 1 })),
    )
  },
  saveConta: (data: Partial<Conta>, id?: string) =>
    id
      ? pb.collection<Conta>('contas').update(id, data)
      : pb.collection<Conta>('contas').create(data),
  deleteConta: (id: string) => pb.collection('contas').delete(id),
  listCategorias: () => listAll<Categoria>('categorias', { sort: 'tipo,nome' }),
  saveCategoria: (data: Partial<Categoria>, id?: string) =>
    id
      ? pb.collection<Categoria>('categorias').update(id, data)
      : pb.collection<Categoria>('categorias').create(data),
  deleteCategoria: (id: string) => pb.collection('categorias').delete(id),
}
