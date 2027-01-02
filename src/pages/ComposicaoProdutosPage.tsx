import React, { useState, useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Package,
  Layers,
  Plus,
  Search,
  Building2,
  Trash2,
  Edit,
  Tag,
  Truck,
  Scissors,
  Sparkles,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useToast } from '@/hooks/use-toast'
import type {
  ProdutoCompostoRecord,
  ProdutoBaseRecord,
  Fornecedor,
  Empresa,
  InsumoCategoriaRecord,
  InsumoTipoRecord,
} from '@/types/domain'
import { produtosCompostosService, produtosBaseService } from '@/services/produtos'
import { fornecedoresService } from '@/services/fornecedores'
import { insumosService, formatarDimensaoInsumo } from '@/services/insumos'
import { formatCurrency } from '@/lib/format'
import pb from '@/lib/pocketbase/client'
import { ProdutoCompostoDialog } from '@/components/produtos/ProdutoCompostoDialog'
import { AvisoCustosDefasados } from '@/components/produtos/AvisoCustosDefasados'
import { NovoProdutoSkuDialog } from '@/components/produtos/NovoProdutoSkuDialog'
import { TabelaRevenda } from '@/components/produtos/TabelaRevenda'
import { ehItemRevenda } from '@/lib/itensRevenda'
import { ProdutoBaseDialog } from '@/components/produtos/ProdutoBaseDialog'
import { CategoriasInsumoDialog } from '@/components/insumos/CategoriasInsumoDialog'
import { TiposInsumoDialog } from '@/components/insumos/TiposInsumoDialog'

type Aba = 'compostos' | 'revenda' | 'base'

export default function ComposicaoProdutosPage() {
  const { toast } = useToast()
  const [searchParams, setSearchParams] = useSearchParams()

  // Aba inicial: lê do query param 'aba' (ex: /composicao-produtos?aba=base)
  const paramAba = searchParams.get('aba')
  const [abaAtiva, setAbaAtiva] = useState<Aba>(
    paramAba === 'revenda'
      ? 'revenda'
      : paramAba === 'base' || paramAba === 'insumos'
        ? 'base'
        : 'compostos',
  )
  const [loading, setLoading] = useState(true)

  // Dados carregados
  const [produtosCompostos, setProdutosCompostos] = useState<ProdutoCompostoRecord[]>([])
  const [produtosBase, setProdutosBase] = useState<ProdutoBaseRecord[]>([])
  const [fornecedores, setFornecedores] = useState<Fornecedor[]>([])
  const [empresas, setEmpresas] = useState<Empresa[]>([])
  const [categorias, setCategorias] = useState<InsumoCategoriaRecord[]>([])
  const [tiposInsumo, setTiposInsumo] = useState<InsumoTipoRecord[]>([])

  // Filtros
  // ?sku= (produto) e ?busca= (item de base) vêm dos botões da Triagem
  const [busca, setBusca] = useState(searchParams.get('sku') || searchParams.get('busca') || '')
  const [filtroClassificacao, setFiltroClassificacao] = useState<string>('todos')
  const [filtroTipoBase, setFiltroTipoBase] = useState<string>('todos')
  const [filtroCategoriaBase, setFiltroCategoriaBase] = useState<string>('todas')
  const [filtroEmpresa, setFiltroEmpresa] = useState<string>('todas')

  // Modais
  const [modalCompostoAberto, setModalCompostoAberto] = useState(false)
  const [compostoEditando, setCompostoEditando] = useState<ProdutoCompostoRecord | null>(null)

  // Cadastro com SKU montado: produto, revenda nova ou SKU para item já comprado
  const [novoProduto, setNovoProduto] = useState<
    { modo: 'produto' | 'revenda' } | { modo: 'sku'; base: ProdutoBaseRecord } | null
  >(null)
  const [skusPorBase, setSkusPorBase] = useState<Map<string, string[]>>(new Map())

  const [modalBaseAberto, setModalBaseAberto] = useState(false)
  const [baseEditando, setBaseEditando] = useState<ProdutoBaseRecord | null>(null)

  const [modalCategoriasAberto, setModalCategoriasAberto] = useState(false)
  const [modalTiposAberto, setModalTiposAberto] = useState(false)

  // Sincroniza query param ao mudar a aba
  const handleTrocarAba = (novaAba: Aba) => {
    setAbaAtiva(novaAba)
    setBusca('')
    searchParams.delete('sku')
    searchParams.delete('busca')
    if (novaAba !== 'compostos') {
      searchParams.set('aba', novaAba)
    } else {
      searchParams.delete('aba')
    }
    setSearchParams(searchParams, { replace: true })
  }

  const carregarDados = async () => {
    try {
      setLoading(true)
      const [listComp, listBase, listForn, listEmp, listCats, listTipos, vendas] =
        await Promise.all([
          produtosCompostosService.list(),
          produtosBaseService.list(),
          fornecedoresService.listFornecedores(),
          pb.collection('empresas').getFullList<Empresa>({ sort: 'nome_fantasia' }),
          insumosService.listCategorias(),
          insumosService.listTipos(),
          pb.collection('prec_produtos').getFullList<{ sku: string; base_origem: string }>({
            filter: "base_origem != '' && status != 'inativo'",
            sort: 'sku',
            fields: 'sku,base_origem',
          }),
        ])
      const mapa = new Map<string, string[]>()
      for (const v of vendas) mapa.set(v.base_origem, [...(mapa.get(v.base_origem) ?? []), v.sku])
      setSkusPorBase(mapa)
      // O botão da Triagem abre a aba de insumos com o nome do item: se ele é de
      // revenda, mostra a aba certa.
      const procurado = searchParams.get('busca')
      if (procurado && listBase.some((b) => b.nome === procurado && ehItemRevenda(b)))
        setAbaAtiva('revenda')

      setProdutosCompostos(listComp)
      setProdutosBase(listBase)
      setFornecedores(listForn)
      setEmpresas(listEmp)
      setCategorias(listCats)
      setTiposInsumo(listTipos)
    } catch (err: any) {
      console.error(err)
      toast({
        title: 'Erro ao carregar catálogo',
        description: err.message || 'Falha ao sincronizar dados.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    carregarDados()
  }, [])

  // Filtros de Compostos
  const compostosFiltrados = produtosCompostos.filter((p) => {
    if (filtroClassificacao !== 'todos' && p.classificacao !== filtroClassificacao) return false
    if (filtroEmpresa !== 'todas') {
      if (!p.empresas || !p.empresas.includes(filtroEmpresa)) return false
    }
    if (busca.trim()) {
      const q = busca.toLowerCase()
      const matchNome = (p.nome || '').toLowerCase().includes(q)
      const matchSku = (p.sku || '').toLowerCase().includes(q)
      if (!matchNome && !matchSku) return false
    }
    return true
  })

  // Filtros de Produtos Base
  const insumos = produtosBase.filter((b) => !ehItemRevenda(b))
  const itensRevenda = produtosBase.filter(ehItemRevenda)
  const basesFiltradas = (abaAtiva === 'revenda' ? itensRevenda : insumos).filter((b) => {
    if (abaAtiva === 'base' && filtroTipoBase !== 'todos') {
      const matchPorRef = b.tipo_ref === filtroTipoBase || b.expand?.tipo_ref?.id === filtroTipoBase
      const matchPorCodigo = b.tipo === filtroTipoBase
      if (!matchPorRef && !matchPorCodigo) return false
    }
    if (
      abaAtiva === 'base' &&
      filtroCategoriaBase !== 'todas' &&
      b.categoria !== filtroCategoriaBase
    )
      return false
    if (busca.trim()) {
      const q = busca.toLowerCase()
      const matchNome = (b.nome || '').toLowerCase().includes(q)
      const matchSku = [b.sku || '', ...(skusPorBase.get(b.id) ?? [])].some((s) =>
        s.toLowerCase().includes(q),
      )
      const matchForn = (
        b.expand?.fornecedor?.nome_fantasia ||
        b.expand?.fornecedor?.razao_social ||
        ''
      )
        .toLowerCase()
        .includes(q)
      const matchCat = (b.expand?.categoria?.nome || '').toLowerCase().includes(q)
      if (!matchNome && !matchSku && !matchForn && !matchCat) return false
    }
    return true
  })

  const handleExcluirComposto = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    if (!confirm('Deseja realmente excluir este Produto Composto?')) return
    try {
      await produtosCompostosService.delete(id)
      toast({ title: 'Produto excluído com sucesso.' })
      carregarDados()
    } catch (err: any) {
      toast({
        title: 'Erro ao excluir produto',
        description: err.message,
        variant: 'destructive',
      })
    }
  }

  const handleExcluirBase = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    if (
      !confirm(
        'Deseja excluir este Produto Base? Itens compostos que o utilizam podem ser afetados.',
      )
    )
      return
    try {
      await produtosBaseService.delete(id)
      toast({ title: 'Produto Base excluído com sucesso.' })
      carregarDados()
    } catch (err: any) {
      toast({
        title: 'Erro ao excluir produto base',
        description: err.message,
        variant: 'destructive',
      })
    }
  }

  return (
    <div className="container mx-auto p-4 md:p-6 space-y-6">
      <AvisoCustosDefasados onAtualizado={carregarDados} />
      {/* Header com identidade visual */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b pb-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2.5 rounded-xl bg-orange-100/70 text-[#DF5830] shadow-sm">
              <Layers className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-neutral-900">
                Composição de Produtos
              </h1>
              <p className="text-sm text-neutral-500">
                Produtos que você vende, produtos que compra prontos para revender e insumos.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {abaAtiva === 'compostos' ? (
            <Button
              onClick={() => setNovoProduto({ modo: 'produto' })}
              className="bg-[#DF5830] hover:bg-[#c94d28] text-white shadow-sm gap-1.5"
            >
              <Plus className="h-4 w-4" />
              Novo produto
            </Button>
          ) : abaAtiva === 'revenda' ? (
            <Button
              onClick={() => setNovoProduto({ modo: 'revenda' })}
              className="bg-[#DF5830] hover:bg-[#c94d28] text-white shadow-sm gap-1.5"
            >
              <Plus className="h-4 w-4" />
              Novo produto de revenda
            </Button>
          ) : (
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setModalTiposAberto(true)}
                className="text-xs h-9 border-neutral-300"
              >
                <Layers className="mr-1.5 h-3.5 w-3.5 text-[#DF5830]" />
                Tipos ({tiposInsumo.length})
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setModalCategoriasAberto(true)}
                className="text-xs h-9 border-neutral-300"
              >
                <Tag className="mr-1.5 h-3.5 w-3.5 text-[#DF5830]" />
                Categorias ({categorias.length})
              </Button>
              <Button
                onClick={() => {
                  setBaseEditando(null)
                  setModalBaseAberto(true)
                }}
                className="bg-[#DF5830] hover:bg-[#c94d28] text-white shadow-sm gap-1.5 h-9 text-xs"
              >
                <Plus className="h-4 w-4" />
                Novo insumo
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Navegação entre Abas */}
      <Tabs
        value={abaAtiva}
        onValueChange={(v) => handleTrocarAba(v as Aba)}
        className="w-full space-y-4"
      >
        <div className="flex flex-col md:flex-row justify-between items-stretch md:items-center gap-4">
          <TabsList className="h-auto flex-wrap justify-start bg-neutral-100 p-1 border">
            <TabsTrigger
              value="compostos"
              className="gap-2 data-[state=active]:bg-white data-[state=active]:text-[#DF5830] data-[state=active]:shadow-sm font-medium"
            >
              <Layers className="h-4 w-4" />
              Produtos à venda ({produtosCompostos.length})
            </TabsTrigger>
            <TabsTrigger
              value="revenda"
              className="gap-2 data-[state=active]:bg-white data-[state=active]:text-[#DF5830] data-[state=active]:shadow-sm font-medium"
            >
              <Truck className="h-4 w-4" />
              Comprados para revenda ({itensRevenda.length})
            </TabsTrigger>
            <TabsTrigger
              value="base"
              className="gap-2 data-[state=active]:bg-white data-[state=active]:text-[#DF5830] data-[state=active]:shadow-sm font-medium"
            >
              <Package className="h-4 w-4" />
              Insumos ({insumos.length})
            </TabsTrigger>
          </TabsList>

          {/* Barra de Busca e Filtros */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:w-64">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-neutral-400" />
              <Input
                placeholder={
                  abaAtiva === 'compostos'
                    ? 'Buscar produto...'
                    : abaAtiva === 'revenda'
                      ? 'Buscar produto, SKU ou fornecedor...'
                      : 'Buscar insumo ou fornecedor...'
                }
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                className="pl-8 text-xs bg-white"
              />
            </div>

            {abaAtiva === 'compostos' && (
              <>
                <Select value={filtroClassificacao} onValueChange={setFiltroClassificacao}>
                  <SelectTrigger className="w-36 h-9 text-xs bg-white">
                    <SelectValue placeholder="Classificação" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todas Classif.</SelectItem>
                    <SelectItem value="revenda">Revenda</SelectItem>
                    <SelectItem value="fabricacao_propria">Fabricação Própria</SelectItem>
                  </SelectContent>
                </Select>

                <Select value={filtroEmpresa} onValueChange={setFiltroEmpresa}>
                  <SelectTrigger className="w-36 h-9 text-xs bg-white">
                    <SelectValue placeholder="Empresa" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todas">Todas Empresas</SelectItem>
                    {empresas.map((e) => (
                      <SelectItem key={e.id} value={e.id}>
                        {e.nome_fantasia || e.razao_social}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </>
            )}

            {abaAtiva === 'base' && (
              <>
                <Select value={filtroTipoBase} onValueChange={setFiltroTipoBase}>
                  <SelectTrigger className="w-40 h-9 text-xs bg-white">
                    <SelectValue placeholder="Tipo de Base" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todos os Tipos</SelectItem>
                    {tiposInsumo
                      .filter((t) => t.codigo !== 'revenda')
                      .map((t) => (
                        <SelectItem key={t.id} value={t.id}>
                          {t.nome}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>

                <Select value={filtroCategoriaBase} onValueChange={setFiltroCategoriaBase}>
                  <SelectTrigger className="w-40 h-9 text-xs bg-white">
                    <SelectValue placeholder="Categoria" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todas">Todas as Categorias</SelectItem>
                    {categorias.map((cat) => (
                      <SelectItem key={cat.id} value={cat.id}>
                        {cat.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </>
            )}
          </div>
        </div>

        {/* ABA: PRODUTOS COMPOSTOS */}
        <TabsContent value="compostos" className="m-0 space-y-4">
          {loading ? (
            <div className="py-12 text-center text-neutral-400">
              Carregando catálogo de produtos...
            </div>
          ) : compostosFiltrados.length === 0 ? (
            <Card className="border-dashed p-8 text-center bg-white">
              <Layers className="h-10 w-10 text-neutral-300 mx-auto mb-2" />
              <p className="text-sm font-medium text-neutral-600">Nenhum produto encontrado.</p>
              <p className="text-xs text-muted-foreground mt-1">
                Cadastre um produto para compor os custos e definir o preço.
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setNovoProduto({ modo: 'produto' })}
                className="mt-4 gap-1.5 text-[#DF5830] border-orange-200 hover:bg-orange-50"
              >
                <Plus className="h-4 w-4" />
                Criar Primeiro Produto
              </Button>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {compostosFiltrados.map((prod) => {
                const totalComp = prod.composicao?.length || 0
                return (
                  <Card
                    key={prod.id}
                    className="overflow-hidden border border-neutral-200/80 bg-white hover:border-orange-200 transition-all hover:shadow-sm flex flex-col justify-between"
                  >
                    <CardHeader className="p-4 pb-2 border-b bg-neutral-50/40">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1">
                          <div className="flex items-center gap-1.5 mb-1">
                            <Badge
                              variant="outline"
                              className={`text-[10px] font-semibold uppercase px-1.5 py-0 ${
                                prod.classificacao === 'revenda'
                                  ? 'bg-blue-50 text-blue-700 border-blue-200'
                                  : 'bg-purple-50 text-purple-700 border-purple-200'
                              }`}
                            >
                              {prod.classificacao === 'revenda' ? 'Revenda' : 'Fabricação Própria'}
                            </Badge>
                            {prod.status && (
                              <Badge
                                variant="outline"
                                className={`text-[10px] px-1.5 py-0 ${
                                  prod.status === 'ativo'
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : 'bg-neutral-100 text-neutral-600'
                                }`}
                              >
                                {prod.status}
                              </Badge>
                            )}
                          </div>
                          <CardTitle className="text-sm font-semibold text-neutral-900 leading-tight line-clamp-1">
                            {prod.nome}
                          </CardTitle>
                          {prod.sku && (
                            <span className="text-[11px] text-muted-foreground font-mono">
                              SKU: {prod.sku}
                            </span>
                          )}
                        </div>

                        <div className="text-right">
                          <span className="text-[10px] text-muted-foreground block">
                            Custo Total
                          </span>
                          <span className="text-base font-bold text-[#DF5830]">
                            {formatCurrency(Number(prod.custo_total) || 0)}
                          </span>
                        </div>
                      </div>
                    </CardHeader>

                    <CardContent className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                      <div className="space-y-2 text-xs">
                        {/* Base de Origem (quando revenda) */}
                        {prod.classificacao === 'revenda' && (
                          <div className="p-2 rounded bg-neutral-50 border border-neutral-100">
                            <div className="flex justify-between items-center">
                              <span className="text-[11px] text-neutral-600 font-medium">
                                Base de Origem:
                              </span>
                              <span className="font-semibold text-neutral-800">
                                {formatCurrency(Number(prod.custo_aquisicao) || 0)}
                              </span>
                            </div>
                            <p className="text-[11px] text-neutral-500 truncate">
                              {prod.expand?.base_origem?.nome || '—'}
                            </p>
                          </div>
                        )}

                        {/* Itens de Composição */}
                        <div className="flex justify-between items-center text-[11px]">
                          <span className="text-neutral-500">Linhas de Composição:</span>
                          <span className="font-semibold text-neutral-700">
                            {totalComp} {totalComp === 1 ? 'item' : 'itens'} (
                            {formatCurrency(Number(prod.custo_composicao) || 0)})
                          </span>
                        </div>

                        {/* Vínculo de Empresas */}
                        <div className="flex items-center gap-1 flex-wrap pt-1 border-t">
                          <Building2 className="h-3 w-3 text-neutral-400" />
                          {prod.expand?.empresas && prod.expand.empresas.length > 0 ? (
                            prod.expand.empresas.map((emp) => (
                              <Badge
                                key={emp.id}
                                variant="secondary"
                                className="text-[10px] py-0 px-1.5 bg-neutral-100 text-neutral-700 font-normal"
                              >
                                {emp.nome_fantasia || emp.razao_social}
                              </Badge>
                            ))
                          ) : (
                            <span className="text-[10px] text-muted-foreground italic">
                              Sem empresa vinculada
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex justify-end gap-1 pt-3 border-t">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 text-xs gap-1 text-neutral-700 hover:text-neutral-900"
                          onClick={() => {
                            setCompostoEditando(prod)
                            setModalCompostoAberto(true)
                          }}
                        >
                          <Edit className="h-3.5 w-3.5" />
                          Editar Ficha
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-red-500 hover:bg-red-50"
                          onClick={(e) => handleExcluirComposto(prod.id, e)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          )}
        </TabsContent>

        {/* ABA: COMPRADOS PARA REVENDA */}
        <TabsContent value="revenda" className="m-0 space-y-4">
          <TabelaRevenda
            carregando={loading}
            itens={basesFiltradas}
            skusPorBase={skusPorBase}
            onCriarSku={(b) => setNovoProduto({ modo: 'sku', base: b })}
            onEditar={(b) => {
              setBaseEditando(b)
              setModalBaseAberto(true)
            }}
            onExcluir={handleExcluirBase}
          />
        </TabsContent>

        {/* ABA: PRODUTOS BASE (Insumos, Embalagens, Etiquetas, Tecidos, Serviços) */}
        <TabsContent value="base" className="m-0 space-y-4">
          {loading ? (
            <div className="py-12 text-center text-neutral-400">
              Carregando catálogo de produtos base / insumos...
            </div>
          ) : basesFiltradas.length === 0 ? (
            <Card className="border-dashed p-8 text-center bg-white">
              <Package className="h-10 w-10 text-neutral-300 mx-auto mb-2" />
              <p className="text-sm font-medium text-neutral-600">Nenhum insumo encontrado.</p>
              <p className="text-xs text-muted-foreground mt-1">
                Insumo é tudo o que entra no custo: embalagem, etiqueta, tecido, matéria-prima ou
                serviço.
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setBaseEditando(null)
                  setModalBaseAberto(true)
                }}
                className="mt-4 gap-1.5 text-[#DF5830] border-orange-200 hover:bg-orange-50"
              >
                <Plus className="h-4 w-4" />
                Cadastrar primeiro insumo
              </Button>
            </Card>
          ) : (
            <div className="border rounded-lg bg-white overflow-hidden shadow-sm">
              <table className="w-full text-left text-xs">
                <thead className="bg-neutral-50 text-neutral-600 font-semibold border-b">
                  <tr>
                    <th className="py-3 px-4">Nome do Item / Insumo</th>
                    <th className="py-3 px-3">Tipo</th>
                    <th className="py-3 px-3">Categoria</th>
                    <th className="py-3 px-3">Dimensões</th>
                    <th className="py-3 px-3">Fornecedor</th>
                    <th className="py-3 px-3">SKU / Cód.</th>
                    <th className="py-3 px-3 text-right">Custo Unitário</th>
                    <th className="py-3 px-4 text-center w-24">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {basesFiltradas.map((b) => {
                    const dimTexto = formatarDimensaoInsumo(b)
                    const cat = b.expand?.categoria
                    return (
                      <tr key={b.id} className="hover:bg-neutral-50/50 transition-colors">
                        <td className="py-3 px-4">
                          <span className="font-semibold text-neutral-800 block">{b.nome}</span>
                          {b.observacoes && (
                            <span className="text-[10px] text-muted-foreground line-clamp-1">
                              {b.observacoes}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <Badge
                            variant="secondary"
                            className="capitalize text-[10px] font-semibold py-0 px-2"
                            style={
                              b.expand?.tipo_ref?.cor
                                ? {
                                    backgroundColor: `${b.expand.tipo_ref.cor}18`,
                                    color: b.expand.tipo_ref.cor,
                                    borderColor: `${b.expand.tipo_ref.cor}44`,
                                  }
                                : undefined
                            }
                          >
                            {b.expand?.tipo_ref?.nome || b.tipo}
                          </Badge>
                        </td>
                        <td className="py-3 px-3">
                          {cat ? (
                            <Badge
                              variant="outline"
                              className="text-[10px] font-normal"
                              style={{
                                borderColor: cat.cor ? `${cat.cor}66` : undefined,
                                color: cat.cor || undefined,
                              }}
                            >
                              {cat.nome}
                            </Badge>
                          ) : (
                            <span className="text-muted-foreground text-[11px]">—</span>
                          )}
                        </td>
                        <td className="py-3 px-3 font-mono text-[11px] text-neutral-600">
                          {dimTexto}
                        </td>
                        <td className="py-3 px-3 font-medium text-neutral-700">
                          {b.expand?.fornecedor?.nome_fantasia ||
                            b.expand?.fornecedor?.razao_social ||
                            '—'}
                        </td>
                        <td className="py-3 px-3 font-mono text-neutral-600">{b.sku || '—'}</td>
                        <td className="py-3 px-3 text-right font-bold text-neutral-900">
                          {formatCurrency(Number(b.custo_unitario) || 0)} / {b.unidade || 'un'}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <div className="flex items-center justify-center gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-neutral-600 hover:text-neutral-900"
                              onClick={() => {
                                setBaseEditando(b)
                                setModalBaseAberto(true)
                              }}
                              title="Editar Produto Base"
                            >
                              <Edit className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-red-500 hover:bg-red-50"
                              onClick={(e) => handleExcluirBase(b.id, e)}
                              title="Excluir Produto Base"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* Modais */}
      <NovoProdutoSkuDialog
        open={novoProduto !== null}
        onOpenChange={(aberto) => !aberto && setNovoProduto(null)}
        base={novoProduto?.modo === 'sku' ? novoProduto.base : null}
        revenda={novoProduto?.modo === 'revenda'}
        fornecedores={fornecedores}
        onSuccess={(sku) => {
          toast({ title: `Produto ${sku} cadastrado`, description: 'Ele já aparece na Triagem.' })
          void carregarDados()
        }}
      />
      {modalCompostoAberto && (
        <ProdutoCompostoDialog
          open={modalCompostoAberto}
          onOpenChange={setModalCompostoAberto}
          record={compostoEditando}
          produtosBase={produtosBase}
          empresas={empresas}
          onSuccess={carregarDados}
        />
      )}

      {modalBaseAberto && (
        <ProdutoBaseDialog
          open={modalBaseAberto}
          onOpenChange={setModalBaseAberto}
          record={baseEditando}
          revenda={!!baseEditando && ehItemRevenda(baseEditando)}
          fornecedores={fornecedores}
          categorias={categorias}
          tipos={tiposInsumo}
          onSuccess={carregarDados}
          onOpenCategorias={() => setModalCategoriasAberto(true)}
          onOpenTipos={() => setModalTiposAberto(true)}
        />
      )}

      {modalCategoriasAberto && (
        <CategoriasInsumoDialog
          open={modalCategoriasAberto}
          onOpenChange={setModalCategoriasAberto}
          onCategoriaUpdated={carregarDados}
        />
      )}

      {modalTiposAberto && (
        <TiposInsumoDialog
          open={modalTiposAberto}
          onOpenChange={setModalTiposAberto}
          onTipoUpdated={carregarDados}
        />
      )}
    </div>
  )
}
