import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import pb from '@/lib/pocketbase/client'
import { financeService } from '@/services/finance'
import { marketplacesService } from '@/services/marketplaces'
import { despesasService } from '@/services/despesas'
import { cadastrosService } from '@/services/cadastros'
import { precificacaoService } from '@/services/precificacao'
import { projetosTarefasService } from '@/services/projetosTarefas'
import type {
  Categoria,
  Conta,
  DespesaCompromisso,
  DespesaOcorrencia,
  Empresa,
  Lancamento,
  Marketplace,
  MarketplaceConta,
  MetaMeta,
  Pessoa,
  Repasse,
  TagItem,
  TelegramRegistroPendente,
  Venda,
} from '@/types/domain'
import type { PrecPrecificacaoRecord, PrecProdutoRecord } from '@/types/precificacao'

import { lembretesService } from '@/services/lembretes'
import type { LembreteRapido } from '@/types/domain'

type Estado = {
  contas: Conta[]
  categorias: Categoria[]
  lancamentos: Lancamento[]
  compromissos: DespesaCompromisso[]
  ocorrencias: DespesaOcorrencia[]
  marketplaces: Marketplace[]
  marketplaceContas: MarketplaceConta[]
  vendas: Venda[]
  repasses: Repasse[]
  empresas: Empresa[]
  pessoas: Pessoa[]
  tags: TagItem[]
  produtos: PrecProdutoRecord[]
  precificacoes: PrecPrecificacaoRecord[]
  metas: MetaMeta[]
  pendentes: TelegramRegistroPendente[]
  lembretes: LembreteRapido[]
}

const VAZIO: Estado = {
  contas: [],
  categorias: [],
  lancamentos: [],
  compromissos: [],
  ocorrencias: [],
  marketplaces: [],
  marketplaceContas: [],
  vendas: [],
  repasses: [],
  empresas: [],
  pessoas: [],
  tags: [],
  produtos: [],
  precificacoes: [],
  metas: [],
  pendentes: [],
  lembretes: [],
}

/**
 * Chaves de dados do dashboard. A página declara, por aba, quais chaves a aba
 * usa (MAPA_ABA_CHAVES em Dashboard.tsx); cada chave é buscada 1x, na primeira
 * aba aberta que a pedir — nada é buscado só por causa do carregamento da página.
 */
export type ChaveDado =
  | 'contas'
  | 'categorias'
  | 'lancamentos'
  | 'compromissos'
  | 'ocorrencias'
  | 'marketplaces'
  | 'marketplaceContas'
  | 'vendas'
  | 'repasses'
  | 'empresas'
  | 'pessoas'
  | 'tags'
  | 'produtos'
  | 'precificacoes'
  | 'metas'
  | 'pendentes'
  | 'lembretes'

const CARREGADORES: Record<ChaveDado, (aplicar: (e: Partial<Estado>) => void) => Promise<void>> = {
  contas: async (aplicar) => aplicar({ contas: await financeService.listContas() }),
  categorias: async (aplicar) => aplicar({ categorias: await financeService.listCategorias() }),
  lancamentos: async (aplicar) => aplicar({ lancamentos: await financeService.listLancamentos() }),
  compromissos: async (aplicar) =>
    aplicar({ compromissos: await despesasService.listCompromissos() }),
  ocorrencias: async (aplicar) => aplicar({ ocorrencias: await despesasService.listOcorrencias() }),
  marketplaces: async (aplicar) =>
    aplicar({ marketplaces: await marketplacesService.listMarketplaces() }),
  marketplaceContas: async (aplicar) =>
    aplicar({ marketplaceContas: await marketplacesService.listContas() }),
  vendas: async (aplicar) => aplicar({ vendas: await marketplacesService.listVendas() }),
  repasses: async (aplicar) => aplicar({ repasses: await marketplacesService.listRepasses() }),
  empresas: async (aplicar) => aplicar({ empresas: await cadastrosService.listEmpresas() }),
  pessoas: async (aplicar) => aplicar({ pessoas: await cadastrosService.listPessoas() }),
  tags: async (aplicar) => aplicar({ tags: await despesasService.listTags() }),
  produtos: async (aplicar) => aplicar({ produtos: await precificacaoService.listProdutos() }),
  precificacoes: async (aplicar) => {
    const recs = await pb.collection('prec_precificacoes').getFullList<PrecPrecificacaoRecord>({
      sort: '-created',
      expand: 'produto,canal,empresa,modalidade',
    })
    aplicar({ precificacoes: recs })
  },
  metas: async (aplicar) => aplicar({ metas: await projetosTarefasService.listMetas() }),
  pendentes: async (aplicar) => {
    const recs = await pb
      .collection('telegram_registros_pendentes')
      .getFullList<TelegramRegistroPendente>({
        filter: "status = 'pendente' && tipo = 'despesa'",
        sort: '-data',
      })
    aplicar({ pendentes: recs })
  },
  lembretes: async (aplicar) => aplicar({ lembretes: await lembretesService.listPendentes() }),
}

const CARREGADORES_POR_COLECAO: Record<string, ChaveDado[]> = {
  lancamentos: ['lancamentos', 'contas'],
  vendas: ['vendas', 'marketplaces', 'marketplaceContas', 'repasses'],
  repasses: ['repasses', 'marketplaces', 'marketplaceContas', 'vendas'],
  despesas_ocorrencias: ['ocorrencias', 'compromissos'],
  lembretes_rapidos: ['lembretes'],
}

export function useModernDashboardData(chavesNecessarias: ChaveDado[]): Estado & {
  loading: boolean
  error: unknown
  refresh: () => Promise<void>
  refreshPorColecao: (colecao: string) => Promise<void>
} {
  const [estado, setEstado] = useState<Estado>(VAZIO)
  const [carregadas, setCarregadas] = useState<Set<ChaveDado>>(new Set())
  const emAndamento = useRef(new Set<ChaveDado>())
  const [error, setError] = useState<unknown>()

  const aplicar = useCallback((parcela: Partial<Estado>) => {
    setEstado((prev) => ({ ...prev, ...parcela }))
  }, [])

  const concluir = useCallback((chave: ChaveDado) => {
    emAndamento.current.delete(chave)
    setCarregadas((prev) => (prev.has(chave) ? prev : new Set(prev).add(chave)))
  }, [])

  const carregarUma = useCallback(
    async (chave: ChaveDado) => {
      try {
        await CARREGADORES[chave](aplicar)
      } catch (err) {
        setError(err)
      } finally {
        concluir(chave)
      }
    },
    [aplicar, concluir],
  )

  useEffect(() => {
    const desejadas = chavesNecessarias.filter(
      (c) => !carregadas.has(c) && !emAndamento.current.has(c),
    )
    if (desejadas.length === 0) return
    for (const chave of desejadas) emAndamento.current.add(chave)
    void Promise.allSettled(desejadas.map((chave) => carregarUma(chave)))
  }, [chavesNecessarias, carregadas, carregarUma])

  // Loading = ainda existe chave pedida por uma aba aberta que não chegou.
  const loading = useMemo(
    () => chavesNecessarias.some((c) => !carregadas.has(c)),
    [chavesNecessarias, carregadas],
  )

  const refresh = useCallback(async () => {
    setError(undefined)
    const alvo = (Object.keys(CARREGADORES) as ChaveDado[]).filter((c) => carregadas.has(c))
    await Promise.allSettled(alvo.map(async (chave) => CARREGADORES[chave](aplicar)))
  }, [aplicar, carregadas])

  // Realtime: refresca as chaves ligadas à coleção que mudou, só as já carregadas
  const refreshPorColecao = useCallback(
    async (colecao: string) => {
      const chaves = (CARREGADORES_POR_COLECAO[colecao] || []).filter((c) => carregadas.has(c))
      if (chaves.length === 0) return
      await Promise.allSettled(chaves.map(async (k) => CARREGADORES[k](aplicar)))
    },
    [aplicar, carregadas],
  )

  return {
    ...estado,
    loading,
    error,
    refresh,
    refreshPorColecao,
  }
}
