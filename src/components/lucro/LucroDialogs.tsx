import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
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
import { lerVendasPlanilha, type Pendencia, type VendaPlanilha } from '@/lib/lucroVendas'
import {
  importarVendasPlanilha,
  listarModalidadesAprovadas,
  marcarModalidadeEmUso,
  vincularCodigo,
  type OpcaoModalidade,
  type ProdutoLite,
} from '@/services/lucroVendas'

/**
 * Diálogos da tela Lucro por Canais (ETAPA 6): vincular código do canal a um
 * SKU do sistema, escolher a modalidade em uso e importar vendas por planilha.
 */

const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export function VincularDialog({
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

export function ModalidadeDialog({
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

export function ImportarVendasDialog({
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
