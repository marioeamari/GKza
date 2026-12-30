import { useCallback, useEffect, useMemo, useState } from 'react'
import { BookOpen, RefreshCw } from 'lucide-react'
import { Link } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/PageHeader'
import {
  FILTRO_ETAPA_TODOS,
  TriagemCarregando,
  TriagemFiltrosBar,
  TriagemLegenda,
  type FiltrosTriagem,
} from '@/components/triagem/TriagemCards'
import { TriagemGradeAgrupada } from '@/components/triagem/TriagemGradeAgrupada'
import { TriagemDetalheDialog } from '@/components/triagem/TriagemDetalheDialog'
import { TriagemExcluirProdutoDialog } from '@/components/triagem/TriagemExcluirProdutoDialog'
import { carregarFontesTriagem, invalidarCacheTriagem } from '@/services/triagem'
import { excluirProdutos, type ExclusaoResultado } from '@/services/produtosExcluir'
import { useAuth } from '@/contexts/AuthContext'
import { precificacaoService } from '@/services/precificacao'
import { TriagemIconesContext } from '@/components/triagem/triagemIconesContext'
import {
  iconesCanaisPorProduto,
  type CanalLite,
  type MapaPrecoPorProdCanal,
} from '@/lib/triagemCanais'
import {
  avaliarProdutoTriagem,
  ETAPAS_TRIAGEM,
  ordenarPorAtraso,
  resumirTriagem,
  type TriagemAvaliacao,
} from '@/lib/triagemModelo'
import { urlImagemProdutoTriagem } from '@/lib/triagemImagem'
import { useTriagemGrupos } from '@/components/triagem/useTriagemGrupos'
import { useToast } from '@/hooks/use-toast'
import { FiltrosCodigosSku } from '@/components/produtos/FiltrosCodigosSku'
import {
  FILTRO_CODIGOS_SKU_VAZIO,
  passaFiltroCodigosSku,
  type FiltroCodigosSku,
} from '@/lib/codigosSku'
import { carregarCodigosSku, type CodigosSku } from '@/services/codigosSku'

/**
 * Triagem de Produtos — painel visual que mostra, por produto/SKU, em qual
 * das 7 etapas do sistema o produto está. O usuário esquece onde parou quando
 * interrompe o cadastro; esta tela responde isso.
 *
 * Agrupamento manual (0.0.317): arrastar um card sobre outro agrupa; grupo é
 * pilha de cards com título editável, navegação ‹ › e desagrupar. A avaliação
 * das 7 etapas, filtros, resumo e "Retomar daqui" NÃO mudam — o agrupamento é
 * camada visual por cima. Estado dos grupos persiste em `prec_triagem_grupos`
 * (migração 0153): ao recarregar, grupos, títulos, ordem e membros voltam.
 */
export default function TriagemProdutosPage() {
  const [avaliacoes, setAvaliacoes] = useState<TriagemAvaliacao[]>([])
  const [carregando, setCarregando] = useState(true)
  const [selecionado, setSelecionado] = useState<TriagemAvaliacao | null>(null)
  const [filtros, setFiltros] = useState<FiltrosTriagem>({
    etapa: FILTRO_ETAPA_TODOS,
    categoria: 'todas',
    tipo: 'todos',
    busca: '',
  })
  const [canais, setCanais] = useState<CanalLite[]>([])
  // ETAPA 5: filtros por Tema, Tipo (SKU), Origem e Curva.
  const [filtroSku, setFiltroSku] = useState<FiltroCodigosSku>(FILTRO_CODIGOS_SKU_VAZIO)
  const [codigosSku, setCodigosSku] = useState<CodigosSku | null>(null)
  useEffect(() => {
    carregarCodigosSku()
      .then(setCodigosSku)
      .catch(() => setCodigosSku(null))
  }, [])
  const origemPorTipo = useMemo(
    () => Object.fromEntries((codigosSku?.tipos ?? []).map((t) => [t.id, t.origem])),
    [codigosSku],
  )
  const [mapaCanais, setMapaCanais] = useState<MapaPrecoPorProdCanal>({})
  const [alvoExclusao, setAlvoExclusao] = useState<TriagemAvaliacao | null>(null)
  const { toast } = useToast()
  const { user } = useAuth()
  // ETAPA 3 — Parte 2: botão Excluir só para admin/gestor (campo role;
  // NUNCA user.perfil). A rota do servidor também devolve 403 para os demais.
  const podeExcluir = user?.role === 'admin' || user?.role === 'gestor'

  // Canais de venda ativos + classificação oficial (mesmo mapa da Matriz).
  // Falha aqui não derruba a triagem: só os círculos ficam sem dados.
  const carregarIconesCanais = useCallback(async () => {
    try {
      const [canaisDb, mapaRes] = await Promise.all([
        precificacaoService.listCanais(true),
        precificacaoService.getMapaProdutosAprovadosPorCanal(),
      ])
      setCanais(canaisDb.map((c) => ({ id: c.id, nome: c.nome, cor: c.cor, ativo: c.ativo })))
      setMapaCanais(mapaRes.mapaPrecoPorProdCanal)
    } catch (e) {
      console.error('Falha ao carregar canais da triagem', e)
    }
  }, [])

  const carregar = useCallback(
    async (silencioso = false) => {
      if (!silencioso) setCarregando(true)
      try {
        const { produtos, fontes } = await carregarFontesTriagem()
        const lista = produtos.map((p) => avaliarProdutoTriagem(p, fontes))
        setAvaliacoes(ordenarPorAtraso(lista))
      } catch (e) {
        console.error('Falha ao carregar triagem', e)
        toast({
          title: 'Erro ao carregar a triagem',
          description: 'Verifique a conexão e tente novamente.',
          variant: 'destructive',
        })
      } finally {
        setCarregando(false)
      }
      void carregarIconesCanais()
    },
    [toast, carregarIconesCanais],
  )

  useEffect(() => {
    void carregar()
  }, [carregar])

  const avaliacaoPorId = useMemo(
    () => new Map(avaliacoes.map((a) => [a.produto.id, a])),
    [avaliacoes],
  )

  // Fileira de canais por produto (um círculo por canal ativo) — regra única
  // em lib/triagemCanais.ts, alimentada pelo mapa oficial da Matriz.
  const iconesPorProduto = useMemo(
    () =>
      iconesCanaisPorProduto(
        avaliacoes.map((a) => a.produto.id),
        mapaCanais,
        canais,
      ),
    [avaliacoes, mapaCanais, canais],
  )

  // Filtros: enxugam a lista de avaliações que alimenta a grade. Com o filtro
  // ativo, o hook recebe A LISTA FILTRADA + os ids visíveis: a grade (posições
  // e grupos) mostra só o que passa no filtro; o estado dos grupos e o banco
  // permanecem completos (0.0.322 — ver lib/triagemGrupos.ts).
  const avaliacoesFiltradas = useMemo(() => {
    const busca = filtros.busca.trim().toLowerCase()
    return avaliacoes.filter((av) => {
      if (!passaFiltroCodigosSku(av.produto, filtroSku, origemPorTipo)) return false
      if (filtros.categoria !== 'todas' && (av.produto.categoria || '') !== filtros.categoria)
        return false
      if (filtros.tipo !== 'todos' && av.produto.tipo !== filtros.tipo) return false
      if (busca && !`${av.produto.nome} ${av.produto.sku}`.toLowerCase().includes(busca))
        return false
      if (filtros.etapa === FILTRO_ETAPA_TODOS) return true
      if (filtros.etapa === 'integrados') return av.integrado
      if (filtros.etapa === 'sem_cenario') return av.etapas.cenario.status === 'vermelho'
      const i = ETAPAS_TRIAGEM.indexOf(filtros.etapa as never)
      return i >= 0 && av.parouNaEtapaNumero === i + 1
    })
  }, [avaliacoes, filtros, filtroSku, origemPorTipo])

  const idsVisiveis = useMemo(
    () => avaliacoesFiltradas.map((a) => a.produto.id),
    [avaliacoesFiltradas],
  )

  const grupos = useTriagemGrupos(avaliacoesFiltradas, idsVisiveis)

  // decisão do soltar (agrupar/entrar em grupo/reordenar) — o hook interpreta
  // sobre as posições PROJETADAS e os grupos visíveis, então o arraste sob
  // filtro usa a frente exibida (e não a real) como alvo.
  const aoSoltar = grupos.soltar

  const categorias = useMemo(
    () => [...new Set(avaliacoes.map((a) => a.produto.categoria).filter(Boolean))] as string[],
    [avaliacoes],
  )
  const tipos = useMemo(() => [...new Set(avaliacoes.map((a) => a.produto.tipo))], [avaliacoes])

  const resumo = useMemo(() => resumirTriagem(avaliacoes), [avaliacoes])

  const textoResumo = resumo.total
    ? `${resumo.integrados} de ${resumo.total} produtos 100% integrados` +
      (resumo.pararamEtapa
        ? ` · ${resumo.pararamEtapa.quantidade} pararam na etapa ${resumo.pararamEtapa.nome}`
        : '')
    : ''
  const linhaSemCenarios = resumo.semNenhumCenario
    ? `${resumo.semNenhumCenario} produto(s) ainda sem nenhum cenário de preço`
    : ''

  return (
    <div className="container mx-auto space-y-4 p-4">
      <PageHeader
        title="Triagem de Produtos"
        description={
          textoResumo || 'Painel de integração das 7 etapas por produto/SKU (somente leitura)'
        }
      >
        <div className="flex items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to="/precificacao/triagem/roteiro" title="Passo a passo para quem está começando">
              <BookOpen className="mr-2 h-4 w-4" />
              Roteiro
            </Link>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              // O botão relê o banco; sem isto devolvia o cache de até 60 s.
              invalidarCacheTriagem()
              void carregar()
            }}
            disabled={carregando}
            aria-label="Recarregar triagem"
          >
            <RefreshCw className={`mr-2 h-4 w-4 ${carregando ? 'animate-spin' : ''}`} />
            Recarregar
          </Button>
        </div>
      </PageHeader>

      {linhaSemCenarios && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          {linhaSemCenarios}
        </p>
      )}

      <TriagemFiltrosBar
        filtros={filtros}
        onChange={setFiltros}
        categorias={categorias}
        tipos={tipos}
      />
      {codigosSku && (
        <div className="flex flex-wrap items-center gap-2" aria-label="Filtros do SKU">
          <FiltrosCodigosSku
            filtro={filtroSku}
            onChange={setFiltroSku}
            temas={codigosSku.temas}
            tipos={codigosSku.tipos}
            classeGatilho="h-9 w-[190px]"
          />
        </div>
      )}

      <TriagemLegenda />

      {carregando ? (
        <TriagemCarregando />
      ) : (
        <TriagemIconesContext.Provider value={iconesPorProduto}>
          <TriagemGradeAgrupada
            posicoes={grupos.posicoes}
            avaliacaoPorId={avaliacaoPorId}
            grupos={grupos.gruposVisiveis}
            onAbrir={setSelecionado}
            podeExcluir={podeExcluir}
            onExcluir={podeExcluir ? (av) => setAlvoExclusao(av) : undefined}
            onTitulo={grupos.renomearGrupo}
            onTrazerParaFrente={grupos.trazerFrente}
            onNavegar={grupos.girar}
            onDesagruparFrente={grupos.desagruparUm}
            onDesagruparTudo={grupos.desagruparTodos}
            aoSoltar={aoSoltar}
            getUrlImagem={(p) => urlImagemProdutoTriagem(p)}
          />
        </TriagemIconesContext.Provider>
      )}

      <TriagemIconesContext.Provider value={iconesPorProduto}>
        <TriagemDetalheDialog
          avaliacao={selecionado}
          onClose={() => setSelecionado(null)}
          getUrlImagem={urlImagemProdutoTriagem}
          podeExcluir={podeExcluir}
          onExcluir={(av) => setAlvoExclusao(av)}
        />
      </TriagemIconesContext.Provider>

      {/* ETAPA 3 — Parte 2: exclusão completa (diálogo pede SKU; prévia só
          quando abre; kits_alterados mostrados após o sucesso). */}
      <TriagemExcluirProdutoDialog
        produto={
          alvoExclusao
            ? {
                id: alvoExclusao.produto.id,
                sku: alvoExclusao.produto.sku,
                nome: alvoExclusao.produto.nome,
              }
            : null
        }
        onClose={() => setAlvoExclusao(null)}
        onExcluido={(resultado: ExclusaoResultado) => {
          setSelecionado(null)
          // card sai da tela: invalida o cache da Triagem e recarrega
          invalidarCacheTriagem()
          void carregar()
          if (resultado.kits_alterados.length > 0) {
            // diálogo PERMANECE aberto mostrando a lista de kits p/ revisão
          } else {
            setAlvoExclusao(null)
            toast({ title: 'Produto excluído com backup no servidor.' })
          }
        }}
      />
    </div>
  )
}
