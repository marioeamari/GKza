import type { RecordListOptions } from 'pocketbase'
import pb from '@/lib/pocketbase/client'
import { buildDespesaAvulsaCanonica } from '@/lib/despesas-pipeline'
import { despesasService } from '@/services/despesas'
import type {
  Conta,
  DespesaCompromisso,
  DespesaOcorrencia,
  Lancamento,
  ModalidadeParcelamento,
  RegraRepeticao,
  SecaoDespesa,
  TelegramRegistroPendente,
  TipoValorDespesa,
  TitularTipo,
} from '@/types/domain'

export interface TriagemDespesaInput {
  descricao: string
  fornecedor?: string
  secao: SecaoDespesa
  regra_repeticao: RegraRepeticao
  categoria?: string
  tag?: string // Destino da despesa / Centro de custo
  tipo_despesa?: string
  metodo_pagamento?: string
  conta_padrao?: string
  pessoa?: string
  empresa?: string
  contexto_tipo?: 'pessoal' | 'empresa'
  titular_tipo?: TitularTipo
  titular_pessoa?: string
  titular_empresa?: string
  tipo_valor?: TipoValorDespesa
  modalidade_parcelamento?: ModalidadeParcelamento
  total_parcelas?: number
  parcela_inicial?: number
  valor_parcela?: number
  dia_vencimento?: number
  regra_vencimento_texto?: string
  data_inicio: string
  data_fim_calculada?: string
  valor_estimado: number
  link_pagamento?: string
  dizimo?: boolean
  tipo_dizimo?: string
  dizimo_percentual?: number
  direcionamento?: string
  ativo?: boolean
  observacoes?: string
}

export const telegramPendentesService = {
  listPendentes: (options?: RecordListOptions) =>
    pb.collection<TelegramRegistroPendente>('telegram_registros_pendentes').getFullList({
      sort: '-created',
      // Receitas têm conferência própria, na página Receitas
      filter: "status = 'pendente' && tipo = 'despesa'",
      expand:
        'conta,categoria,empresa,pessoa,fornecedor,metodo_pagamento,lancamento_gerado,compromisso_gerado',
      ...options,
    }),

  pagePendentes: (page = 1, perPage = 20, options?: RecordListOptions) =>
    pb.collection<TelegramRegistroPendente>('telegram_registros_pendentes').getList(page, perPage, {
      sort: '-created',
      expand:
        'conta,categoria,empresa,pessoa,fornecedor,metodo_pagamento,lancamento_gerado,compromisso_gerado',
      ...options,
    }),

  // Contagem leve: getList(1,1) com fields mínimos — só o totalItems importa
  countPendentes: async () => {
    try {
      const res = await pb.collection('telegram_registros_pendentes').getList(1, 1, {
        filter: "status = 'pendente' && tipo = 'despesa'",
        fields: 'id',
      })
      return res.totalItems
    } catch {
      return 0
    }
  },

  updatePendente: (id: string, data: Partial<TelegramRegistroPendente>) =>
    pb.collection<TelegramRegistroPendente>('telegram_registros_pendentes').update(id, data),

  descartarPendente: (id: string) =>
    pb.collection<TelegramRegistroPendente>('telegram_registros_pendentes').update(id, {
      status: 'descartado',
    }),

  deletePendente: (id: string) => pb.collection('telegram_registros_pendentes').delete(id),

  // Helper interno para verificar se é compra avulsa em conta tipo cartão (mantido para compatibilidade)
  isCompraAvulsaCartao: async (
    contaId?: string,
    regraRepeticao?: string,
    modalidadeParcelamento?: string,
  ): Promise<{ ehCartao: boolean; conta?: Conta }> => {
    const isAvulso =
      (regraRepeticao === 'avulso' || !regraRepeticao) && modalidadeParcelamento !== 'parcelado'
    if (!isAvulso || !contaId) return { ehCartao: false }

    try {
      const conta = await pb.collection<Conta>('contas').getOne(contaId)
      const rawFech = Number((conta as any)?.dia_fechamento)
      const diaFechamentoNum = !isNaN(rawFech) && rawFech > 0 ? rawFech : 0
      const isTipoCartao = conta.tipo === 'cartao'
      const aceitaCredito = Boolean(
        isTipoCartao ||
        (Array.isArray(conta.tipos_pagamento) && conta.tipos_pagamento.includes('credito')) ||
        (typeof (conta as any).tipos_pagamento === 'string' &&
          (conta as any).tipos_pagamento.includes('credito')),
      )
      const ehCartao = Boolean((isTipoCartao || aceitaCredito) && diaFechamentoNum > 0)
      return { ehCartao, conta }
    } catch {
      return { ehCartao: false }
    }
  },

  // Destino único da Triagem: Despesa (Compromisso em /despesas com ocorrência(s))
  // REGRA CANÔNICA PERMANENTE: Toda despesa (avulsa, mensal, parcelada ou anual)
  // salva compromisso em despesas_compromisso e gera suas ocorrências em despesas_ocorrencias.
  // Quando for compra avulsa (paga), gera também o lançamento financeiro vinculado à ocorrência.
  triarComoDespesa: async (pendenteId: string, input: TriagemDespesaInput) => {
    const isParcelado =
      input.modalidade_parcelamento === 'parcelado' || input.regra_repeticao === 'parcelado'
    const totalParcelasNum = isParcelado ? Math.max(1, Number(input.total_parcelas) || 1) : 1
    const parcelaInicialNum = isParcelado ? Math.max(1, Number(input.parcela_inicial) || 1) : 1
    const titularTipo = input.titular_tipo || (input.empresa ? 'cnpj' : 'cpf')
    const isAvulso = (input.regra_repeticao === 'avulso' || !input.regra_repeticao) && !isParcelado

    let contaObj: Conta | undefined
    if (input.conta_padrao) {
      try {
        contaObj = await pb.collection<Conta>('contas').getOne(input.conta_padrao)
      } catch {
        /* ignore */
      }
    }

    if (isAvulso) {
      const canonica = buildDespesaAvulsaCanonica({
        descricao: input.descricao,
        valor: Number(input.valor_estimado),
        dataCompra: input.data_inicio,
        contaId: input.conta_padrao || '',
        conta: contaObj,
        // A tela já decidiu (método + conta) se é compra no cartão: a seção diz.
        // Sem isso, Pix numa conta que também é cartão (ex.: Sicred) ia para a fatura.
        metodoEhCredito: input.secao === 'cartoes_credito',
        metodo_pagamento: input.metodo_pagamento,
        categoriaId: input.categoria || '',
        tag: input.tag,
        fornecedor: input.fornecedor,
        titularTipo,
        titularEmpresaId: input.titular_empresa || input.empresa,
        titularPessoaId: input.titular_pessoa || input.pessoa,
        observacoes: input.observacoes,
        origemTexto: 'Triagem de despesa',
        dizimo: input.dizimo,
        tipo_dizimo: input.tipo_dizimo,
        dizimo_percentual: input.dizimo_percentual,
        direcionamento: input.direcionamento,
      })

      // 1 a 3: compromisso, lançamento e ocorrência. Se o servidor recusar algum passo,
      // desfaz o que já foi criado (antes ficava uma despesa sem ocorrência e, a cada nova
      // tentativa, mais uma).
      const criados: { colecao: string; id: string }[] = []
      let compromisso: DespesaCompromisso
      let lancamento: Lancamento
      let ocorrencia: DespesaOcorrencia
      try {
        compromisso = await despesasService.saveCompromisso(canonica.compromisso)
        criados.push({ colecao: 'despesas_compromisso', id: compromisso.id })

        lancamento = await pb.collection<Lancamento>('lancamentos').create(canonica.lancamento)
        criados.push({ colecao: 'lancamentos', id: lancamento.id })

        ocorrencia = await pb.collection<DespesaOcorrencia>('despesas_ocorrencias').create({
          ...canonica.ocorrencia,
          compromisso: compromisso.id,
          lancamento: lancamento.id,
        })
      } catch (err) {
        for (const c of criados.reverse()) {
          await pb
            .collection(c.colecao)
            .delete(c.id)
            .catch(() => undefined)
        }
        throw err
      }

      // 4. Atualiza registro pendente com ambos os IDs gerados
      await pb.collection('telegram_registros_pendentes').update(pendenteId, {
        status: 'aprovado',
        compromisso_gerado: compromisso.id,
        lancamento_gerado: lancamento.id,
        conta: input.conta_padrao || '',
        categoria: input.categoria || '',
        descricao: input.descricao,
        valor: Number(input.valor_estimado),
        data: canonica.lancamento.data,
        empresa: input.empresa || input.titular_empresa || '',
        pessoa: input.pessoa || input.titular_pessoa || '',
      })

      return { compromisso, ocorrencia, lancamento }
    }

    // Fluxo para despesas recorrentes (mensal, anual) ou parceladas
    const payload: Partial<DespesaCompromisso> = {
      descricao: input.descricao.trim(),
      fornecedor: input.fornecedor?.trim() || (null as unknown as string),
      categoria: input.categoria || (null as unknown as string),
      tag: input.tag || (null as unknown as string),
      secao: input.secao,

      titular_tipo: titularTipo,
      titular_pessoa:
        titularTipo === 'cpf' && (input.titular_pessoa || input.pessoa)
          ? input.titular_pessoa || input.pessoa
          : (null as unknown as string),
      titular_empresa:
        titularTipo === 'cnpj' && (input.titular_empresa || input.empresa)
          ? input.titular_empresa || input.empresa
          : (null as unknown as string),

      contexto_tipo: titularTipo === 'cnpj' ? 'empresa' : 'pessoal',
      empresa:
        titularTipo === 'cnpj' && (input.titular_empresa || input.empresa)
          ? input.titular_empresa || input.empresa
          : (null as unknown as string),
      pessoa:
        input.pessoa ||
        (titularTipo === 'cpf' ? input.titular_pessoa : null) ||
        (null as unknown as string),

      // Se parcelado, regra_repeticao no PB é 'mensal'
      regra_repeticao: isParcelado ? 'mensal' : input.regra_repeticao,
      tipo_valor: input.tipo_valor || 'fixo',
      modalidade_parcelamento:
        input.modalidade_parcelamento || (isParcelado ? 'parcelado' : 'a_vista'),
      total_parcelas: totalParcelasNum,
      parcela_inicial: parcelaInicialNum,
      valor_parcela: isParcelado ? Number(input.valor_estimado) : (null as unknown as number),
      dia_vencimento: Number(input.dia_vencimento) || 10,
      regra_vencimento_texto:
        input.regra_vencimento_texto ||
        (isParcelado
          ? `${input.dia_vencimento || 10}/m (${totalParcelasNum}x)`
          : `${input.dia_vencimento || 10}/m`),
      data_inicio: `${input.data_inicio} 00:00:00.000Z`,
      data_fim_calculada: input.data_fim_calculada || (null as unknown as string),
      valor_estimado: Number(input.valor_estimado),

      conta_padrao: input.conta_padrao || (null as unknown as string),
      metodo_pagamento: input.metodo_pagamento || (null as unknown as string),
      link_pagamento: input.link_pagamento || (null as unknown as string),
      dizimo: input.dizimo || false,
      tipo_dizimo:
        input.dizimo && input.tipo_dizimo ? input.tipo_dizimo : (null as unknown as string),
      dizimo_percentual:
        input.dizimo_percentual !== undefined ? input.dizimo_percentual : input.dizimo ? 100 : 0,
      direcionamento: input.direcionamento?.trim() || (null as unknown as string),
      ativo: input.ativo !== false,
      observacoes: input.observacoes || (null as unknown as string),
    }

    const compromisso = await despesasService.saveCompromisso(payload)
    await despesasService.gerarOcorrenciasParaCompromisso(compromisso)

    // Atualiza o registro pendente
    await pb.collection('telegram_registros_pendentes').update(pendenteId, {
      status: 'aprovado',
      compromisso_gerado: compromisso.id,
      conta: input.conta_padrao || '',
      categoria: input.categoria || '',
      descricao: input.descricao,
      valor: input.valor_estimado,
      empresa: input.empresa || input.titular_empresa || '',
      pessoa: input.pessoa || input.titular_pessoa || '',
    })

    return compromisso
  },
}
