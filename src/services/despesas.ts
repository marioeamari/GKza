import { ClientResponseError, type RecordListOptions, type RecordOptions } from 'pocketbase'
import pb from '@/lib/pocketbase/client'
import {
  calcularFaturaCartao,
  calcularCicloParcelaCartao,
  calcularCompetenciaEVencimento,
  calcularVencimentoFatura,
} from '@/lib/cartao-fatura'
import { verificarPodeGerarOcorrencia } from '@/lib/despesas-pipeline'
import type {
  Categoria,
  Conta,
  ContaTipoPagamento,
  ContextoTipo,
  DespesaCompromisso,
  DespesaOcorrencia,
  Lancamento,
  MetodoPagamento,
  SecaoDespesa,
  TagItem,
  TipoDespesa,
  TipoDizimo,
  ConfigCalculo,
  TipoCalculoDizimo,
} from '@/types/domain'
import { CONTA_TIPOS_PAGAMENTO_FALLBACK } from '@/types/domain'
import { getLocalDateStr } from '@/lib/format'

/**
 * Verifica se a conta aceita pagamentos via Crédito (baseado exclusivamente em tipos_pagamento)
 */
export const contaAceitaCredito = (conta?: Conta | null): boolean => {
  if (!conta) return false
  if (conta.tipo === 'cartao') return true
  const rawTipos = conta.tipos_pagamento
  const tipos =
    Array.isArray(rawTipos) && rawTipos.length > 0
      ? rawTipos
      : typeof rawTipos === 'string'
        ? [rawTipos]
        : CONTA_TIPOS_PAGAMENTO_FALLBACK[conta.tipo] || []
  return tipos.some((t) => String(t).toLowerCase().includes('credito'))
}

/**
 * Identifica se um método de pagamento corresponde à modalidade Crédito.
 * Aceita objeto MetodoPagamento, ID do método (com metodosList opcional para lookup) ou string com código/nome.
 * Identifica crédito por:
 * - código 'Credito' ou 'cartao_credito' (case insensitive)
 * - nome contendo 'crédito' ou 'credito' (excluindo 'débito' / 'debito')
 * - tipo 'cartao' ou 'credito' desde que o nome/código NÃO contenha débito
 */
export const isMetodoCredito = (
  metodo?: MetodoPagamento | string | null,
  metodosList?: MetodoPagamento[],
): boolean => {
  if (!metodo) return false

  let metodoObj: MetodoPagamento | undefined

  if (typeof metodo === 'object') {
    metodoObj = metodo
  } else if (typeof metodo === 'string') {
    if (metodosList && metodosList.length > 0) {
      metodoObj = metodosList.find((m) => m.id === metodo || m.codigo === metodo)
    }
  }

  const codigo = (metodoObj ? metodoObj.codigo : typeof metodo === 'string' ? metodo : '') || ''
  const nome = (metodoObj ? metodoObj.nome : typeof metodo === 'string' ? metodo : '') || ''
  const tipo = (metodoObj ? metodoObj.tipo : '') || ''

  const cLower = codigo.toLowerCase().trim()
  const nLower = nome.toLowerCase().trim()
  const tLower = tipo.toLowerCase().trim()

  // Se explicitamente falar em débito, nunca é crédito
  if (nLower.includes('débito') || nLower.includes('debito') || cLower.includes('debito')) {
    return false
  }

  // Código conhecido
  if (
    cLower === 'credito' ||
    cLower === 'cartao_credito' ||
    cLower === 'cartao-credito' ||
    cLower === 'cartaocredito'
  ) {
    return true
  }

  // Nome contém crédito/credito
  if (nLower.includes('crédito') || nLower.includes('credito')) {
    return true
  }

  // Tipo 'cartao' sem débito (e que não seja pix/boleto/transferencia/dinheiro)
  if (tLower === 'cartao' || tLower === 'credito') {
    return true
  }

  return false
}

const listAll = async <T>(collection: string, options?: RecordListOptions): Promise<T[]> => {
  return pb.collection<T>(collection).getFullList<T>({ batch: 200, ...options })
}

export const despesasService = {
  // Tags
  listTags: () => listAll<TagItem>('tags', { sort: 'nome' }),
  saveTag: (data: Partial<TagItem>, id?: string) =>
    id
      ? pb.collection<TagItem>('tags').update(id, data)
      : pb.collection<TagItem>('tags').create(data),
  deleteTag: (id: string) => pb.collection('tags').delete(id),

  // Tipos de Despesa
  listTiposDespesa: () => listAll<TipoDespesa>('tipos_despesa', { sort: 'nome' }),
  saveTipoDespesa: (data: Partial<TipoDespesa>, id?: string) =>
    id
      ? pb.collection<TipoDespesa>('tipos_despesa').update(id, data)
      : pb.collection<TipoDespesa>('tipos_despesa').create(data),
  deleteTipoDespesa: (id: string) => pb.collection('tipos_despesa').delete(id),

  // Métodos de Pagamento
  listMetodosPagamento: () =>
    listAll<MetodoPagamento>('metodos_pagamento', { sort: 'nome', expand: 'conta_padrao' }),
  saveMetodoPagamento: (data: Partial<MetodoPagamento>, id?: string) =>
    id
      ? pb.collection<MetodoPagamento>('metodos_pagamento').update(id, data)
      : pb.collection<MetodoPagamento>('metodos_pagamento').create(data),
  deleteMetodoPagamento: (id: string) => pb.collection('metodos_pagamento').delete(id),

  // Tipos de Dízimo
  listTiposDizimo: () => listAll<TipoDizimo>('tipos_dizimo', { sort: 'nome' }),
  saveTipoDizimo: (data: Partial<TipoDizimo>, id?: string) =>
    id
      ? pb.collection<TipoDizimo>('tipos_dizimo').update(id, data)
      : pb.collection<TipoDizimo>('tipos_dizimo').create(data),
  deleteTipoDizimo: (id: string) => pb.collection('tipos_dizimo').delete(id),

  // Configurações de Cálculos (Dízimo, Oferta, Primícias)
  listConfigCalculos: () => listAll<ConfigCalculo>('config_calculos', { sort: 'tipo' }),
  getConfigCalculo: async (tipo: TipoCalculoDizimo): Promise<ConfigCalculo | null> => {
    try {
      const records = await pb.collection<ConfigCalculo>('config_calculos').getList(1, 1, {
        filter: `tipo = '${tipo}'`,
      })
      return records.items[0] || null
    } catch {
      return null
    }
  },
  saveConfigCalculo: async (
    tipo: TipoCalculoDizimo,
    data: { percentual?: number; descricao?: string },
  ) => {
    const existing = await despesasService.getConfigCalculo(tipo)
    if (existing) {
      return pb.collection<ConfigCalculo>('config_calculos').update(existing.id, data)
    }
    return pb.collection<ConfigCalculo>('config_calculos').create({ tipo, ...data })
  },

  // Compromissos
  listCompromissos: (options?: RecordListOptions) =>
    listAll<DespesaCompromisso>('despesas_compromisso', {
      sort: '-ativo,descricao',
      expand:
        'empresa,pessoa,titular_pessoa,titular_empresa,categoria,tag,tipo_despesa,metodo_pagamento,conta_padrao,tipo_dizimo',
      ...options,
    }),
  saveCompromisso: (
    data: Partial<DespesaCompromisso> | FormData,
    id?: string,
    options?: RecordOptions,
  ) => {
    // Se for FormData, sanitiza regra_repeticao se necessário
    if (data instanceof FormData) {
      const regra = data.get('regra_repeticao')
      const mod = data.get('modalidade_parcelamento')
      if (regra === 'parcelado' || mod === 'parcelado') {
        data.set('regra_repeticao', 'mensal')
      }
      return id
        ? pb.collection<DespesaCompromisso>('despesas_compromisso').update(id, data, options)
        : pb.collection<DespesaCompromisso>('despesas_compromisso').create(data, options)
    }

    // Sanitização de segurança: a collection despesas_compromisso só aceita 'mensal' | 'anual' | 'avulso'
    // no campo regra_repeticao. Se vier 'parcelado' ou se modalidade_parcelamento for 'parcelado',
    // regra_repeticao deve ser 'mensal'.
    const sanitizedData = { ...data }
    if (
      sanitizedData.regra_repeticao === ('parcelado' as any) ||
      sanitizedData.modalidade_parcelamento === 'parcelado'
    ) {
      sanitizedData.regra_repeticao = 'mensal'
    }
    return id
      ? pb.collection<DespesaCompromisso>('despesas_compromisso').update(id, sanitizedData, options)
      : pb.collection<DespesaCompromisso>('despesas_compromisso').create(sanitizedData, options)
  },
  deleteCompromisso: async (id: string) => {
    try {
      return await pb.collection('despesas_compromisso').delete(id)
    } catch (err) {
      if (err instanceof ClientResponseError && err.status === 404) {
        // Idempotência: o registro já não existe mais no backend (excluído anteriormente ou por cascata)
        return true
      }
      throw err
    }
  },

  /**
   * Altera o status ativo de um compromisso (desativar ou reativar).
   * Opcionalmente, ao desativar, exclui em lote todas as ocorrências com status 'prevista' (não pagas),
   * preservando rigorosamente as ocorrências já pagas e lançamentos associados.
   */
  setCompromissoAtivo: async (params: {
    compromissoId: string
    ativo: boolean
    excluirPrevistas?: boolean
  }) => {
    const { compromissoId, ativo, excluirPrevistas = false } = params

    // 1. Atualiza o status ativo do compromisso
    const compromissoAtualizado = await pb
      .collection<DespesaCompromisso>('despesas_compromisso')
      .update(compromissoId, { ativo })

    let ocorrenciasExcluidas = 0

    // 2. Se for desativação e o usuário optou por excluir ocorrências previstas futuras
    if (!ativo && excluirPrevistas) {
      try {
        const ocorrenciasPrevistas = await listAll<DespesaOcorrencia>('despesas_ocorrencias', {
          filter: `compromisso = '${compromissoId}' && status = 'prevista'`,
        })

        // Exclusão sequencial das previstas (sem tocar em pagas)
        for (const oc of ocorrenciasPrevistas) {
          if (oc.status === 'prevista' && !oc.data_pagamento) {
            try {
              await pb.collection('despesas_ocorrencias').delete(oc.id)
            } catch (delErr) {
              if (delErr instanceof ClientResponseError && delErr.status === 404) {
                // Já excluído, ignora
              } else {
                throw delErr
              }
            }
            ocorrenciasExcluidas++
          }
        }
      } catch (err) {
        console.warn(
          `[setCompromissoAtivo] Falha ao excluir ocorrências previstas do compromisso ${compromissoId}:`,
          err,
        )
      }
    }

    return { compromisso: compromissoAtualizado, ocorrenciasExcluidas }
  },

  // Ocorrências
  listOcorrencias: (options?: RecordListOptions) =>
    listAll<DespesaOcorrencia>('despesas_ocorrencias', {
      sort: 'data_vencimento',
      expand:
        'compromisso,compromisso.tag,compromisso.categoria,compromisso.tipo_despesa,compromisso.metodo_pagamento,compromisso.titular_pessoa,compromisso.titular_empresa,compromisso.conta_padrao,conta,tipo_dizimo,lancamento',
      ...options,
    }),
  saveOcorrencia: (data: Partial<DespesaOcorrencia>, id?: string, options?: RecordOptions) =>
    id
      ? pb.collection<DespesaOcorrencia>('despesas_ocorrencias').update(id, data, options)
      : pb.collection<DespesaOcorrencia>('despesas_ocorrencias').create(data, options),
  atualizarOcorrencia: (id: string, data: Partial<DespesaOcorrencia>, options?: RecordOptions) =>
    pb.collection<DespesaOcorrencia>('despesas_ocorrencias').update(id, data, options),
  deleteOcorrencia: async (id: string) => {
    // Busca a ocorrência para verificar se há lançamento financeiro vinculado
    try {
      const oc = await pb.collection<DespesaOcorrencia>('despesas_ocorrencias').getOne(id)
      if (oc.lancamento) {
        try {
          await pb.collection('lancamentos').delete(oc.lancamento)
        } catch (e) {
          if (e instanceof ClientResponseError && e.status === 404) {
            // Lançamento já não existe
          } else {
            console.warn('Lançamento vinculado já havia sido removido ou não encontrado:', e)
          }
        }
      }
    } catch (e) {
      if (e instanceof ClientResponseError && e.status === 404) {
        // A própria ocorrência não existe mais
        return true
      }
      console.warn('Ocorrência não encontrada antes de excluir:', e)
    }

    try {
      return await pb.collection('despesas_ocorrencias').delete(id)
    } catch (err) {
      if (err instanceof ClientResponseError && err.status === 404) {
        // Idempotência: ocorrência já excluída
        return true
      }
      throw err
    }
  },

  /**
   * Helper interno para resolver com máxima robustez o ID da categoria
   * para o lançamento financeiro da despesa.
   *
   * Ordem de prioridade:
   * (a) Categoria explícita informada no parâmetro (se string não-vazia);
   * (b) compRecord?.categoria (string ou objeto expandido com .id);
   * (c) ocorrAtual?.expand?.compromisso?.categoria (string ou objeto expandido com .id);
   * (d) Fallback defensivo: primeira categoria de tipo "despesa" no banco;
   * (e) Se tudo falhar, lança erro claro em pt-BR (nunca envia null/blank para lancamentos).
   */
  resolverCategoriaDespesa: async (
    categoriaParam?: unknown,
    compRecord?: unknown,
    ocorrAtual?: unknown,
  ): Promise<string> => {
    // (a) Parâmetro explícito
    if (typeof categoriaParam === 'string' && categoriaParam.trim() !== '') {
      return categoriaParam.trim()
    }
    if (
      categoriaParam &&
      typeof categoriaParam === 'object' &&
      typeof (categoriaParam as any).id === 'string' &&
      (categoriaParam as any).id.trim() !== ''
    ) {
      return (categoriaParam as any).id.trim()
    }

    // (b) compRecord.categoria
    const comp = compRecord as any
    if (comp) {
      if (typeof comp.categoria === 'string' && comp.categoria.trim() !== '') {
        return comp.categoria.trim()
      }
      if (
        comp.categoria &&
        typeof comp.categoria === 'object' &&
        typeof comp.categoria.id === 'string' &&
        comp.categoria.id.trim() !== ''
      ) {
        return comp.categoria.id.trim()
      }
      if (
        comp.expand?.categoria &&
        typeof comp.expand.categoria === 'object' &&
        typeof comp.expand.categoria.id === 'string' &&
        comp.expand.categoria.id.trim() !== ''
      ) {
        return comp.expand.categoria.id.trim()
      }
    }

    // (c) ocorrAtual.expand.compromisso.categoria
    const oc = ocorrAtual as any
    const ocComp = oc?.expand?.compromisso
    if (ocComp) {
      if (typeof ocComp.categoria === 'string' && ocComp.categoria.trim() !== '') {
        return ocComp.categoria.trim()
      }
      if (
        ocComp.categoria &&
        typeof ocComp.categoria === 'object' &&
        typeof ocComp.categoria.id === 'string' &&
        ocComp.categoria.id.trim() !== ''
      ) {
        return ocComp.categoria.id.trim()
      }
      if (
        ocComp.expand?.categoria &&
        typeof ocComp.expand.categoria === 'object' &&
        typeof ocComp.expand.categoria.id === 'string' &&
        ocComp.expand.categoria.id.trim() !== ''
      ) {
        return ocComp.expand.categoria.id.trim()
      }
    }

    // Se tudo vazio, aborta com erro amigável (sem fallback silencioso)
    throw new Error('O compromisso não tem categoria definida — edite-o antes de baixar')
  },

  /**
   * Baixa uma ocorrência:
   * 1. Atualiza a ocorrência para 'paga' com data_pagamento e valor_pago
   * 2. Cria lançamento financeiro no caixa/banco correspondente
   * 3. Vincula o ID do lançamento na ocorrência
   */
  baixarOcorrencia: async (params: {
    ocorrenciaId: string
    valorPago: number
    dataPagamento: string // 'YYYY-MM-DD'
    contaId: string
    categoriaId?: string
    empresaId?: string
    pessoaId?: string
    observacoes?: string
    comprovanteArquivo?: File | null
    descricao: string
    dizimoPercentual?: number
    /** Baixa automática: não faz nada se a ocorrência já não estiver prevista. */
    apenasSePrevista?: boolean
  }) => {
    let contaObj: Conta | null = null
    try {
      contaObj = await pb.collection<Conta>('contas').getOne(params.contaId)
    } catch {
      /* intentionally ignored */
    }

    // Busca dados prévios da ocorrência para conferir o compromisso e método de pagamento
    const ocorrAtual = await pb
      .collection<DespesaOcorrencia>('despesas_ocorrencias')
      .getOne(params.ocorrenciaId)

    // Baixa automática (fechamento da fatura): outra tela/aparelho já deu baixa → ignora
    if (params.apenasSePrevista && ocorrAtual.status !== 'prevista') {
      return { lancamento: null, ocorrencia: ocorrAtual }
    }

    // Busca o registro completo do compromisso para obter data_inicio, regra, parcelas e dia_vencimento
    let compRecord: DespesaCompromisso | null = null
    const compId =
      typeof ocorrAtual.compromisso === 'object' && ocorrAtual.compromisso !== null
        ? (ocorrAtual.compromisso as any).id
        : ocorrAtual.compromisso
    if (compId) {
      try {
        compRecord = await pb.collection<DespesaCompromisso>('despesas_compromisso').getOne(compId)
      } catch {
        /* ignore */
      }
    }

    const metodoCompId =
      compRecord?.metodo_pagamento ||
      (typeof ocorrAtual.compromisso === 'object' && ocorrAtual.compromisso !== null
        ? (ocorrAtual.compromisso as any).metodo_pagamento
        : null)

    // Se a conta suportar crédito com dia_fechamento > 0 e o método for crédito
    // Regra: método crédito SOMENTE quando o método do compromisso for crédito E a conta suportar crédito.
    // Se método não-crédito (Pix, Débito, Boleto, etc.), nunca entra no ciclo da fatura mesmo se conta for tipo 'cartao'.
    const rawFechConta = Number((contaObj as any)?.dia_fechamento)
    const temFechamento = !isNaN(rawFechConta) && rawFechConta > 0
    const contaAceitaCred = contaObj ? contaAceitaCredito(contaObj) && temFechamento : false
    // isMetodoCredito precisa do REGISTRO do método: com só o id (ex.
    // 'r9qdfpwfe5143oe') nunca reconhecia crédito, e compra no cartão era
    // lançada como paga em vez de pendente na fatura.
    let metodoCompObj: MetodoPagamento | null = null
    if (metodoCompId) {
      try {
        metodoCompObj = await pb
          .collection<MetodoPagamento>('metodos_pagamento')
          .getOne(metodoCompId)
      } catch {
        /* sem acesso ao método: cai no reconhecimento pelo próprio texto */
      }
    }
    const ehMetodoCredito = metodoCompId ? isMetodoCredito(metodoCompObj || metodoCompId) : true
    const metodoEfetivoEhCredito = Boolean(contaObj) && contaAceitaCred && ehMetodoCredito

    // REGRA (0.0.291): a ocorrência é de CARTÃO quando o COMPROMISSO é crédito em conta
    // tipo cartao — INDEPENDENTE da conta escolhida para debitar a baixa (params.contaId).
    // Pagar uma despesa de cartão debitando em conta bancária/caixa é o caso típico e
    // NUNCA pode derrubar a guarda de preservação do ciclo da fatura.
    let contaCartaoCompromisso: Conta | null = null
    if (compRecord) {
      try {
        contaCartaoCompromisso = await despesasService.obterContaCartaoCompromisso({
          conta_padrao: compRecord.conta_padrao,
          metodo_pagamento: metodoCompId || undefined,
        })
      } catch {
        /* ignore */
      }
    }
    const ocorrEhCartaoCredito = Boolean(contaCartaoCompromisso)

    // REGRA DE CARTÃO DE CRÉDITO NO FLUXO DE PAGAMENTO:
    // 1. Competência e vencimento de despesas em cartão derivam EXCLUSIVAMENTE da data da compra
    //    (compromisso.data_inicio). Se a ocorrência já possui competência e vencimento definidos,
    //    o pagamento NUNCA deve alterá-los.
    // 2. A data_pagamento gravada na ocorrência é a DATA REAL digitada pelo usuário (pode anteceder o vencimento).
    // 3. O lançamento financeiro herda a competência da ocorrência (competenciaFinal) e usa a data real digitada.
    const numParcela =
      ocorrAtual.numero_parcela && ocorrAtual.numero_parcela > 0
        ? ocorrAtual.numero_parcela
        : compRecord?.parcela_inicial || 1
    const totParcelas =
      ocorrAtual.total_parcelas && ocorrAtual.total_parcelas > 0
        ? ocorrAtual.total_parcelas
        : compRecord?.total_parcelas || 1

    let competenciaFinal: string
    let vencimentoFinalIso: string

    // REGRA VIGENTE (0.0.291) — baixa de ocorrência de CARTÃO:
    // Se a ocorrência JÁ tem competência e data_vencimento, PRESERVA-OS intocados,
    // independentemente da conta pagadora (o ciclo da fatura deriva EXCLUSIVAMENTE da
    // data da compra — a data real do pagamento nunca recalcula competência de cartão).
    // Só quando FALTA competência ou vencimento é que a baixa os preenche, e aí sempre
    // pelas funções canônicas (calcularCompetenciaEVencimento / calcularCicloParcelaCartao)
    // usando a CONTA DE CARTÃO DO COMPROMISSO — nunca a conta bancária da baixa.
    //
    // REGRA DO MARIO (17/12/2026): vale também para conta comum (Pix, boleto, débito).
    // Conta paga adiantada (ex.: a de dezembro paga em 30/11) PERMANECE no mês da conta;
    // a data real do pagamento vai só em data_pagamento e no lançamento.
    if (ocorrAtual.competencia && ocorrAtual.data_vencimento) {
      competenciaFinal = ocorrAtual.competencia
      vencimentoFinalIso = ocorrAtual.data_vencimento
    } else if (ocorrEhCartaoCredito && contaCartaoCompromisso) {
      // Backfill canônico: ocorrência de cartão sem competência/vencimento
      const dataCompraBase = compRecord?.data_inicio
        ? compRecord.data_inicio.slice(0, 10)
        : params.dataPagamento
      const resRegraUnica = calcularCompetenciaEVencimento({
        dataCompra: dataCompraBase,
        conta: contaCartaoCompromisso,
        metodoEhCredito: true,
        diaVencimento: compRecord?.dia_vencimento,
        numeroParcela: numParcela,
        totalParcelas: totParcelas,
      })
      competenciaFinal = resRegraUnica.competencia
      vencimentoFinalIso = resRegraUnica.dataVencimentoIso
    } else {
      // Não-cartão SEM competência/vencimento (registro antigo): preenche pela regra única.
      // CORREÇÃO 16/12/2026 (defeito 1 da revisão): em despesa que se repete (mensal/anual,
      // não parcelada) a base TEM de ser a data real do pagamento. Antes usava a data de
      // início do compromisso, sem offset, e MOVIA a ocorrência paga para o primeiro mês da
      // série (ex.: internet de dezembro paga em 09/12 ia para agosto, venc. 10/08).
      // Parcelado continua pela data da compra + parcela; avulsa pela data da compra.
      const ehSerieNaoParcelada =
        !!compRecord && compRecord.regra_repeticao !== 'avulso' && Number(totParcelas) <= 1
      const dataCompraBase =
        compRecord?.data_inicio && !ehSerieNaoParcelada
          ? compRecord.data_inicio.slice(0, 10)
          : params.dataPagamento

      const resRegraUnica = calcularCompetenciaEVencimento({
        dataCompra: dataCompraBase,
        conta: contaObj,
        metodoEhCredito: metodoEfetivoEhCredito,
        diaVencimento: compRecord?.dia_vencimento,
        numeroParcela: numParcela,
        totalParcelas: totParcelas,
      })
      competenciaFinal = resRegraUnica.competencia
      vencimentoFinalIso = resRegraUnica.dataVencimentoIso
    }

    // Escrita de competência/data_vencimento na ocorrência (cartão OU conta comum):
    // NUNCA sobrescreve; só PREENCHE quando a ocorrência não os tem.
    const deveGravarDatasNaOcorrencia = !ocorrAtual.competencia || !ocorrAtual.data_vencimento

    // A data efetiva do pagamento é SEMPRE a data REAL digitada pelo usuário
    const dataEfetivaPagamentoStr = params.dataPagamento

    // Resolução robusta da categoria obrigatória do lançamento
    const categoriaEfetiva = await despesasService.resolverCategoriaDespesa(
      params.categoriaId,
      compRecord,
      ocorrAtual,
    )

    let lancamentoId: string | null = null
    let lancamento: any = null

    // Montagem dos dados do lançamento (usando FormData se houver comprovante)
    if (metodoEfetivoEhCredito && contaObj) {
      // Para cartão de crédito: a despesa entra na fatura do cartão referente ao ciclo.
      // O lançamento financeiro é criado como pendente de fatura (sem saída imediata de caixa)
      // até que a fatura inteira seja baixada/paga. O lançamento assume a competência da fatura e a data de vencimento da mesma.
      if (params.comprovanteArquivo) {
        const fd = new FormData()
        fd.append('descricao', params.descricao)
        fd.append('valor', String(params.valorPago))
        fd.append('tipo', 'despesa')
        fd.append('data', `${dataEfetivaPagamentoStr} 12:00:00`)
        fd.append('status', 'pendente')
        fd.append('conta', params.contaId)
        fd.append('categoria', categoriaEfetiva)
        if (params.empresaId) fd.append('empresa', params.empresaId)
        if (params.pessoaId) fd.append('pessoa', params.pessoaId)
        fd.append('competencia', competenciaFinal)
        fd.append('fatura_paga', 'false')
        fd.append(
          'observacoes',
          params.observacoes ||
            `Despesa no cartão ${contaObj.nome} (integrada à fatura de ${competenciaFinal})`,
        )
        fd.append('comprovante', params.comprovanteArquivo)
        lancamento = await pb.collection('lancamentos').create(fd)
      } else {
        lancamento = await pb.collection('lancamentos').create({
          descricao: params.descricao,
          valor: params.valorPago,
          tipo: 'despesa',
          data: `${dataEfetivaPagamentoStr} 12:00:00`,
          status: 'pendente',
          conta: params.contaId,
          categoria: categoriaEfetiva,
          empresa: params.empresaId || null,
          pessoa: params.pessoaId || null,
          competencia: competenciaFinal,
          fatura_paga: false,
          observacoes:
            params.observacoes ||
            `Despesa no cartão ${contaObj.nome} (integrada à fatura de ${competenciaFinal})`,
        })
      }
      lancamentoId = lancamento.id
    } else {
      // 1. Criar lançamento de despesa convencional com saída de caixa
      if (params.comprovanteArquivo) {
        const fd = new FormData()
        fd.append('descricao', params.descricao)
        fd.append('valor', String(params.valorPago))
        fd.append('tipo', 'despesa')
        fd.append('data', `${dataEfetivaPagamentoStr} 12:00:00`)
        fd.append('status', 'pago')
        fd.append('conta', params.contaId)
        fd.append('categoria', categoriaEfetiva)
        if (params.empresaId) fd.append('empresa', params.empresaId)
        if (params.pessoaId) fd.append('pessoa', params.pessoaId)
        fd.append('competencia', competenciaFinal)
        fd.append('observacoes', params.observacoes || 'Baixa automática de despesa recorrente')
        fd.append('comprovante', params.comprovanteArquivo)
        lancamento = await pb.collection('lancamentos').create(fd)
      } else {
        lancamento = await pb.collection('lancamentos').create({
          descricao: params.descricao,
          valor: params.valorPago,
          tipo: 'despesa',
          data: `${dataEfetivaPagamentoStr} 12:00:00`,
          status: 'pago',
          conta: params.contaId,
          categoria: categoriaEfetiva,
          empresa: params.empresaId || null,
          pessoa: params.pessoaId || null,
          competencia: competenciaFinal,
          observacoes: params.observacoes || 'Baixa automática de despesa recorrente',
        })
      }
      lancamentoId = lancamento.id
    }

    // 2. Atualizar ocorrência (permitindo ajustar valor real da ocorrência sem afetar as demais)
    const diferencaValor = params.valorPago !== ocorrAtual.valor_previsto

    let ocorr: DespesaOcorrencia
    if (params.comprovanteArquivo) {
      const fdOcorr = new FormData()
      fdOcorr.append('status', 'paga')
      fdOcorr.append('valor_pago', String(params.valorPago))
      fdOcorr.append('valor_previsto', String(params.valorPago))
      fdOcorr.append('valor_ajustado_manualmente', String(diferencaValor))
      fdOcorr.append('data_pagamento', `${dataEfetivaPagamentoStr} 12:00:00`)
      fdOcorr.append('conta', params.contaId)
      if (deveGravarDatasNaOcorrencia) {
        fdOcorr.append('competencia', competenciaFinal)
        fdOcorr.append('data_vencimento', vencimentoFinalIso)
      }
      if (params.dizimoPercentual !== undefined) {
        fdOcorr.append('dizimo_percentual', String(params.dizimoPercentual))
      }
      if (lancamentoId) fdOcorr.append('lancamento', lancamentoId)
      // REGRA (0.0.291): a baixa de ocorrência de cartão NUNCA sobrescreve competencia nem
      // data_vencimento — o ciclo da fatura é definido pela data da compra, nunca pelo
      // pagamento; só preenche quando a ocorrência não os tem (backfill canônico).
      fdOcorr.append('comprovante_pagamento', params.comprovanteArquivo)

      ocorr = await pb
        .collection<DespesaOcorrencia>('despesas_ocorrencias')
        .update(params.ocorrenciaId, fdOcorr, {
          expand:
            'compromisso,compromisso.tag,compromisso.categoria,compromisso.tipo_despesa,compromisso.metodo_pagamento,conta,tipo_dizimo,lancamento',
        })
    } else {
      const updatesOcorr: Partial<DespesaOcorrencia> = {
        status: 'paga',
        valor_pago: params.valorPago,
        valor_previsto: params.valorPago, // valor real da ocorrência atualizado sem mudar as demais
        valor_ajustado_manualmente: diferencaValor,
        data_pagamento: `${dataEfetivaPagamentoStr} 12:00:00`,
        conta: params.contaId,
        // REGRA (0.0.291): a baixa de ocorrência de CARTÃO NUNCA sobrescreve competencia
        // nem data_vencimento (ciclo definido pela data da compra); só PREENCHE quando a
        // ocorrência não os tem. NÃO-cartão mantém a regra retroativa vigente.
        ...(deveGravarDatasNaOcorrencia
          ? { competencia: competenciaFinal, data_vencimento: vencimentoFinalIso }
          : {}),
        ...(params.dizimoPercentual !== undefined
          ? { dizimo_percentual: params.dizimoPercentual }
          : {}),
        lancamento: lancamentoId,
      }

      ocorr = await pb
        .collection<DespesaOcorrencia>('despesas_ocorrencias')
        .update(params.ocorrenciaId, updatesOcorr, {
          expand:
            'compromisso,compromisso.tag,compromisso.categoria,compromisso.tipo_despesa,compromisso.metodo_pagamento,conta,tipo_dizimo,lancamento',
        })
    }

    return { lancamento, ocorrencia: ocorr }
  },

  /**
   * Registra um pagamento (retroativo ou pontual) para um compromisso (especialmente anual),
   * criando diretamente a ocorrência com status 'paga' e o respectivo lançamento financeiro.
   */
  registrarPagamentoCompromisso: async (params: {
    compromissoId: string
    valorPago: number
    dataPagamento: string // 'YYYY-MM-DD'
    contaId: string
    categoriaId?: string
    empresaId?: string
    pessoaId?: string
    observacoes?: string
    comprovanteArquivo?: File | null
    descricao: string
    secao?: SecaoDespesa
    contextoTipo?: ContextoTipo
    dizimo?: boolean
    tipoDizimoId?: string
    direcionamento?: string
    dizimoPercentual?: number
  }) => {
    let compRecord: DespesaCompromisso | null = null
    try {
      compRecord = await pb
        .collection<DespesaCompromisso>('despesas_compromisso')
        .getOne(params.compromissoId)
    } catch {
      /* ignore */
    }

    let contaObj: Conta | null = null
    try {
      contaObj = await pb.collection<Conta>('contas').getOne(params.contaId)
    } catch {
      /* ignore */
    }

    const rawFechConta = Number((contaObj as any)?.dia_fechamento)
    const temFechamento = !isNaN(rawFechConta) && rawFechConta > 0
    const contaAceitaCred = contaObj ? contaAceitaCredito(contaObj) && temFechamento : false
    const metodoCompId = compRecord?.metodo_pagamento
    // isMetodoCredito precisa do REGISTRO do método: com só o id (ex.
    // 'r9qdfpwfe5143oe') nunca reconhecia crédito, e compra no cartão era
    // lançada como paga em vez de pendente na fatura.
    let metodoCompObj: MetodoPagamento | null = null
    if (metodoCompId) {
      try {
        metodoCompObj = await pb
          .collection<MetodoPagamento>('metodos_pagamento')
          .getOne(metodoCompId)
      } catch {
        /* sem acesso ao método: cai no reconhecimento pelo próprio texto */
      }
    }
    const ehMetodoCredito = metodoCompId ? isMetodoCredito(metodoCompObj || metodoCompId) : true
    const metodoEfetivoEhCredito = Boolean(contaObj) && contaAceitaCred && ehMetodoCredito

    // REGRA (0.0.291): o compromisso é de CARTÃO pelo SEU método e SUA conta (conta_padrao),
    // nunca pela conta escolhida para debitar o pagamento — pagar despesa de cartão em
    // conta bancária é o caso típico e não muda o ciclo da fatura.
    let contaCartaoCompromisso: Conta | null = null
    if (compRecord) {
      try {
        contaCartaoCompromisso = await despesasService.obterContaCartaoCompromisso({
          conta_padrao: compRecord.conta_padrao,
          metodo_pagamento: metodoCompId || undefined,
        })
      } catch {
        /* ignore */
      }
    }
    const compromissoEhCartaoCredito = Boolean(contaCartaoCompromisso)

    const numParcela = compRecord?.parcela_inicial || 1
    const totParcelas = compRecord?.total_parcelas || 1

    // Data da compra base: parcelado e avulso usam a data_inicio (data da compra).
    // CORREÇÃO 16/12/2026 (defeito 1 da revisão): em despesa que se repete (mensal/anual,
    // não parcelada) a data_inicio é o PRIMEIRO mês da série; usá-la jogava o pagamento
    // de hoje para aquele mês. Nesse caso a base é a data real do pagamento.
    const ehSerieNaoParcelada =
      !!compRecord && compRecord.regra_repeticao !== 'avulso' && Number(totParcelas) <= 1
    const dataCompraBase =
      compRecord?.data_inicio && !ehSerieNaoParcelada
        ? compRecord.data_inicio.slice(0, 10)
        : params.dataPagamento

    const resRegraUnica = calcularCompetenciaEVencimento({
      dataCompra: dataCompraBase,
      // Cartão: ciclo da fatura calculado SEMPRE pela conta de cartão do compromisso
      // (a conta pagadora pode ser uma bancária — ela não define o ciclo).
      conta: compromissoEhCartaoCredito ? contaCartaoCompromisso : contaObj,
      metodoEhCredito: compromissoEhCartaoCredito ? true : metodoEfetivoEhCredito,
      diaVencimento: compRecord?.dia_vencimento,
      numeroParcela: numParcela,
      totalParcelas: totParcelas,
    })

    const competenciaEfetiva = resRegraUnica.competencia
    let vencimentoRegistradoIso = resRegraUnica.dataVencimentoIso

    // REGRA (0.0.291): o ajuste de vencimento pela regra não-cartão (dia_vencimento no mês
    // da competência) NUNCA se aplica a compromisso de CARTÃO — o vencimento vem do ciclo
    // da fatura (calculado acima pela conta de cartão do compromisso), mesmo quando o
    // pagamento é debitado em conta bancária.
    if (!metodoEfetivoEhCredito && !compromissoEhCartaoCredito && compRecord) {
      const diaComp = compRecord.dia_vencimento || 10
      const [pAnoStr, pMesStr] = competenciaEfetiva.split('-')
      const pAno = parseInt(pAnoStr, 10)
      const pMesZero = parseInt(pMesStr, 10) - 1
      const dataVenc = despesasService.calcularDataVencimentoNoMes(pAno, pMesZero, diaComp)
      vencimentoRegistradoIso = dataVenc.toISOString()
    }

    // A data efetiva do pagamento é SEMPRE a data REAL digitada pelo usuário
    const dataEfetivaPagamentoStr = params.dataPagamento

    // Resolução robusta da categoria obrigatória do lançamento
    const categoriaEfetiva = await despesasService.resolverCategoriaDespesa(
      params.categoriaId,
      compRecord,
    )

    // 1. Criar lançamento financeiro
    let lancamento: any
    if (metodoEfetivoEhCredito && contaObj) {
      if (params.comprovanteArquivo) {
        const fdLanc = new FormData()
        fdLanc.append('descricao', params.descricao)
        fdLanc.append('valor', String(params.valorPago))
        fdLanc.append('tipo', 'despesa')
        fdLanc.append('data', `${dataEfetivaPagamentoStr} 12:00:00`)
        fdLanc.append('status', 'pendente')
        fdLanc.append('conta', params.contaId)
        fdLanc.append('categoria', categoriaEfetiva)
        if (params.empresaId) fdLanc.append('empresa', params.empresaId)
        if (params.pessoaId) fdLanc.append('pessoa', params.pessoaId)
        fdLanc.append('competencia', competenciaEfetiva)
        fdLanc.append('fatura_paga', 'false')
        fdLanc.append(
          'observacoes',
          params.observacoes ||
            `Despesa no cartão ${contaObj.nome} (integrada à fatura de ${competenciaEfetiva})`,
        )
        fdLanc.append('comprovante', params.comprovanteArquivo)
        lancamento = await pb.collection('lancamentos').create(fdLanc)
      } else {
        lancamento = await pb.collection('lancamentos').create({
          descricao: params.descricao,
          valor: params.valorPago,
          tipo: 'despesa',
          data: `${dataEfetivaPagamentoStr} 12:00:00`,
          status: 'pendente',
          conta: params.contaId,
          categoria: categoriaEfetiva,
          empresa: params.empresaId || null,
          pessoa: params.pessoaId || null,
          competencia: competenciaEfetiva,
          fatura_paga: false,
          observacoes:
            params.observacoes ||
            `Despesa no cartão ${contaObj.nome} (integrada à fatura de ${competenciaEfetiva})`,
        })
      }
    } else {
      if (params.comprovanteArquivo) {
        const fdLanc = new FormData()
        fdLanc.append('descricao', params.descricao)
        fdLanc.append('valor', String(params.valorPago))
        fdLanc.append('tipo', 'despesa')
        fdLanc.append('data', `${dataEfetivaPagamentoStr} 12:00:00`)
        fdLanc.append('status', 'pago')
        fdLanc.append('conta', params.contaId)
        fdLanc.append('categoria', categoriaEfetiva)
        if (params.empresaId) fdLanc.append('empresa', params.empresaId)
        if (params.pessoaId) fdLanc.append('pessoa', params.pessoaId)
        fdLanc.append('competencia', competenciaEfetiva)
        fdLanc.append(
          'observacoes',
          params.observacoes || 'Pagamento registrado diretamente de compromisso',
        )
        fdLanc.append('comprovante', params.comprovanteArquivo)
        lancamento = await pb.collection('lancamentos').create(fdLanc)
      } else {
        lancamento = await pb.collection('lancamentos').create({
          descricao: params.descricao,
          valor: params.valorPago,
          tipo: 'despesa',
          data: `${dataEfetivaPagamentoStr} 12:00:00`,
          status: 'pago',
          conta: params.contaId,
          categoria: categoriaEfetiva,
          empresa: params.empresaId || null,
          pessoa: params.pessoaId || null,
          competencia: competenciaEfetiva,
          observacoes: params.observacoes || 'Pagamento registrado diretamente de compromisso',
        })
      }
    }

    // PREVENÇÃO DE GÊMEAS: Reaproveitar ocorrência prevista já existente do compromisso
    // na mesma competência (e parcela), se houver. Caso contrário, criar nova ocorrência paga.
    let ocorrenciaPrevistaExistente: DespesaOcorrencia | null = null
    try {
      const candidatas = await pb
        .collection<DespesaOcorrencia>('despesas_ocorrencias')
        .getFullList({
          filter: `compromisso = '${params.compromissoId}' && competencia = '${competenciaEfetiva}'`,
          sort: 'created',
        })

      // Procurar primeira candidata em aberto (status 'prevista' e sem lançamento)
      ocorrenciaPrevistaExistente =
        candidatas.find((c) => c.status === 'prevista' && !c.lancamento) || null
    } catch {
      /* ignore */
    }

    const secaoEfetiva =
      params.secao ||
      compRecord?.secao ||
      (metodoEfetivoEhCredito
        ? 'cartoes_credito'
        : compRecord?.regra_repeticao === 'anual'
          ? 'assinaturas_anuais'
          : 'contas_mensais_pix_boleto')

    // REGRA (0.0.291): ao reaproveitar a ocorrência prevista (prevenção de gêmeas) de um
    // compromisso de CARTÃO, NUNCA sobrescrever competencia/data_vencimento já gravados —
    // o ciclo da fatura é da data da compra; quando a ocorrência não os tem, o valor
    // calculado (agora pela conta de cartão do compromisso) é gravado no lugar.
    const preservarDatasOcorrCartao =
      compromissoEhCartaoCredito &&
      !!ocorrenciaPrevistaExistente?.competencia &&
      !!ocorrenciaPrevistaExistente?.data_vencimento

    let ocorrencia: DespesaOcorrencia
    if (ocorrenciaPrevistaExistente) {
      // Reaproveitar ocorrência existente atualizando para 'paga'
      const diferencaValor = params.valorPago !== ocorrenciaPrevistaExistente.valor_previsto

      if (params.comprovanteArquivo) {
        const fdOcorr = new FormData()
        fdOcorr.append('status', 'paga')
        fdOcorr.append('valor_pago', String(params.valorPago))
        fdOcorr.append('valor_previsto', String(params.valorPago))
        fdOcorr.append('valor_ajustado_manualmente', String(diferencaValor))
        fdOcorr.append('data_pagamento', `${dataEfetivaPagamentoStr} 12:00:00`)
        fdOcorr.append('conta', params.contaId)
        fdOcorr.append('secao', secaoEfetiva)
        if (params.contextoTipo) fdOcorr.append('contexto_tipo', params.contextoTipo)
        if (params.empresaId) fdOcorr.append('empresa', params.empresaId)
        if (params.dizimo !== undefined) fdOcorr.append('dizimo', String(params.dizimo))
        if (params.tipoDizimoId) fdOcorr.append('tipo_dizimo', params.tipoDizimoId)
        if (params.dizimoPercentual !== undefined) {
          fdOcorr.append('dizimo_percentual', String(params.dizimoPercentual))
        }
        if (params.direcionamento) fdOcorr.append('direcionamento', params.direcionamento)
        if (params.observacoes) fdOcorr.append('observacoes', params.observacoes)
        fdOcorr.append('lancamento', lancamento.id)
        if (!preservarDatasOcorrCartao) {
          fdOcorr.append('competencia', competenciaEfetiva)
          fdOcorr.append('data_vencimento', vencimentoRegistradoIso)
        }
        fdOcorr.append('comprovante_pagamento', params.comprovanteArquivo)

        ocorrencia = await pb
          .collection<DespesaOcorrencia>('despesas_ocorrencias')
          .update(ocorrenciaPrevistaExistente.id, fdOcorr, {
            expand:
              'compromisso,compromisso.tag,compromisso.categoria,compromisso.tipo_despesa,compromisso.metodo_pagamento,compromisso.titular_pessoa,compromisso.titular_empresa,compromisso.conta_padrao,conta,tipo_dizimo,lancamento',
          })
      } else {
        const updates: Partial<DespesaOcorrencia> = {
          status: 'paga',
          valor_pago: params.valorPago,
          valor_previsto: params.valorPago,
          valor_ajustado_manualmente: diferencaValor,
          data_pagamento: `${dataEfetivaPagamentoStr} 12:00:00`,
          conta: params.contaId,
          secao: secaoEfetiva,
          ...(params.contextoTipo ? { contexto_tipo: params.contextoTipo } : {}),
          ...(params.empresaId ? { empresa: params.empresaId } : {}),
          ...(params.dizimo !== undefined ? { dizimo: params.dizimo } : {}),
          ...(params.tipoDizimoId ? { tipo_dizimo: params.tipoDizimoId } : {}),
          ...(params.dizimoPercentual !== undefined
            ? { dizimo_percentual: params.dizimoPercentual }
            : {}),
          ...(params.direcionamento ? { direcionamento: params.direcionamento } : {}),
          ...(params.observacoes ? { observacoes: params.observacoes } : {}),
          lancamento: lancamento.id,
          // Cartão com datas já gravadas: preserva (nunca sobrescreve o ciclo da fatura)
          ...(preservarDatasOcorrCartao
            ? {}
            : { competencia: competenciaEfetiva, data_vencimento: vencimentoRegistradoIso }),
        }

        ocorrencia = await pb
          .collection<DespesaOcorrencia>('despesas_ocorrencias')
          .update(ocorrenciaPrevistaExistente.id, updates, {
            expand:
              'compromisso,compromisso.tag,compromisso.categoria,compromisso.tipo_despesa,compromisso.metodo_pagamento,compromisso.titular_pessoa,compromisso.titular_empresa,compromisso.conta_padrao,conta,tipo_dizimo,lancamento',
          })
      }
    } else if (params.comprovanteArquivo) {
      const fdOcorr = new FormData()
      fdOcorr.append('compromisso', params.compromissoId)
      fdOcorr.append('contexto_tipo', params.contextoTipo || 'pessoal')
      if (params.empresaId) fdOcorr.append('empresa', params.empresaId)
      fdOcorr.append('secao', secaoEfetiva)
      fdOcorr.append('conta', params.contaId)
      fdOcorr.append('competencia', competenciaEfetiva)
      fdOcorr.append('data_vencimento', vencimentoRegistradoIso)
      fdOcorr.append('data_pagamento', `${dataEfetivaPagamentoStr} 12:00:00`)
      fdOcorr.append('valor_previsto', String(params.valorPago))
      fdOcorr.append('valor_pago', String(params.valorPago))
      fdOcorr.append('valor_estimado_original', String(params.valorPago))
      fdOcorr.append('valor_ajustado_manualmente', 'false')
      fdOcorr.append('status', 'paga')
      fdOcorr.append('lancamento', lancamento.id)
      fdOcorr.append('dizimo', String(params.dizimo || false))
      if (params.tipoDizimoId) fdOcorr.append('tipo_dizimo', params.tipoDizimoId)
      if (params.dizimoPercentual !== undefined) {
        fdOcorr.append('dizimo_percentual', String(params.dizimoPercentual))
      }
      if (params.direcionamento) fdOcorr.append('direcionamento', params.direcionamento)
      if (params.observacoes) fdOcorr.append('observacoes', params.observacoes)
      fdOcorr.append('comprovante_pagamento', params.comprovanteArquivo)

      ocorrencia = await pb.collection<DespesaOcorrencia>('despesas_ocorrencias').create(fdOcorr, {
        expand:
          'compromisso,compromisso.tag,compromisso.categoria,compromisso.tipo_despesa,compromisso.metodo_pagamento,compromisso.titular_pessoa,compromisso.titular_empresa,compromisso.conta_padrao,conta,tipo_dizimo,lancamento',
      })
    } else {
      ocorrencia = await pb.collection<DespesaOcorrencia>('despesas_ocorrencias').create(
        {
          compromisso: params.compromissoId,
          contexto_tipo: params.contextoTipo || 'pessoal',
          empresa: params.empresaId || null,
          secao: secaoEfetiva,
          conta: params.contaId,
          competencia: competenciaEfetiva,
          data_vencimento: vencimentoRegistradoIso,
          data_pagamento: `${dataEfetivaPagamentoStr} 12:00:00`,
          valor_previsto: params.valorPago,
          valor_pago: params.valorPago,
          valor_estimado_original: params.valorPago,
          valor_ajustado_manualmente: false,
          status: 'paga',
          lancamento: lancamento.id,
          dizimo: params.dizimo || false,
          tipo_dizimo: params.tipoDizimoId || null,
          dizimo_percentual:
            params.dizimoPercentual !== undefined
              ? params.dizimoPercentual
              : params.dizimo
                ? 100
                : 0,
          direcionamento: params.direcionamento || null,
          observacoes: params.observacoes || null,
        },
        {
          expand:
            'compromisso,compromisso.tag,compromisso.categoria,compromisso.tipo_despesa,compromisso.metodo_pagamento,compromisso.titular_pessoa,compromisso.titular_empresa,compromisso.conta_padrao,conta,tipo_dizimo,lancamento',
        },
      )
    }

    return { lancamento, ocorrencia }
  },

  /**
   * Cancelar/estornar baixa da ocorrência:
   * 1. Remove lançamento financeiro vinculado (se existir)
   * 2. Volta ocorrência para 'prevista'
   */
  estornarBaixa: async (ocorrencia: DespesaOcorrencia) => {
    if (ocorrencia.lancamento) {
      try {
        await pb.collection('lancamentos').delete(ocorrencia.lancamento)
      } catch (e) {
        console.warn('Lançamento já havia sido removido ou não encontrado:', e)
      }
    }

    return pb.collection<DespesaOcorrencia>('despesas_ocorrencias').update(
      ocorrencia.id,
      {
        status: 'prevista',
        valor_pago: 0,
        data_pagamento: null,
        lancamento: null,
      },
      {
        expand:
          'compromisso,compromisso.tag,compromisso.categoria,compromisso.tipo_despesa,compromisso.metodo_pagamento,conta,tipo_dizimo,lancamento',
      },
    )
  },

  /**
   * Helper para calcular a data de vencimento tratando explicitamente meses mais curtos (dias 29, 30 e 31).
   * Ex: dia 31 em fevereiro cai no último dia de fevereiro (28 ou 29).
   */
  calcularDataVencimentoNoMes: (ano: number, mesZeroIndex: number, diaDesejado: number): Date => {
    // Último dia do mês alvo: new Date(Date.UTC(ano, mesZeroIndex + 1, 0)).getUTCDate()
    const ultimoDiaDoMes = new Date(Date.UTC(ano, mesZeroIndex + 1, 0)).getUTCDate()
    const diaReal = Math.min(diaDesejado, ultimoDiaDoMes)
    return new Date(Date.UTC(ano, mesZeroIndex, diaReal, 12, 0, 0))
  },

  /**
   * Helper para obter a conta do tipo cartão/crédito vinculada a um compromisso,
   * checando primeiro compromisso.conta_padrao e, secundariamente, via compromisso.metodo_pagamento.
   * Considera conta de crédito quando contaAceitaCredito(c) && !!c.dia_fechamento.
   */
  obterContaCartaoCompromisso: async (
    compromisso: Pick<DespesaCompromisso, 'conta_padrao' | 'metodo_pagamento'>,
  ): Promise<Conta | null> => {
    const isContaCredito = (c: Conta | null | undefined): boolean => {
      if (!c) return false
      const rawFech = Number((c as any).dia_fechamento)
      const temFechamento = !isNaN(rawFech) && rawFech > 0
      return temFechamento && (c.tipo === 'cartao' || contaAceitaCredito(c))
    }

    // 1. Busca conta padrão se informada
    let contaPadraoObj: Conta | null = null
    if (compromisso.conta_padrao) {
      try {
        contaPadraoObj = await pb.collection<Conta>('contas').getOne(compromisso.conta_padrao)
      } catch {
        /* ignore */
      }
    }

    // 2. Busca método de pagamento se informado
    let metodoObj: MetodoPagamento | null = null
    if (compromisso.metodo_pagamento) {
      try {
        metodoObj = await pb
          .collection<MetodoPagamento>('metodos_pagamento')
          .getOne(compromisso.metodo_pagamento, { expand: 'conta_padrao' })
      } catch {
        /* ignore */
      }
    }

    // Se houver método de pagamento explícito E ele NÃO for crédito (ex: Pix, Débito, Boleto),
    // a despesa NÃO entra no ciclo da fatura mesmo que a conta seja cartão.
    if (compromisso.metodo_pagamento || metodoObj) {
      const metodoEhCredito = isMetodoCredito(metodoObj || compromisso.metodo_pagamento)
      if (!metodoEhCredito) {
        return null
      }
    }

    // 3. Se a conta padrão é uma conta de cartão com dia_fechamento, retorna-a imediatamente
    if (contaPadraoObj && isContaCredito(contaPadraoObj)) {
      return contaPadraoObj
    }

    // 4. Fallback secundário: conta padrão expandida a partir do método de pagamento
    if (metodoObj) {
      if (metodoObj.expand?.conta_padrao && isContaCredito(metodoObj.expand.conta_padrao)) {
        return metodoObj.expand.conta_padrao
      }
      if (metodoObj.conta_padrao) {
        try {
          const c = await pb.collection<Conta>('contas').getOne(metodoObj.conta_padrao)
          if (isContaCredito(c)) {
            return c
          }
        } catch {
          /* ignore */
        }
      }
    }

    return null
  },

  /**
   * Gerador automático de ocorrências para um compromisso recém-criado ou para uma competência específica
   */
  /**
   * Atualiza as ocorrências pendentes (status 'prevista') de um compromisso quando ele é editado.
   * Regras:
   * 1. Apenas ocorrências com status 'prevista' são atualizadas. Ocorrências já pagas (status 'paga')
   *    não são alteradas retroativamente (histórico preservado).
   * 2. Ocorrências onde o usuário ajustou o valor manualmente (valor_ajustado_manualmente === true)
   *    NÃO são sobrescritas, preservando ajustes pontuais (ex: contas de luz/gás/valor variável).
   * 3. Sincroniza valor_previsto e valor_estimado_original para o novo valor unitário:
   *    - Para parcelados: compromisso.valor_parcela se definido e > 0, senão compromisso.valor_estimado.
   *    - Para não parcelados: compromisso.valor_estimado.
   * 4. Sincroniza metadados gerais em aberto (conta_padrao, secao, empresa, contexto_tipo, dizimo,
   *    tipo_dizimo, link_pagamento) e, se o dia de vencimento mudou, recalcula as datas de vencimento
   *    das ocorrências previstas.
   */
  sincronizarOcorrenciasCompromisso: async (compromisso: DespesaCompromisso) => {
    const isParcelado =
      compromisso.modalidade_parcelamento === 'parcelado' ||
      compromisso.regra_repeticao === 'parcelado'
    const isAvulso = compromisso.regra_repeticao === 'avulso'

    const novoValorUnitario =
      isParcelado && compromisso.valor_parcela && compromisso.valor_parcela > 0
        ? compromisso.valor_parcela
        : compromisso.valor_estimado

    // Busca TODAS as ocorrências deste compromisso (previstas, pagas, etc.)
    // REQUISITO DO USUÁRIO: Ao editar a data de compra de um compromisso, as ocorrências já geradas
    // (e seus lançamentos vinculados) DEVEM ser recalculadas pela função única de competência,
    // preservando status de pagamento (paga/parcial), valor pago e anexos.
    const todasOcorrencias = await listAll<DespesaOcorrencia>('despesas_ocorrencias', {
      filter: `compromisso = '${compromisso.id}'`,
    })

    const diaVencimentoCompromisso = compromisso.dia_vencimento

    // Identifica se há conta de cartão associada (direta ou por método de pagamento)
    const contaCartaoObj = await despesasService.obterContaCartaoCompromisso(compromisso)
    const contaEfetivaId = compromisso.conta_padrao || (contaCartaoObj ? contaCartaoObj.id : null)

    // Se for cartão de crédito e tiver data_inicio, verifica se existe ocorrência (prevista OU paga)
    // para o ciclo inicial da fatura; se faltar, cria-a de forma estritamente idempotente.
    if (contaCartaoObj && compromisso.data_inicio) {
      const currentComp = getLocalDateStr().slice(0, 7)
      const dataInicioStr = compromisso.data_inicio.slice(0, 10)
      const numParcelaCheck = isParcelado ? compromisso.parcela_inicial || 1 : 0

      // Usa a regra única de competência
      const resInicial = calcularCompetenciaEVencimento({
        dataCompra: dataInicioStr,
        conta: contaCartaoObj,
        metodoEhCredito: true,
        diaVencimento: diaVencimentoCompromisso,
        numeroParcela: isParcelado ? numParcelaCheck : 1,
        totalParcelas: isParcelado ? compromisso.total_parcelas || 1 : 1,
      })

      const jaExisteInicial = todasOcorrencias.some(
        (oc) =>
          oc.competencia === resInicial.competencia &&
          (numParcelaCheck === 0 || oc.numero_parcela === numParcelaCheck),
      )

      // Regra de prevenção: nunca recriar ocorrência de competência passada
      if (
        !jaExisteInicial &&
        todasOcorrencias.length === 0 &&
        resInicial.competencia >= currentComp
      ) {
        await pb.collection('despesas_ocorrencias').create({
          compromisso: compromisso.id,
          contexto_tipo: compromisso.contexto_tipo,
          empresa: compromisso.empresa || null,
          secao: compromisso.secao,
          conta: contaEfetivaId,
          competencia: resInicial.competencia,
          data_vencimento: resInicial.dataVencimentoIso,
          valor_previsto: novoValorUnitario,
          valor_estimado_original: novoValorUnitario,
          valor_ajustado_manualmente: false,
          status: 'prevista',
          dizimo: compromisso.dizimo || false,
          tipo_dizimo: compromisso.tipo_dizimo || null,
          dizimo_percentual:
            compromisso.dizimo_percentual !== undefined
              ? compromisso.dizimo_percentual
              : compromisso.dizimo
                ? 100
                : 0,
          direcionamento: compromisso.direcionamento || null,
          link_pagamento: compromisso.link_pagamento || null,
          observacoes: compromisso.observacoes || null,
          numero_parcela: numParcelaCheck,
          total_parcelas: isParcelado ? compromisso.total_parcelas || 1 : 0,
        })
      }
    }

    const dataCompraBase = compromisso.data_inicio
      ? compromisso.data_inicio.slice(0, 10)
      : compromisso.created
        ? compromisso.created.slice(0, 10)
        : new Date().toISOString().slice(0, 10)

    for (const oc of todasOcorrencias) {
      // REGRA DO MARIO (16/12/2026, R25): ocorrência já paga é definitiva — ele confere
      // cada uma antes de pagar. Editar o compromisso NUNCA altera uma paga (nem
      // competência, vencimento, conta, valores, nem o lançamento vinculado).
      if (oc.status !== 'prevista') continue

      const updates: Partial<DespesaOcorrencia> = {}
      const isPrevista = oc.status === 'prevista'

      // Só atualiza o valor previsto se a ocorrência estiver prevista e não tiver sido ajustada manualmente
      if (isPrevista && !oc.valor_ajustado_manualmente) {
        updates.valor_previsto = novoValorUnitario
        updates.valor_estimado_original = novoValorUnitario
      }

      // Sincroniza dados estruturais com o compromisso atualizado
      const contaEfetivaId = compromisso.conta_padrao || (contaCartaoObj ? contaCartaoObj.id : null)
      if (contaEfetivaId && oc.conta !== contaEfetivaId) {
        updates.conta = contaEfetivaId
      }
      if (compromisso.secao && oc.secao !== compromisso.secao) {
        updates.secao = compromisso.secao
      }
      if (oc.contexto_tipo !== compromisso.contexto_tipo) {
        updates.contexto_tipo = compromisso.contexto_tipo
      }
      if (compromisso.empresa && oc.empresa !== compromisso.empresa) {
        updates.empresa = compromisso.empresa
      }
      if (oc.dizimo !== compromisso.dizimo) {
        updates.dizimo = compromisso.dizimo || false
      }
      if (oc.tipo_dizimo !== (compromisso.tipo_dizimo || null)) {
        updates.tipo_dizimo = compromisso.tipo_dizimo || null
      }
      if (
        compromisso.dizimo_percentual !== undefined &&
        oc.dizimo_percentual !== compromisso.dizimo_percentual
      ) {
        updates.dizimo_percentual = compromisso.dizimo_percentual
      }
      if (oc.direcionamento !== (compromisso.direcionamento || null)) {
        updates.direcionamento = compromisso.direcionamento || null
      }
      if (
        compromisso.link_pagamento !== undefined &&
        oc.link_pagamento !== compromisso.link_pagamento
      ) {
        updates.link_pagamento = compromisso.link_pagamento || null
      }

      // Aplica a REGRA ÚNICA para competência e vencimento nas ocorrências previstas
      let novaCompetencia: string | undefined
      let novaDataVencimentoIso: string | undefined

      if (isParcelado) {
        const pNum = oc.numero_parcela && oc.numero_parcela > 0 ? oc.numero_parcela : 1
        const res = calcularCompetenciaEVencimento({
          dataCompra: dataCompraBase,
          conta: contaCartaoObj,
          metodoEhCredito: !!contaCartaoObj,
          diaVencimento: diaVencimentoCompromisso,
          numeroParcela: pNum,
          totalParcelas: compromisso.total_parcelas || 1,
        })
        novaCompetencia = res.competencia
        novaDataVencimentoIso = res.dataVencimentoIso
      } else if (isAvulso) {
        const res = calcularCompetenciaEVencimento({
          dataCompra: dataCompraBase,
          conta: contaCartaoObj,
          metodoEhCredito: !!contaCartaoObj,
          diaVencimento: diaVencimentoCompromisso,
          numeroParcela: 1,
          totalParcelas: 1,
        })
        novaCompetencia = res.competencia
        novaDataVencimentoIso = res.dataVencimentoIso
      } else if (contaCartaoObj) {
        // Recorrente no cartão: a competência da ocorrência deve ter seu vencimento
        // alinhado ao dia_vencimento do ciclo da fatura
        if (oc.competencia && oc.competencia.includes('-')) {
          const expectedVenc = calcularVencimentoFatura(contaCartaoObj, oc.competencia)
          novaDataVencimentoIso = `${expectedVenc}T12:00:00.000Z`
        }
      } else if (diaVencimentoCompromisso && oc.competencia && oc.competencia.includes('-')) {
        // Recorrente não-cartão
        const [yStr, mStr] = oc.competencia.split('-')
        const y = parseInt(yStr, 10)
        const m = parseInt(mStr, 10) - 1
        if (!isNaN(y) && !isNaN(m)) {
          const expectedDate = despesasService.calcularDataVencimentoNoMes(
            y,
            m,
            diaVencimentoCompromisso,
          )
          novaDataVencimentoIso = expectedDate.toISOString()
        }
      }

      if (novaCompetencia && oc.competencia !== novaCompetencia) {
        updates.competencia = novaCompetencia
      }
      if (novaDataVencimentoIso) {
        const currentDueStr = oc.data_vencimento ? oc.data_vencimento.slice(0, 10) : ''
        const newDueStr = novaDataVencimentoIso.slice(0, 10)
        if (currentDueStr !== newDueStr) {
          updates.data_vencimento = novaDataVencimentoIso
        }
      }

      const competenciaEfetiva = novaCompetencia || oc.competencia

      // Se houver atualizações na ocorrência, persiste mantendo status, valor_pago e data_pagamento intactos
      if (Object.keys(updates).length > 0) {
        await pb.collection('despesas_ocorrencias').update(oc.id, updates)
      }

      // RECALCULO DO LANÇAMENTO VINCULADO:
      // Se a ocorrência possuir lançamento vinculado, realinha a competência do lançamento
      // e alinha a data à nova realidade da compra/ciclo, preservando valor, status e comprovantes.
      const lancamentoId =
        typeof oc.lancamento === 'object' && oc.lancamento !== null
          ? (oc.lancamento as any).id
          : oc.lancamento

      if (lancamentoId) {
        try {
          const lancAtual = await pb.collection<Lancamento>('lancamentos').getOne(lancamentoId)
          const updatesLanc: Partial<Lancamento> = {}

          if (competenciaEfetiva && lancAtual.competencia !== competenciaEfetiva) {
            updatesLanc.competencia = competenciaEfetiva
          }

          // Para compras no cartão de crédito, alinha a data do lançamento à data da compra atualizada do compromisso
          if (contaCartaoObj && compromisso.data_inicio) {
            const novaDataStr = `${dataCompraBase} 12:00:00`
            const lancDataCurrentStr = (lancAtual.data || '').slice(0, 10)
            if (lancDataCurrentStr !== dataCompraBase) {
              updatesLanc.data = novaDataStr
            }
          }

          if (Object.keys(updatesLanc).length > 0) {
            await pb.collection('lancamentos').update(lancamentoId, updatesLanc)
          }
        } catch (errLanc) {
          console.warn(
            `[sincronizarOcorrenciasCompromisso] Falha ao sincronizar lançamento vinculado ${lancamentoId}:`,
            errLanc,
          )
        }
      }
    }
  },

  gerarOcorrenciasParaCompromisso: async (
    compromisso: DespesaCompromisso,
    targetCompetencias?: string[],
    cachedOcorrencias?: DespesaOcorrencia[],
    opcoes?: {
      /** Nenhuma ocorrência com competência ANTERIOR a esta é criada ('YYYY-MM'). O lote passa o mês corrente. */
      competenciaMinima?: string
    },
  ) => {
    const competenciaMinima = opcoes?.competenciaMinima
    // O cache do lote traz ocorrências de TODOS os compromissos: a barreira
    // verificarPodeGerarOcorrencia só pode olhar as DESTE compromisso (item 4 do quadro:
    // a ocorrência de outro compromisso no mesmo mês bloqueava a geração deste).
    // Maior entre o piso próprio do ramo (ex.: mês do cadastro) e o piso pedido pelo lote
    const pisoCompetencia = (propria?: string): string | undefined => {
      if (!competenciaMinima) return propria
      if (!propria) return competenciaMinima
      return propria > competenciaMinima ? propria : competenciaMinima
    }
    const cacheDesteCompromisso = () =>
      cachedOcorrencias?.filter((oc) => {
        const compId =
          typeof oc.compromisso === 'object' && oc.compromisso
            ? (oc.compromisso as any).id
            : oc.compromisso
        return compId === compromisso.id
      })
    // Helper para verificar se já existe ocorrência em memória ou via PocketBase.
    // REGRA DE OURO: "Paga vence prevista" — se já existe ocorrência (em especial paga/com lançamento)
    // para o mesmo compromisso e competência (ou número de parcela), NUNCA deve ser gerada ocorrência prevista.
    const hasExistingOcorrencia = async (matcher: {
      competencia?: string
      numero_parcela?: number
      onlyCompromisso?: boolean
    }): Promise<boolean> => {
      if (cachedOcorrencias !== undefined) {
        return cachedOcorrencias.some((oc) => {
          const compId =
            typeof oc.compromisso === 'object' && oc.compromisso
              ? (oc.compromisso as any).id
              : oc.compromisso
          if (compId !== compromisso.id) return false
          if (matcher.onlyCompromisso) return true
          if (matcher.competencia !== undefined && oc.competencia !== matcher.competencia) {
            return false
          }
          if (
            matcher.numero_parcela !== undefined &&
            oc.numero_parcela !== matcher.numero_parcela
          ) {
            return false
          }
          return true
        })
      }

      let filter = `compromisso = '${compromisso.id}'`
      if (matcher.competencia !== undefined) {
        filter += ` && competencia = '${matcher.competencia}'`
      }
      if (matcher.numero_parcela !== undefined) {
        filter += ` && numero_parcela = ${matcher.numero_parcela}`
      }
      try {
        const existing = await pb.collection('despesas_ocorrencias').getList(1, 1, { filter })
        return existing.totalItems > 0
      } catch (err: any) {
        if (err instanceof ClientResponseError && err.status === 429) {
          console.warn(
            `[gerarOcorrenciasParaCompromisso] 429 detectado ao checar ocorrências do compromisso ${compromisso.id}`,
          )
        }
        throw err
      }
    }

    // REGRA DE PREVENÇÃO (1): Se já existe ocorrência paga no mesmo mês/compromisso (ou parcela),
    // nunca criar ocorrência prevista. Paga vence prevista!
    const hasOcorrenciaPagaNoMes = async (
      compStr: string,
      numeroParcela?: number,
    ): Promise<boolean> => {
      if (cachedOcorrencias !== undefined) {
        return cachedOcorrencias.some((oc) => {
          const compId =
            typeof oc.compromisso === 'object' && oc.compromisso
              ? (oc.compromisso as any).id
              : oc.compromisso
          if (compId !== compromisso.id) return false
          if (oc.competencia !== compStr) return false
          if (numeroParcela !== undefined && oc.numero_parcela !== numeroParcela) return false
          const isPaga =
            oc.status === 'paga' ||
            !!oc.data_pagamento ||
            !!oc.lancamento ||
            (oc.valor_pago !== undefined && oc.valor_pago !== null && oc.valor_pago > 0)
          return isPaga
        })
      }

      let filter = `compromisso = '${compromisso.id}' && competencia = '${compStr}' && (status = 'paga' || data_pagamento != '' || lancamento != '' || valor_pago > 0)`
      if (numeroParcela !== undefined) {
        filter += ` && numero_parcela = ${numeroParcela}`
      }
      try {
        const existing = await pb.collection('despesas_ocorrencias').getList(1, 1, { filter })
        return existing.totalItems > 0
      } catch {
        return false
      }
    }
    const isParcelado =
      compromisso.modalidade_parcelamento === 'parcelado' ||
      compromisso.regra_repeticao === 'parcelado'
    const isAvulso = compromisso.regra_repeticao === 'avulso'
    const isAnual = compromisso.regra_repeticao === 'anual'

    const valorUnitario =
      compromisso.valor_parcela && compromisso.valor_parcela > 0
        ? compromisso.valor_parcela
        : compromisso.valor_estimado

    // Verifica se a conta vinculada é cartão de crédito para alinhar ao ciclo da fatura
    // (checando conta_padrao e metodo_pagamento)
    const contaCartaoObj = await despesasService.obterContaCartaoCompromisso(compromisso)
    const contaIdEfetiva = compromisso.conta_padrao || (contaCartaoObj ? contaCartaoObj.id : null)

    // 1. Pagamento Avulso / Pontual (à vista, uma única ocorrência)
    if (isAvulso) {
      const dataCompraStr = compromisso.data_inicio
        ? compromisso.data_inicio.slice(0, 10)
        : compromisso.created
          ? compromisso.created.slice(0, 10)
          : new Date().toISOString().slice(0, 10)

      const res = calcularCompetenciaEVencimento({
        dataCompra: dataCompraStr,
        conta: contaCartaoObj,
        metodoEhCredito: !!contaCartaoObj,
        diaVencimento: compromisso.dia_vencimento,
        numeroParcela: 1,
        totalParcelas: 1,
      })

      let compStr = res.competencia
      let dueDateIso = res.dataVencimentoIso

      // REGRA CANÔNICA DE CARTÃO: competência e vencimento derivam EXCLUSIVAMENTE da data da compra.
      // created nunca ajusta nem desloca a competência de cartão de crédito.
      if (!contaCartaoObj && compromisso.created && compromisso.created.length >= 7) {
        const compCreated = compromisso.created.slice(0, 7)
        if (compStr < compCreated) {
          compStr = compCreated
          const [cYStr, cMStr] = compCreated.split('-')
          const day = compromisso.dia_vencimento || parseInt(dataCompraStr.slice(8, 10), 10) || 10
          dueDateIso = despesasService
            .calcularDataVencimentoNoMes(parseInt(cYStr, 10), parseInt(cMStr, 10) - 1, day)
            .toISOString()
        }
      }

      // Barreira pura de geração: não recria se já paga, se já existe para avulso ou retroativa
      const podeGerarAvulso = verificarPodeGerarOcorrencia({
        competenciaAlvo: compStr,
        isCompromissoAvulso: true,
        hasAnyOcorrencia: await hasExistingOcorrencia({ onlyCompromisso: true }),
        ocorrenciasExistentes: cacheDesteCompromisso(),
        competenciaCorrente: pisoCompetencia(),
      })
      if (!podeGerarAvulso) {
        return
      }

      const jaPago = await hasOcorrenciaPagaNoMes(compStr)
      if (jaPago) {
        return
      }

      const exists = await hasExistingOcorrencia({ onlyCompromisso: true })
      if (!exists) {
        const newRecord = await pb.collection<DespesaOcorrencia>('despesas_ocorrencias').create({
          compromisso: compromisso.id,
          contexto_tipo: compromisso.contexto_tipo,
          empresa: compromisso.empresa || null,
          secao: compromisso.secao,
          conta: contaIdEfetiva,
          competencia: compStr,
          data_vencimento: dueDateIso,
          valor_previsto: compromisso.valor_estimado,
          valor_estimado_original: compromisso.valor_estimado,
          valor_ajustado_manualmente: false,
          status: 'prevista',
          dizimo: compromisso.dizimo || false,
          tipo_dizimo: compromisso.tipo_dizimo || null,
          dizimo_percentual:
            compromisso.dizimo_percentual !== undefined
              ? compromisso.dizimo_percentual
              : compromisso.dizimo
                ? 100
                : 0,
          direcionamento: compromisso.direcionamento || null,
          link_pagamento: compromisso.link_pagamento || null,
          observacoes: compromisso.observacoes || 'Pagamento único / avulso',
        })
        if (cachedOcorrencias) {
          cachedOcorrencias.push(newRecord)
        }
      }
      return
    }

    // 2. Pagamento Parcelado em N vezes (com fim definido)
    if (isParcelado) {
      const total = compromisso.total_parcelas || 1
      const inicial = compromisso.parcela_inicial || 1
      const dataCompraStr = compromisso.data_inicio
        ? compromisso.data_inicio.slice(0, 10)
        : compromisso.created
          ? compromisso.created.slice(0, 10)
          : new Date().toISOString().slice(0, 10)

      for (let p = inicial; p <= total; p++) {
        const res = calcularCompetenciaEVencimento({
          dataCompra: dataCompraStr,
          conta: contaCartaoObj,
          metodoEhCredito: !!contaCartaoObj,
          diaVencimento: compromisso.dia_vencimento,
          numeroParcela: p,
          totalParcelas: total,
        })

        // Barreira pura de geração: verifica se pode gerar parcela
        const podeGerarParcela = verificarPodeGerarOcorrencia({
          competenciaAlvo: res.competencia,
          numeroParcela: p,
          ocorrenciasExistentes: cacheDesteCompromisso(),
          competenciaCorrente: pisoCompetencia(),
        })
        if (!podeGerarParcela) {
          continue
        }

        // Se a competência ou parcela já tiver ocorrência paga, pula
        const jaPago = await hasOcorrenciaPagaNoMes(res.competencia, p)
        if (jaPago) {
          continue
        }

        const exists = await hasExistingOcorrencia({ numero_parcela: p })

        if (!exists) {
          const newRecord = await pb.collection<DespesaOcorrencia>('despesas_ocorrencias').create({
            compromisso: compromisso.id,
            contexto_tipo: compromisso.contexto_tipo,
            empresa: compromisso.empresa || null,
            secao: compromisso.secao,
            conta: contaIdEfetiva,
            competencia: res.competencia,
            numero_parcela: p,
            total_parcelas: total,
            data_vencimento: res.dataVencimentoIso,
            valor_previsto: valorUnitario,
            valor_estimado_original: valorUnitario,
            valor_ajustado_manualmente: false,
            status: 'prevista',
            dizimo: compromisso.dizimo || false,
            tipo_dizimo: compromisso.tipo_dizimo || null,
            dizimo_percentual:
              compromisso.dizimo_percentual !== undefined
                ? compromisso.dizimo_percentual
                : compromisso.dizimo
                  ? 100
                  : 0,
            direcionamento: compromisso.direcionamento || null,
            link_pagamento: compromisso.link_pagamento || null,
            observacoes: `Parcela ${p}/${total}`,
          })
          if (cachedOcorrencias) {
            cachedOcorrencias.push(newRecord)
          }
        }
      }
      return
    }

    // 3. Pagamento Anual
    if (isAnual) {
      const now = new Date()
      const rawStart = new Date(compromisso.data_inicio)
      const mesOriginal = rawStart.getUTCMonth()
      const diaOriginal = rawStart.getUTCDate() || 10

      // Limite inferior estrito: nunca gerar ocorrência com competência < mês de criação do compromisso.
      const compCreatedMonth =
        compromisso.created && compromisso.created.length >= 7
          ? compromisso.created.slice(0, 7)
          : `${now.getUTCFullYear()}-${(now.getUTCMonth() + 1).toString().padStart(2, '0')}`

      let targetYear = rawStart.getUTCFullYear()
      let dataCompraAnual = `${targetYear}-${String(mesOriginal + 1).padStart(2, '0')}-${String(diaOriginal).padStart(2, '0')}`
      let res = calcularCompetenciaEVencimento({
        dataCompra: dataCompraAnual,
        conta: contaCartaoObj,
        metodoEhCredito: !!contaCartaoObj,
        diaVencimento: compromisso.dia_vencimento,
        numeroParcela: 1,
        totalParcelas: 1,
      })

      // Se a data inicial do compromisso anual for anterior ao mês de criação, avança para o próximo ciclo válido
      while (res.competencia < compCreatedMonth) {
        targetYear += 1
        dataCompraAnual = `${targetYear}-${String(mesOriginal + 1).padStart(2, '0')}-${String(diaOriginal).padStart(2, '0')}`
        res = calcularCompetenciaEVencimento({
          dataCompra: dataCompraAnual,
          conta: contaCartaoObj,
          metodoEhCredito: !!contaCartaoObj,
          diaVencimento: compromisso.dia_vencimento,
          numeroParcela: 1,
          totalParcelas: 1,
        })
      }

      // Se targetCompetencias foram passadas explicitamente e houver alguma válida >= compCreatedMonth, respeita
      if (targetCompetencias && targetCompetencias.length > 0) {
        const valids = targetCompetencias.filter((tc) => tc >= compCreatedMonth)
        if (valids.length > 0) {
          const [yStr, mStr] = valids[0].split('-')
          targetYear = parseInt(yStr, 10)
          const targetM = parseInt(mStr, 10)
          dataCompraAnual = `${targetYear}-${String(targetM).padStart(2, '0')}-${String(diaOriginal).padStart(2, '0')}`
          res = calcularCompetenciaEVencimento({
            dataCompra: dataCompraAnual,
            conta: contaCartaoObj,
            metodoEhCredito: !!contaCartaoObj,
            diaVencimento: compromisso.dia_vencimento,
            numeroParcela: 1,
            totalParcelas: 1,
          })
        }
      }

      const compStr = res.competencia
      const podeGerarAnual = verificarPodeGerarOcorrencia({
        competenciaAlvo: compStr,
        competenciaCorrente: pisoCompetencia(compCreatedMonth),
        ocorrenciasExistentes: cacheDesteCompromisso(),
      })
      if (!podeGerarAnual) {
        return
      }

      const jaPago = await hasOcorrenciaPagaNoMes(compStr)
      if (jaPago) {
        return
      }

      const exists = await hasExistingOcorrencia({ competencia: compStr })
      if (!exists) {
        const newRecord = await pb.collection<DespesaOcorrencia>('despesas_ocorrencias').create({
          compromisso: compromisso.id,
          contexto_tipo: compromisso.contexto_tipo,
          empresa: compromisso.empresa || null,
          secao: compromisso.secao,
          conta: contaIdEfetiva,
          competencia: compStr,
          data_vencimento: res.dataVencimentoIso,
          valor_previsto: compromisso.valor_estimado,
          valor_estimado_original: compromisso.valor_estimado,
          valor_ajustado_manualmente: false,
          status: 'prevista',
          dizimo: compromisso.dizimo || false,
          tipo_dizimo: compromisso.tipo_dizimo || null,
          dizimo_percentual:
            compromisso.dizimo_percentual !== undefined
              ? compromisso.dizimo_percentual
              : compromisso.dizimo
                ? 100
                : 0,
          direcionamento: compromisso.direcionamento || null,
          link_pagamento: compromisso.link_pagamento || null,
          observacoes: compromisso.observacoes || 'Assinatura anual',
        })
        if (cachedOcorrencias) {
          cachedOcorrencias.push(newRecord)
        }
      }
      return
    }

    // 4. Regra Mensal Recorrente (contínua até ser encerrada)
    if (contaCartaoObj) {
      // Compromissos recorrentes de cartão de crédito:
      // O ciclo da fatura inicial é calculado a partir de data_inicio usando a regra única canônica.
      // created nunca desloca a competência inicial do cartão.
      const dataInicioStr = compromisso.data_inicio
        ? compromisso.data_inicio.slice(0, 10)
        : compromisso.created
          ? compromisso.created.slice(0, 10)
          : new Date().toISOString().slice(0, 10)

      const resInicial = calcularCompetenciaEVencimento({
        dataCompra: dataInicioStr,
        conta: contaCartaoObj,
        metodoEhCredito: true,
        diaVencimento: compromisso.dia_vencimento,
        numeroParcela: 1,
        totalParcelas: 1,
      })
      let minCompStr = resInicial.competencia

      const startCompStr = minCompStr

      const meses =
        targetCompetencias && targetCompetencias.length > 0
          ? targetCompetencias
          : (() => {
              const now = new Date()
              const endYear = now.getUTCFullYear()
              const endMonth = now.getUTCMonth() + 3 // mês atual + 3
              const targetEnd = new Date(Date.UTC(endYear, endMonth, 1))

              const [sYStr, sMStr] = startCompStr.split('-')
              let currYear = parseInt(sYStr, 10)
              let currMonth = parseInt(sMStr, 10) - 1

              const list: string[] = []
              let cursor = new Date(Date.UTC(currYear, currMonth, 1))
              while (cursor.getTime() <= targetEnd.getTime()) {
                const cY = cursor.getUTCFullYear()
                const cM = cursor.getUTCMonth()
                const compFormatted = `${cY}-${String(cM + 1).padStart(2, '0')}`
                if (!list.includes(compFormatted)) {
                  list.push(compFormatted)
                }
                currMonth += 1
                cursor = new Date(Date.UTC(currYear, currMonth, 1))
              }
              return list
            })()

      for (const compStr of meses) {
        if (compStr < startCompStr) {
          continue
        }

        const podeGerar = verificarPodeGerarOcorrencia({
          competenciaAlvo: compStr,
          competenciaCorrente: pisoCompetencia(startCompStr),
          ocorrenciasExistentes: cacheDesteCompromisso(),
        })
        if (!podeGerar) {
          continue
        }

        // Paga vence prevista: se já existe ocorrência paga no mesmo mês, nunca cria prevista
        const jaPago = await hasOcorrenciaPagaNoMes(compStr)
        if (jaPago) {
          continue
        }

        const exists = await hasExistingOcorrencia({ competencia: compStr })
        if (!exists) {
          // Vencimento da fatura do ciclo no cartão
          const vencimentoFatura = calcularVencimentoFatura(contaCartaoObj, compStr)
          const dueDateIso = `${vencimentoFatura}T12:00:00.000Z`

          const newRecord = await pb.collection<DespesaOcorrencia>('despesas_ocorrencias').create({
            compromisso: compromisso.id,
            contexto_tipo: compromisso.contexto_tipo,
            empresa: compromisso.empresa || null,
            secao: compromisso.secao,
            conta: contaIdEfetiva,
            competencia: compStr,
            data_vencimento: dueDateIso,
            valor_previsto: valorUnitario,
            valor_estimado_original: valorUnitario,
            valor_ajustado_manualmente: false,
            status: 'prevista',
            dizimo: compromisso.dizimo || false,
            tipo_dizimo: compromisso.tipo_dizimo || null,
            dizimo_percentual:
              compromisso.dizimo_percentual !== undefined
                ? compromisso.dizimo_percentual
                : compromisso.dizimo
                  ? 100
                  : 0,
            direcionamento: compromisso.direcionamento || null,
            link_pagamento: compromisso.link_pagamento || null,
            observacoes: compromisso.observacoes || null,
            numero_parcela: 0,
            total_parcelas: 0,
          })
          if (cachedOcorrencias) {
            cachedOcorrencias.push(newRecord)
          }
        }
      }
      return
    }

    // Regra mensal não-cartão
    // REGRA DE OURO (0.0.304): para compromisso mensal não-cartão, o gerador é estritamente
    // sequencial mês a mês a partir da maior competência já registrada (ou da data_inicio se nenhuma existir).
    // O vencimento é SEMPRE no próprio mês da competência (dia_vencimento clamped no último dia).
    // Idempotente: se a competência já existe (seja prevista ou paga), NUNCA cria duplicata.
    const startCompStr = (() => {
      let candidate = ''
      if (compromisso.data_inicio) {
        const str = String(compromisso.data_inicio).trim()
        if (str.length >= 7 && str[4] === '-') {
          candidate = str.slice(0, 7)
        } else {
          const d = new Date(str)
          if (!isNaN(d.getTime())) {
            candidate = `${d.getUTCFullYear()}-${(d.getUTCMonth() + 1).toString().padStart(2, '0')}`
          }
        }
      }
      if (!candidate) {
        const now = new Date()
        candidate = `${now.getUTCFullYear()}-${(now.getUTCMonth() + 1).toString().padStart(2, '0')}`
      }

      if (compromisso.created && compromisso.created.length >= 7) {
        const createdMonth = compromisso.created.slice(0, 7)
        if (candidate < createdMonth) {
          return createdMonth
        }
      }
      return candidate
    })()

    // Identifica todas as competências já existentes para este compromisso (em cache ou banco)
    let competenciasExistentes: string[] = []
    if (cachedOcorrencias !== undefined) {
      competenciasExistentes = cachedOcorrencias
        .filter((oc) => {
          const compId =
            typeof oc.compromisso === 'object' && oc.compromisso
              ? (oc.compromisso as any).id
              : oc.compromisso
          return compId === compromisso.id && oc.competencia
        })
        .map((oc) => oc.competencia!)
    } else {
      try {
        const ocs = await pb.collection<DespesaOcorrencia>('despesas_ocorrencias').getFullList({
          filter: `compromisso = '${compromisso.id}'`,
          fields: 'id,competencia,status,valor_pago,data_pagamento,lancamento',
        })
        competenciasExistentes = ocs.map((o) => o.competencia).filter(Boolean) as string[]
      } catch {
        competenciasExistentes = []
      }
    }

    const meses = (() => {
      // Determina a competência final desejada:
      // Se targetCompetencias foi informada, cobre continuamente até a maior competência pedida.
      // Se não, cobre continuamente até o mês atual + 3.
      const [sYStr, sMStr] = startCompStr.split('-')
      const startYear = parseInt(sYStr, 10)
      const startMonth = parseInt(sMStr, 10) - 1

      let targetEndYear: number
      let targetEndMonth: number

      if (targetCompetencias && targetCompetencias.length > 0) {
        const sortedTargets = [...targetCompetencias].sort()
        const maxTarget = sortedTargets[sortedTargets.length - 1]
        const [maxYStr, maxMStr] = maxTarget.split('-')
        targetEndYear = parseInt(maxYStr, 10)
        targetEndMonth = parseInt(maxMStr, 10) - 1
      } else {
        const now = new Date()
        targetEndYear = now.getUTCFullYear()
        targetEndMonth = now.getUTCMonth() + 3 // mês atual + 3
      }

      const targetEndDate = new Date(Date.UTC(targetEndYear, targetEndMonth, 1))
      const list: string[] = []
      let cursor = new Date(Date.UTC(startYear, startMonth, 1))

      while (cursor.getTime() <= targetEndDate.getTime()) {
        const cY = cursor.getUTCFullYear()
        const cM = cursor.getUTCMonth()
        const compFormatted = `${cY}-${String(cM + 1).padStart(2, '0')}`
        if (!list.includes(compFormatted)) {
          list.push(compFormatted)
        }
        cursor = new Date(Date.UTC(cY, cM + 1, 1))
      }

      if (targetCompetencias && targetCompetencias.length > 0) {
        for (const tComp of targetCompetencias) {
          if (tComp >= startCompStr && !list.includes(tComp)) {
            list.push(tComp)
          }
        }
      }

      list.sort()
      return list
    })()

    const day = compromisso.dia_vencimento || 10

    for (const compStr of meses) {
      // NUNCA gerar ocorrência anterior ao mês/competência de data_inicio do compromisso
      if (compStr < startCompStr) {
        continue
      }

      // Barreira de duplicata em memória: se já existe competência nas existentes, não re-insere
      if (competenciasExistentes.includes(compStr)) {
        continue
      }

      const podeGerar = verificarPodeGerarOcorrencia({
        competenciaAlvo: compStr,
        competenciaCorrente: pisoCompetencia(startCompStr),
        ocorrenciasExistentes: cacheDesteCompromisso(),
      })
      if (!podeGerar) {
        continue
      }

      // Paga vence prevista: se já existe ocorrência paga no mesmo mês, nunca cria prevista
      const jaPago = await hasOcorrenciaPagaNoMes(compStr)
      if (jaPago) {
        continue
      }

      const exists = await hasExistingOcorrencia({ competencia: compStr })
      if (!exists) {
        const [yStr, mStr] = compStr.split('-')
        const y = parseInt(yStr, 10)
        const m = parseInt(mStr, 10) - 1
        const dueDate = despesasService.calcularDataVencimentoNoMes(y, m, day)

        const newRecord = await pb.collection<DespesaOcorrencia>('despesas_ocorrencias').create({
          compromisso: compromisso.id,
          contexto_tipo: compromisso.contexto_tipo,
          empresa: compromisso.empresa || null,
          secao: compromisso.secao,
          conta: compromisso.conta_padrao || null,
          competencia: compStr,
          data_vencimento: dueDate.toISOString(),
          valor_previsto: compromisso.valor_estimado,
          valor_estimado_original: compromisso.valor_estimado,
          valor_ajustado_manualmente: false,
          status: 'prevista',
          dizimo: compromisso.dizimo || false,
          tipo_dizimo: compromisso.tipo_dizimo || null,
          dizimo_percentual:
            compromisso.dizimo_percentual !== undefined
              ? compromisso.dizimo_percentual
              : compromisso.dizimo
                ? 100
                : 0,
          direcionamento: compromisso.direcionamento || null,
          link_pagamento: compromisso.link_pagamento || null,
          observacoes: compromisso.observacoes || null,
          numero_parcela: 0,
          total_parcelas: 0,
        })
        competenciasExistentes.push(compStr)
        if (cachedOcorrencias) {
          cachedOcorrencias.push(newRecord)
        }
      }
    }
  },

  /**
   * Sincroniza em lote os compromissos para uma ou mais competências,
   * eliminando consultas N+1 ao consultar de uma só vez as ocorrências da competência
   * e processando em lotes controlados com pausa para respeitar limites do backend.
   */
  gerarOcorrenciasParaCompromissosLote: async (params: {
    compromissos: DespesaCompromisso[]
    competencias: string[]
    batchSize?: number
    batchDelayMs?: number
    incluirMesesFuturos?: boolean
  }) => {
    const {
      compromissos,
      competencias,
      batchSize = 4,
      batchDelayMs = 150,
      incluirMesesFuturos = true,
    } = params
    const ativos = compromissos.filter((c) => c.ativo !== false)
    if (ativos.length === 0) return

    // Monta a lista completa de competências a verificar/preencher:
    // REGRA DE OURO DO PROJETO: Não recriar competências anteriores ao mês corrente durante sincronização.
    // O gerador/sincronizador de ocorrências é para a competência corrente e futuras;
    // meses passados ficam como estão, históricos.
    const realCurrentComp = getLocalDateStr().slice(0, 7) // 'YYYY-MM' no fuso oficial

    // Se as competências solicitadas forem anteriores ao mês corrente (ex.: usuário navegando em mês passado),
    // a sincronização em lote NÃO deve recriar competências passadas.
    const competenciasFiltradas = competencias.filter((c) => c >= realCurrentComp)
    if (competenciasFiltradas.length === 0 && !incluirMesesFuturos) {
      return
    }

    const todasCompetenciasSet = new Set<string>(competenciasFiltradas)
    if (incluirMesesFuturos) {
      // Começa da maior entre a base e o mês corrente
      const baseCandidate = competencias[0] || realCurrentComp
      const baseComp = baseCandidate < realCurrentComp ? realCurrentComp : baseCandidate
      const [bYStr, bMStr] = baseComp.split('-')
      const bY = parseInt(bYStr, 10)
      const bM = parseInt(bMStr, 10) - 1
      for (let offset = 0; offset <= 3; offset++) {
        const d = new Date(Date.UTC(bY, bM + offset, 1))
        const compFutura = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
        if (compFutura >= realCurrentComp) {
          todasCompetenciasSet.add(compFutura)
        }
      }
    }
    const todasCompetencias = Array.from(todasCompetenciasSet)
      .filter((c) => c >= realCurrentComp)
      .sort()
    if (todasCompetencias.length === 0) return

    // 1. Consulta única em lote (bulk) eliminando a causa raiz N+1 e evitando 429
    // Busca ocorrências dessas competências OU ocorrências de todos os compromissos ativos
    const filterCompetencias =
      todasCompetencias.length === 1
        ? `competencia = '${todasCompetencias[0]}'`
        : `(${todasCompetencias.map((comp) => `competencia = '${comp}'`).join(' || ')})`

    let ocorrenciasExistentes: DespesaOcorrencia[] = []
    try {
      ocorrenciasExistentes = await listAll<DespesaOcorrencia>('despesas_ocorrencias', {
        filter: filterCompetencias,
      })
    } catch (e) {
      console.warn(
        '[gerarOcorrenciasParaCompromissosLote] Falha ao consultar ocorrências em lote, fallback dinâmico ativo:',
        e,
      )
    }

    // 2. Processamento em lotes (throttling) com verificação em memória
    for (let i = 0; i < ativos.length; i += batchSize) {
      const chunk = ativos.slice(i, i + batchSize)
      await Promise.all(
        chunk.map((comp) =>
          despesasService.gerarOcorrenciasParaCompromisso(
            comp,
            todasCompetencias,
            ocorrenciasExistentes,
            // Lote nunca cria competência anterior ao mês corrente (item 4 do quadro)
            { competenciaMinima: realCurrentComp },
          ),
        ),
      )
      if (i + batchSize < ativos.length && batchDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, batchDelayMs))
      }
    }
  },

  /**
   * Obtém os tipos de pagamento ativos de uma conta, aplicando fallbacks se não preenchido
   */
  getTiposPagamentoConta: (conta?: Conta | null): ContaTipoPagamento[] => {
    if (!conta) return ['debito', 'transferencia', 'boletos', 'pix']
    if (conta.tipos_pagamento && conta.tipos_pagamento.length > 0) {
      return conta.tipos_pagamento
    }
    return (
      CONTA_TIPOS_PAGAMENTO_FALLBACK[conta.tipo] || ['debito', 'transferencia', 'boletos', 'pix']
    )
  },

  /**
   * Mapeia o método de pagamento da despesa para uma das chaves de ContaTipoPagamento
   */
  mapearMetodoParaTipoPagamento: (
    metodo: MetodoPagamento | string | null | undefined,
    tiposDisponiveis: ContaTipoPagamento[],
  ): ContaTipoPagamento => {
    let tipoStr = ''
    let nomeStr = ''
    let codigoStr = ''

    if (metodo && typeof metodo === 'object') {
      tipoStr = (metodo.tipo || '').toLowerCase()
      nomeStr = (metodo.nome || '').toLowerCase()
      codigoStr = (metodo.codigo || '').toLowerCase()
    } else if (typeof metodo === 'string') {
      nomeStr = metodo.toLowerCase()
      codigoStr = metodo.toLowerCase()
    }

    const matchCandidate = (cand: ContaTipoPagamento): boolean => {
      return tiposDisponiveis.includes(cand)
    }

    // 1. Detecção de Cartão / Crédito
    if (
      tipoStr === 'cartao' ||
      nomeStr.includes('crédito') ||
      nomeStr.includes('credito') ||
      codigoStr.includes('credito')
    ) {
      if (matchCandidate('credito')) return 'credito'
    }

    // 2. Débito
    if (nomeStr.includes('débito') || nomeStr.includes('debito') || codigoStr.includes('debito')) {
      if (matchCandidate('debito')) return 'debito'
    }

    // 3. Pix
    if (tipoStr === 'pix' || nomeStr.includes('pix') || codigoStr.includes('pix')) {
      if (matchCandidate('pix')) return 'pix'
    }

    // 4. Boleto
    if (tipoStr === 'boleto' || nomeStr.includes('boleto') || codigoStr.includes('boleto')) {
      if (matchCandidate('boletos')) return 'boletos'
    }

    // 5. Transferência
    if (
      tipoStr === 'transferencia' ||
      nomeStr.includes('transferência') ||
      nomeStr.includes('transferencia') ||
      nomeStr.includes('ted') ||
      nomeStr.includes('doc') ||
      codigoStr.includes('transferencia')
    ) {
      if (matchCandidate('transferencia')) return 'transferencia'
    }

    // Fallback: primeiro tipo da conta ou débito
    return tiposDisponiveis[0] || 'debito'
  },

  /**
   * Determina se uma ocorrência é pagamento em dinheiro vivo
   */
  isDespesaDinheiro: (
    oc: DespesaOcorrencia,
    compromisso?: DespesaCompromisso | null,
    metodosPagamentoMap?: Map<string, MetodoPagamento>,
  ): boolean => {
    const comp = compromisso || oc.expand?.compromisso
    const metodoObj =
      comp?.expand?.metodo_pagamento ||
      (comp?.metodo_pagamento && metodosPagamentoMap
        ? metodosPagamentoMap.get(comp.metodo_pagamento)
        : null)

    const metodoTipo = (metodoObj?.tipo || '').toLowerCase()
    const metodoNome = (metodoObj?.nome || '').toLowerCase()

    if (
      metodoTipo === 'dinheiro' ||
      metodoNome.includes('dinheiro') ||
      metodoNome.includes('espécie')
    ) {
      return true
    }

    // Se a conta for tipo 'caixa' e o método for dinheiro ou sem outro método específico de banco
    const conta = oc.expand?.conta || comp?.expand?.conta_padrao
    if (
      conta?.tipo === 'caixa' &&
      (metodoTipo === 'dinheiro' || !metodoObj || metodoTipo === 'outro')
    ) {
      return true
    }

    return false
  },

  /**
   * Agrupa as ocorrências de despesas para exibição em /despesas.
   * Nova arquitetura (lista única de contas):
   * - Elimina a bifurcação cartoes/contasNaoCartao.
   * - Gera lista única `contas` de todas as contas ativas ordenadas por conta.ordem (desempate por nome).
   * - Abas de cada conta = exatamente os itens de tipos_pagamento da conta.
   * - Despesas anuais (seção 'assinaturas_anuais' / regra anual) alocadas dentro do grupo da conta na aba do método.
   * - Mantém apenas os grupos 'dinheiro' e 'semConta'.
   * - Fornece propriedades legadas vazias (cartoes, contasNaoCartao, assinaturas) para compatibilidade retroativa.
   */
  agruparDespesasParaVisualizacao: (params: {
    ocorrencias: DespesaOcorrencia[]
    contas: Conta[]
    compromissos: DespesaCompromisso[]
    metodosPagamento: MetodoPagamento[]
    sortFn?: (list: DespesaOcorrencia[]) => DespesaOcorrencia[]
  }) => {
    const { ocorrencias, contas, compromissos, metodosPagamento, sortFn } = params
    const sorter = sortFn || ((l: DespesaOcorrencia[]) => l)

    const contasMap = new Map<string, Conta>(contas.map((c) => [c.id, c]))
    const compromissosMap = new Map<string, DespesaCompromisso>(compromissos.map((c) => [c.id, c]))
    const metodosMap = new Map<string, MetodoPagamento>(metodosPagamento.map((m) => [m.id, m]))

    // Grupos resultantes
    const ocorrenciasDinheiro: DespesaOcorrencia[] = []
    const ocorrenciasSemConta: DespesaOcorrencia[] = []

    // Agrupamento unificado de Contas: map de contaId -> { conta, ocorrencias, abas: Map<ContaTipoPagamento, DespesaOcorrencia[]> }
    const contasGrupoMap = new Map<
      string,
      {
        conta: Conta
        ocorrencias: DespesaOcorrencia[]
        abas: Map<ContaTipoPagamento, DespesaOcorrencia[]>
      }
    >()

    // Função interna para obter ou criar o grupo de conta
    const getOrCreateContaGrupo = (conta: Conta) => {
      let entry = contasGrupoMap.get(conta.id)
      if (!entry) {
        const tipos = despesasService.getTiposPagamentoConta(conta)
        const abas = new Map<ContaTipoPagamento, DespesaOcorrencia[]>()
        tipos.forEach((t) => abas.set(t, []))
        entry = { conta, ocorrencias: [], abas }
        contasGrupoMap.set(conta.id, entry)
      }
      return entry
    }

    // Inicializa todas as contas ativas conhecidas para sempre terem sua posição na lista única
    contas
      .filter((c) => c.ativa)
      .forEach((c) => {
        getOrCreateContaGrupo(c)
      })

    // Processamento de cada ocorrência
    for (const oc of ocorrencias) {
      const comp =
        oc.expand?.compromisso || (oc.compromisso ? compromissosMap.get(oc.compromisso) : undefined)

      // Regra 1: Pagamentos em dinheiro (espécie)
      if (despesasService.isDespesaDinheiro(oc, comp, metodosMap)) {
        ocorrenciasDinheiro.push(oc)
        continue
      }

      // Identificar a conta da ocorrência
      const contaId = oc.conta || comp?.conta_padrao
      let contaObj = contaId ? contasMap.get(contaId) : undefined
      if (!contaObj && oc.expand?.conta) {
        contaObj = oc.expand.conta
      } else if (!contaObj && comp?.expand?.conta_padrao) {
        contaObj = comp.expand.conta_padrao
      }

      // Regra 2: Conta identificada
      if (contaObj) {
        // Se a conta for inativa (arquivada), as ocorrências vão para semConta
        if (contaObj.ativa === false) {
          ocorrenciasSemConta.push(oc)
          continue
        }

        const grupo = getOrCreateContaGrupo(contaObj)
        grupo.ocorrencias.push(oc)

        const tipos = despesasService.getTiposPagamentoConta(contaObj)
        const metodoObj =
          comp?.expand?.metodo_pagamento ||
          (comp?.metodo_pagamento ? metodosMap.get(comp.metodo_pagamento) : null)

        const tipoAlocado = despesasService.mapearMetodoParaTipoPagamento(metodoObj, tipos)
        if (!grupo.abas.has(tipoAlocado)) {
          grupo.abas.set(tipoAlocado, [])
        }
        grupo.abas.get(tipoAlocado)!.push(oc)
        continue
      }

      // Regra 3: Sem conta definida (órfã / sem conta vinculada)
      ocorrenciasSemConta.push(oc)
    }

    // Formatar a lista única de contas
    const contasList = Array.from(contasGrupoMap.values())
      .map((entry) => {
        let totalOcorrencias = 0
        const abasObj: { tipo: ContaTipoPagamento; ocorrencias: DespesaOcorrencia[] }[] = []

        // Abas seguem estritamente os tipos de pagamento configurados na conta
        const tipos = despesasService.getTiposPagamentoConta(entry.conta)
        tipos.forEach((t) => {
          const ocs = entry.abas.get(t) || []
          totalOcorrencias += ocs.length
          abasObj.push({
            tipo: t,
            ocorrencias: sorter(ocs),
          })
        })

        // Se houver algum tipo no map que não constava na lista de tipos (caso dinâmico), inclui também
        entry.abas.forEach((ocs, t) => {
          if (!tipos.includes(t)) {
            totalOcorrencias += ocs.length
            abasObj.push({
              tipo: t,
              ocorrencias: sorter(ocs),
            })
          }
        })

        return {
          conta: entry.conta,
          totalOcorrencias,
          ocorrencias: sorter(entry.ocorrencias),
          abas: abasObj,
        }
      })
      .filter((g) => g.conta.ativa || g.totalOcorrencias > 0)
      .sort((a, b) => {
        const ordemA = a.conta.ordem ?? 999999
        const ordemB = b.conta.ordem ?? 999999
        if (ordemA !== ordemB) return ordemA - ordemB
        return a.conta.nome.localeCompare(b.conta.nome, 'pt-BR', { sensitivity: 'base' })
      })

    return {
      contas: contasList,
      // Retrocompatibilidade temporária com tipagens legadas
      cartoes: [] as any[],
      contasNaoCartao: contasList,
      assinaturas: [] as DespesaOcorrencia[],
      dinheiro: sorter(ocorrenciasDinheiro),
      semConta: sorter(ocorrenciasSemConta),
    }
  },

  /**
   * Registra pagamento único ministerial referente a um tipo e mês:
   * Cria um lançamento de despesa em `lancamentos` (status: 'pago') com saída da conta selecionada.
   * Se houver categoria ministerial informada ou cadastrada, vincula-a.
   */
  registrarPagamentoMinisterialMes: async (params: {
    tipo: 'dizimo' | 'oferta' | 'primicias'
    competencia: string // 'YYYY-MM'
    monthLabel: string
    valor: number
    dataPagamento: string // 'YYYY-MM-DD'
    contaId: string
    categoriaId?: string
    observacoes?: string
    empresaId?: string
    pessoaId?: string
  }) => {
    // 1. Resolve ou busca a categoria ministerial adequada
    let categoriaId = params.categoriaId
    if (!categoriaId) {
      try {
        const cats = await pb.collection<Categoria>('categorias').getFullList({
          filter: `tipo = 'despesa' && (nome ~ 'Dízimo' || nome ~ 'Dizimo' || nome ~ 'Oferta' || nome ~ 'Ministerial')`,
          sort: 'nome',
        })
        if (cats.length > 0) {
          categoriaId = cats[0].id
        }
      } catch {
        /* fallback */
      }
    }

    if (!categoriaId) {
      // Fallback para qualquer categoria de despesa existente
      try {
        const anyCat = await pb
          .collection<Categoria>('categorias')
          .getFirstListItem(`tipo = 'despesa'`, {
            sort: 'nome',
          })
        categoriaId = anyCat.id
      } catch {
        /* sem categoria */
      }
    }

    const rotuloTipo =
      params.tipo === 'dizimo' ? 'Dízimo' : params.tipo === 'oferta' ? 'Oferta' : 'Primícias'
    const descricao = `${rotuloTipo} — ${params.monthLabel}`

    const obsTexto =
      params.observacoes?.trim() ||
      `Pagamento ministerial de ${rotuloTipo.toLowerCase()} referente à competência ${params.competencia}`

    // 2. Cria o lançamento financeiro único
    const lancamento = await pb.collection<Lancamento>('lancamentos').create({
      descricao,
      valor: params.valor,
      tipo: 'despesa',
      data: `${params.dataPagamento} 12:00:00`,
      status: 'pago',
      conta: params.contaId,
      categoria: categoriaId || null,
      competencia: params.competencia,
      observacoes: obsTexto,
      ...(params.empresaId ? { empresa: params.empresaId } : {}),
      ...(params.pessoaId ? { pessoa: params.pessoaId } : {}),
    })

    return lancamento
  },

  /**
   * Atualiza o valor ou dados do pagamento ministerial de um determinado mês:
   */
  ajustarPagamentoMinisterial: async (
    lancamentoId: string,
    params: {
      valor?: number
      contaId?: string
      dataPagamento?: string
      observacoes?: string
    },
  ) => {
    const updates: Record<string, any> = {}
    if (params.valor !== undefined) updates.valor = params.valor
    if (params.contaId) updates.conta = params.contaId
    if (params.dataPagamento) updates.data = `${params.dataPagamento} 12:00:00`
    if (params.observacoes !== undefined) updates.observacoes = params.observacoes

    return pb.collection<Lancamento>('lancamentos').update(lancamentoId, updates)
  },

  /**
   * Estorna o pagamento ministerial removendo o lançamento de despesa.
   */
  estornarPagamentoMinisterial: async (lancamentoId: string) => {
    return pb.collection('lancamentos').delete(lancamentoId)
  },
}
