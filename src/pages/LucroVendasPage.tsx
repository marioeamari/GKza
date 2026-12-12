import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { RefreshCw, Upload } from 'lucide-react'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/hooks/use-toast'
import {
  agruparPendencias,
  calcularPeriodo,
  lerVendasPlanilha,
  resumirVendas,
  ROTULO_SITUACAO,
  type Pendencia,
  type Periodo,
  type TipoPeriodo,
  type VendaLucro,
  type VendaPlanilha,
} from '@/lib/lucroVendas'
import {
  importarVendasPlanilha,
  listarCanais,
  listarModalidadesAprovadas,
  listarPendentes,
  listarProdutosParaVinculo,
  listarVendasPeriodo,
  marcarModalidadeEmUso,
  recalcularPendencias,
  vincularCodigo,
  type CanalLite,
  type OpcaoModalidade,
  type ProdutoLite,
} from '@/services/lucroVendas'

/**
 * Lucro por venda — ETAPA 6. Cada venda chega da rotina do Bling (ou de uma
 * planilha) e o servidor congela o lucro pelo preço aprovado do produto no
 * canal. Aqui: totais do período (hoje, ontem, semana, mês, intervalo) por
 * canal e por produto, e as pendências para resolver (vincular código,
 * escolher modalidade, aprovar preço, cadastrar canal).
 */

const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const dataBr = (ymd: string) => ymd.split('-').reverse().join('/')

type SituacaoPendente = Pendencia['situacao']
const ORDEM_SITUACOES: SituacaoPendente[] = [
  'sem_vinculo',
  'escolher_modalidade',
  'sem_preco',
  'canal_desconhecido',
]

export default function LucroVendasPage() {
  const { user } = useAuth()
  const { toast } = useToast()
  const podeResolver = user?.role === 'admin' || user?.role === 'gestor'

  const [tipoPeriodo, setTipoPeriodo] = useState<TipoPeriodo>('hoje')
  const [intervalo, setIntervalo] = useState<Periodo>(() => calcularPeriodo('mes', new Date()))
  const periodo = useMemo(
    () => calcularPeriodo(tipoPeriodo, new Date(), intervalo),
    [tipoPeriodo, intervalo],
  )

  const [vendas, setVendas] = useState<VendaLucro[]>([])
  const [pendentes, setPendentes] = useState<VendaLucro[]>([])
  const [produtos, setProdutos] = useState<ProdutoLite[]>([])
  const [canais, setCanais] = useState<CanalLite[]>([])
  const [carregando, setCarregando] = useState(true)
  const [buscaProduto, setBuscaProduto] = useState('')
  const [abaPendencia, setAbaPendencia] = useState<SituacaoPendente>('sem_vinculo')

  const [vinculando, setVinculando] = useState<Pendencia | null>(null)
  const [escolhendo, setEscolhendo] = useState<Pendencia | null>(null)
  const [importando, setImportando] = useState(false)
  const [recalculando, setRecalculando] = useState(false)

  const carregarCadastros = useCallback(async () => {
    try {
      const [p, c] = await Promise.all([listarProdutosParaVinculo(), listarCanais()])
      setProdutos(p)
      setCanais(c)
    } catch {
      /* os nomes só enfeitam as tabelas */
    }
  }, [])

  const carregar = useCallback(async () => {
    setCarregando(true)
    try {
      const [v, pend] = await Promise.all([listarVendasPeriodo(periodo), listarPendentes()])
      setVendas(v)
      setPendentes(pend)
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Erro ao carregar o lucro',
        description: err instanceof Error ? err.message : undefined,
      })
    } finally {
      setCarregando(false)
    }
  }, [periodo, toast])

  useEffect(() => {
    carregarCadastros()
  }, [carregarCadastros])
  useEffect(() => {
    carregar()
  }, [carregar])

  const produtoPorId = useMemo(() => new Map(produtos.map((p) => [p.id, p])), [produtos])
  const canalPorId = useMemo(() => new Map(canais.map((c) => [c.id, c])), [canais])
  const resumo = useMemo(() => resumirVendas(vendas), [vendas])
  const grupos = useMemo(() => agruparPendencias(pendentes), [pendentes])
  const gruposPorSituacao = useMemo(() => {
    const m = new Map<SituacaoPendente, Pendencia[]>()
    for (const s of ORDEM_SITUACOES) m.set(s, [])
    for (const g of grupos) m.get(g.situacao)!.push(g)
    return m
  }, [grupos])

  useEffect(() => {
    // Abre a primeira aba de pendência que tiver itens.
    const primeira = ORDEM_SITUACOES.find((s) => (gruposPorSituacao.get(s)?.length ?? 0) > 0)
    if (primeira && (gruposPorSituacao.get(abaPendencia)?.length ?? 0) === 0)
      setAbaPendencia(primeira)
  }, [gruposPorSituacao, abaPendencia])

  const termo = buscaProduto.trim().toLowerCase()
  const produtosFiltrados = resumo.porProduto.filter((l) => {
    if (!termo) return true
    const p = produtoPorId.get(l.produto)
    return `${p?.sku ?? ''} ${p?.nome ?? ''}`.toLowerCase().includes(termo)
  })

  async function recalcular() {
    setRecalculando(true)
    try {
      const r = await recalcularPendencias()
      toast({
        title: 'Pendências recalculadas',
        description: `${r.resolvidas} de ${r.revisadas} vendas resolvidas.`,
      })
      await carregar()
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Não foi possível recalcular',
        description: err instanceof Error ? err.message : undefined,
      })
    } finally {
      setRecalculando(false)
    }
  }

  const nomeCanal = (id: string, nome: string) => canalPorId.get(id)?.nome || nome

  return (
    <>
      <PageHeader
        title="Lucro por Canais"
        description="Cada venda chega da rotina do Bling com o lucro calculado pelo preço aprovado do produto naquele canal."
      />

      <div className="flex flex-wrap items-center gap-2">
        <Tabs value={tipoPeriodo} onValueChange={(v) => setTipoPeriodo(v as TipoPeriodo)}>
          <TabsList>
            <TabsTrigger value="hoje">Hoje</TabsTrigger>
            <TabsTrigger value="ontem">Ontem</TabsTrigger>
            <TabsTrigger value="semana">Semana</TabsTrigger>
            <TabsTrigger value="mes">Mês</TabsTrigger>
            <TabsTrigger value="intervalo">Intervalo</TabsTrigger>
          </TabsList>
        </Tabs>
        {tipoPeriodo === 'intervalo' && (
          <div className="flex items-center gap-1">
            <Input
              type="date"
              aria-label="Início"
              className="h-9 w-[150px]"
              value={intervalo.inicio}
              onChange={(e) => setIntervalo((i) => ({ ...i, inicio: e.target.value }))}
            />
            <span className="text-xs text-muted-foreground">até</span>
            <Input
              type="date"
              aria-label="Fim"
              className="h-9 w-[150px]"
              value={intervalo.fim}
              onChange={(e) => setIntervalo((i) => ({ ...i, fim: e.target.value }))}
            />
          </div>
        )}
        <span className="text-xs text-muted-foreground">
          {periodo.inicio === periodo.fim
            ? dataBr(periodo.inicio)
            : `${dataBr(periodo.inicio)} a ${dataBr(periodo.fim)}`}
        </span>
        <div className="ml-auto flex gap-2">
          {podeResolver && (
            <>
              <Button variant="outline" size="sm" onClick={() => setImportando(true)}>
                <Upload className="mr-1 h-4 w-4" /> Importar planilha
              </Button>
              <Button variant="outline" size="sm" onClick={recalcular} disabled={recalculando}>
                <RefreshCw className={`mr-1 h-4 w-4 ${recalculando ? 'animate-spin' : ''}`} />{' '}
                Recalcular pendências
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {[
          ['Lucro', brl(resumo.total.lucro)],
          ['Receita', brl(resumo.total.receita)],
          ['Unidades', String(resumo.total.unidades)],
          ['Pedidos', String(resumo.total.pedidos)],
          ['Sem lucro calculado', String(resumo.total.pendentes)],
        ].map(([rotulo, valor]) => (
          <Card key={rotulo}>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">{rotulo}</p>
              <p
                className={`text-xl font-semibold ${rotulo === 'Lucro' && resumo.total.lucro < 0 ? 'text-destructive' : ''}`}
              >
                {carregando ? '…' : valor}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Por canal</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-muted/60 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Canal</th>
                <th className="px-3 py-2 text-right">Pedidos</th>
                <th className="px-3 py-2 text-right">Unidades</th>
                <th className="px-3 py-2 text-right">Receita</th>
                <th className="px-3 py-2 text-right">Lucro</th>
                <th className="px-3 py-2 text-right">Pendentes</th>
              </tr>
            </thead>
            <tbody>
              {resumo.porCanal.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-4 text-center text-xs text-muted-foreground">
                    {carregando ? 'Carregando…' : 'Nenhuma venda no período.'}
                  </td>
                </tr>
              )}
              {resumo.porCanal.map((c) => (
                <tr key={c.canal || c.canalNome} className="border-t">
                  <td className="px-3 py-2">{nomeCanal(c.canal, c.canalNome)}</td>
                  <td className="px-3 py-2 text-right">{c.pedidos}</td>
                  <td className="px-3 py-2 text-right">{c.unidades}</td>
                  <td className="px-3 py-2 text-right">{brl(c.receita)}</td>
                  <td className="px-3 py-2 text-right font-medium">{brl(c.lucro)}</td>
                  <td className="px-3 py-2 text-right text-muted-foreground">
                    {c.pendentes || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
          <CardTitle className="text-base">Por produto</CardTitle>
          <Input
            placeholder="Buscar SKU ou nome…"
            className="h-8 w-56 text-xs"
            value={buscaProduto}
            onChange={(e) => setBuscaProduto(e.target.value)}
          />
        </CardHeader>
        <CardContent className="max-h-[480px] overflow-auto p-0">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-muted text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2">SKU</th>
                <th className="px-3 py-2">Produto</th>
                <th className="px-3 py-2">Por canal</th>
                <th className="px-3 py-2 text-right">Unidades</th>
                <th className="px-3 py-2 text-right">Lucro</th>
              </tr>
            </thead>
            <tbody>
              {produtosFiltrados.map((l) => {
                const p = produtoPorId.get(l.produto)
                return (
                  <tr key={l.produto} className="border-t">
                    <td className="px-3 py-2 font-mono text-xs">{p?.sku ?? '—'}</td>
                    <td className="px-3 py-2">{p?.nome ?? 'Produto removido'}</td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">
                      {Object.entries(l.porCanal)
                        .map(
                          ([canal, v]) =>
                            `${nomeCanal(canal, canal.replace(/^nome:/, ''))}: ${v.unidades} un · ${brl(v.lucro)}`,
                        )
                        .join(' | ')}
                    </td>
                    <td className="px-3 py-2 text-right">{l.unidades}</td>
                    <td className="px-3 py-2 text-right font-medium">{brl(l.lucro)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card id="pendencias">
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Pendências (todas as datas)</CardTitle>
          <p className="text-xs text-muted-foreground">
            Vendas que ainda não têm lucro calculado. Ao resolver, as vendas passadas são
            recalculadas sozinhas.
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          <Tabs value={abaPendencia} onValueChange={(v) => setAbaPendencia(v as SituacaoPendente)}>
            <TabsList className="flex-wrap">
              {ORDEM_SITUACOES.map((s) => (
                <TabsTrigger key={s} value={s}>
                  {ROTULO_SITUACAO[s]} ({gruposPorSituacao.get(s)?.length ?? 0})
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <AjudaPendencia situacao={abaPendencia} />
          <div className="max-h-[420px] overflow-auto rounded-md border">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-muted text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">Canal</th>
                  <th className="px-3 py-2">
                    {abaPendencia === 'sem_vinculo' ? 'Código no canal' : 'Produto'}
                  </th>
                  <th className="px-3 py-2 text-right">Vendas</th>
                  <th className="px-3 py-2 text-right">Unidades</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {(gruposPorSituacao.get(abaPendencia) ?? []).length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-3 py-4 text-center text-xs text-muted-foreground">
                      Nada pendente aqui.
                    </td>
                  </tr>
                )}
                {(gruposPorSituacao.get(abaPendencia) ?? []).map((g) => {
                  const p = produtoPorId.get(g.produto)
                  return (
                    <tr key={g.chave} className="border-t">
                      <td className="px-3 py-2">{nomeCanal(g.canal, g.canalNome)}</td>
                      <td className="px-3 py-2">
                        {g.situacao === 'sem_vinculo' || g.situacao === 'canal_desconhecido' ? (
                          <span className="font-mono text-xs">{g.skuCanal}</span>
                        ) : (
                          <span>
                            <span className="font-mono text-xs">{p?.sku}</span> {p?.nome}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right">{g.vendas}</td>
                      <td className="px-3 py-2 text-right">{g.unidades}</td>
                      <td className="px-3 py-2 text-right">
                        {podeResolver && g.situacao === 'sem_vinculo' && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7"
                            onClick={() => setVinculando(g)}
                          >
                            Vincular
                          </Button>
                        )}
                        {podeResolver && g.situacao === 'escolher_modalidade' && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7"
                            onClick={() => setEscolhendo(g)}
                          >
                            Escolher
                          </Button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <VincularDialog
        pendencia={vinculando}
        produtos={produtos}
        nomeCanal={vinculando ? nomeCanal(vinculando.canal, vinculando.canalNome) : ''}
        onClose={() => setVinculando(null)}
        onFeito={async (msg) => {
          setVinculando(null)
          toast({ title: 'Código vinculado', description: msg })
          await carregar()
        }}
      />
      <ModalidadeDialog
        pendencia={escolhendo}
        produto={escolhendo ? produtoPorId.get(escolhendo.produto) : undefined}
        nomeCanal={escolhendo ? nomeCanal(escolhendo.canal, escolhendo.canalNome) : ''}
        onClose={() => setEscolhendo(null)}
        onFeito={async (msg) => {
          setEscolhendo(null)
          toast({ title: 'Modalidade em uso definida', description: msg })
          await carregar()
        }}
      />
      <ImportarVendasDialog
        open={importando}
        onClose={() => setImportando(false)}
        onFeito={async (msg) => {
          setImportando(false)
          toast({ title: 'Planilha importada', description: msg })
          await carregar()
        }}
      />
    </>
  )
}

function AjudaPendencia({ situacao }: { situacao: SituacaoPendente }) {
  const textos: Record<SituacaoPendente, React.ReactNode> = {
    sem_vinculo:
      'O código que o canal mandou ainda não aponta para um SKU do sistema. Vincule uma vez e as próximas vendas já chegam calculadas.',
    escolher_modalidade:
      'O produto tem mais de um preço aprovado neste canal. Escolha qual modalidade está em uso.',
    sem_preco: (
      <>
        O produto não tem preço aprovado neste canal. Aprove na{' '}
        <Link to="/precificacao/triagem" className="underline">
          Triagem
        </Link>{' '}
        — as vendas pendentes são recalculadas sozinhas ao aprovar.
      </>
    ),
    canal_desconhecido: (
      <>
        O nome do canal enviado não existe em{' '}
        <Link to="/precificacao/canais" className="underline">
          Canais &amp; Taxas
        </Link>
        . Cadastre ou ajuste o nome do canal igual ao enviado e clique em Recalcular pendências.
      </>
    ),
  }
  return <p className="text-xs text-muted-foreground">{textos[situacao]}</p>
}

function VincularDialog({
  pendencia,
  produtos,
  nomeCanal,
  onClose,
  onFeito,
}: {
  pendencia: Pendencia | null
  produtos: ProdutoLite[]
  nomeCanal: string
  onClose: () => void
  onFeito: (msg: string) => void
}) {
  const [busca, setBusca] = useState('')
  const [produto, setProduto] = useState('')
  const [todos, setTodos] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')

  useEffect(() => {
    if (pendencia) {
      setBusca('')
      setProduto('')
      setTodos(false)
      setErro('')
    }
  }, [pendencia])

  const termo = busca.trim().toLowerCase()
  const lista = (
    termo ? produtos.filter((p) => `${p.sku} ${p.nome}`.toLowerCase().includes(termo)) : produtos
  ).slice(0, 50)

  async function salvar() {
    if (!pendencia || !produto) return
    setSalvando(true)
    setErro('')
    try {
      const r = await vincularCodigo({
        sku_canal: pendencia.skuCanal,
        canal: pendencia.canal,
        produto,
        todos_canais: todos,
      })
      onFeito(`${r.resolvidas} de ${r.revisadas} vendas com lucro calculado.`)
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível vincular.')
    } finally {
      setSalvando(false)
    }
  }

  return (
    <Dialog open={!!pendencia} onOpenChange={(a) => !a && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Vincular código</DialogTitle>
          <DialogDescription>
            <span className="font-mono">{pendencia?.skuCanal}</span> ({nomeCanal}) → escolha o SKU
            do sistema.
          </DialogDescription>
        </DialogHeader>
        <Input
          placeholder="Buscar SKU ou nome…"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          autoFocus
        />
        <div className="max-h-64 overflow-auto rounded-md border">
          {lista.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setProduto(p.id)}
              className={`flex w-full items-center gap-2 border-b px-3 py-2 text-left text-sm last:border-b-0 hover:bg-muted ${
                produto === p.id ? 'bg-primary/10' : ''
              }`}
            >
              <span className="font-mono text-xs">{p.sku}</span>
              <span className="truncate text-muted-foreground">{p.nome}</span>
            </button>
          ))}
          {lista.length === 0 && (
            <p className="p-3 text-xs text-muted-foreground">Nenhum produto encontrado.</p>
          )}
        </div>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={todos} onCheckedChange={(v) => setTodos(v === true)} />
          Vale para todos os canais (o mesmo código significa o mesmo produto em todos)
        </label>
        {erro && (
          <p className="text-sm text-destructive" role="alert">
            {erro}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={salvando}>
            Cancelar
          </Button>
          <Button onClick={salvar} disabled={!produto || salvando}>
            {salvando ? 'Vinculando…' : 'Vincular'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ModalidadeDialog({
  pendencia,
  produto,
  nomeCanal,
  onClose,
  onFeito,
}: {
  pendencia: Pendencia | null
  produto?: ProdutoLite
  nomeCanal: string
  onClose: () => void
  onFeito: (msg: string) => void
}) {
  const [opcoes, setOpcoes] = useState<OpcaoModalidade[]>([])
  const [escolhida, setEscolhida] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')

  useEffect(() => {
    if (!pendencia) return
    setErro('')
    setEscolhida('')
    listarModalidadesAprovadas(pendencia.produto, pendencia.canal)
      .then((o) => {
        setOpcoes(o)
        setEscolhida(o.find((x) => x.em_uso)?.id ?? '')
      })
      .catch(() => setOpcoes([]))
  }, [pendencia])

  async function salvar() {
    if (!escolhida) return
    setSalvando(true)
    setErro('')
    try {
      const r = await marcarModalidadeEmUso(escolhida)
      onFeito(`${r.resolvidas} de ${r.revisadas} vendas com lucro calculado.`)
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível salvar.')
    } finally {
      setSalvando(false)
    }
  }

  return (
    <Dialog open={!!pendencia} onOpenChange={(a) => !a && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Modalidade em uso</DialogTitle>
          <DialogDescription>
            {produto?.sku} no canal {nomeCanal}: qual preço aprovado vale para as vendas?
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          {opcoes.map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={() => setEscolhida(o.id)}
              className={`flex w-full items-center justify-between rounded-md border px-3 py-2 text-left text-sm hover:bg-muted ${
                escolhida === o.id ? 'border-primary bg-primary/10' : ''
              }`}
            >
              <span>{o.modalidadeNome}</span>
              <span className="text-xs text-muted-foreground">
                preço {brl(o.preco_aprovado)} · lucro {brl(o.lucro)}
              </span>
            </button>
          ))}
          {opcoes.length === 0 && (
            <p className="text-xs text-muted-foreground">Nenhum preço aprovado encontrado.</p>
          )}
        </div>
        {erro && (
          <p className="text-sm text-destructive" role="alert">
            {erro}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={salvando}>
            Cancelar
          </Button>
          <Button onClick={salvar} disabled={!escolhida || salvando}>
            {salvando ? 'Salvando…' : 'Usar esta'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ImportarVendasDialog({
  open,
  onClose,
  onFeito,
}: {
  open: boolean
  onClose: () => void
  onFeito: (msg: string) => void
}) {
  const [vendas, setVendas] = useState<VendaPlanilha[]>([])
  const [ignoradas, setIgnoradas] = useState<number[]>([])
  const [arquivo, setArquivo] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [feitas, setFeitas] = useState(0)
  const [erro, setErro] = useState('')

  useEffect(() => {
    if (open) {
      setVendas([])
      setIgnoradas([])
      setArquivo('')
      setErro('')
      setFeitas(0)
    }
  }, [open])

  async function ler(ev: React.ChangeEvent<HTMLInputElement>) {
    const file = ev.target.files?.[0]
    if (!file) return
    setArquivo(file.name)
    setErro('')
    try {
      const XLSX = await import('xlsx')
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' })
      const ws = wb.Sheets[wb.SheetNames[0]]
      const r = lerVendasPlanilha(
        XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' }),
      )
      setVendas(r.vendas)
      setIgnoradas(r.ignoradas)
      if (r.vendas.length === 0)
        setErro(
          'Nenhuma venda válida encontrada. Colunas: Data da venda | Canal | Nº do pedido | SKU | Quantidade.',
        )
    } catch {
      setErro('Não foi possível ler a planilha.')
    }
  }

  async function importar() {
    setEnviando(true)
    setErro('')
    try {
      const r = await importarVendasPlanilha(vendas, setFeitas)
      onFeito(`${r.novas} novas, ${r.repetidas} já existiam, ${r.pendentes} com pendência.`)
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Falha na importação.')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(a) => !a && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Importar vendas por planilha</DialogTitle>
          <DialogDescription>
            Alternativa para um dia em que a rotina do Bling não enviou. Colunas: Data da venda |
            Canal | Nº do pedido | SKU | Quantidade. Vendas que já existem são ignoradas.
          </DialogDescription>
        </DialogHeader>
        <Input type="file" accept=".xlsx,.xls,.csv" onChange={ler} />
        {arquivo && vendas.length > 0 && (
          <p className="text-sm">
            {vendas.length} vendas prontas para importar
            {ignoradas.length > 0 &&
              ` · linhas ignoradas (dados incompletos): ${ignoradas.slice(0, 10).join(', ')}${ignoradas.length > 10 ? '…' : ''}`}
          </p>
        )}
        {erro && (
          <p className="text-sm text-destructive" role="alert">
            {erro}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={enviando}>
            Cancelar
          </Button>
          <Button onClick={importar} disabled={vendas.length === 0 || enviando}>
            {enviando ? `Importando ${feitas} de ${vendas.length}…` : 'Importar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
