import { useCallback, useEffect, useMemo, useState } from 'react'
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
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import {
  conferirVinculos,
  listarVinculosFeitos,
  type ProdutoVinculo,
  type VinculoFeito,
} from '@/lib/vinculosLista'
import {
  desvincularCodigo,
  listarProdutosComVinculos,
  vincularLista,
  type CanalLite,
} from '@/services/lucroVendas'

/**
 * Vincular vários códigos dos canais de uma vez. Nada vem marcado: a pessoa
 * confere cada linha e só o que ela marcar é gravado.
 */
const campo = 'h-9 rounded-md border bg-background px-2 text-sm'

export function VinculosListaDialog({
  open,
  canais,
  onClose,
  onMudou,
}: {
  open: boolean
  canais: CanalLite[]
  onClose: () => void
  onMudou: (titulo: string, msg: string) => void
}) {
  const [aba, setAba] = useState('novos')
  const [produtos, setProdutos] = useState<ProdutoVinculo[]>([])
  const [texto, setTexto] = useState('')
  const [destino, setDestino] = useState('todos')
  const [padrao, setPadrao] = useState('')
  const [conferindo, setConferindo] = useState(false)
  const [marcados, setMarcados] = useState<Set<string>>(new Set())
  const [busca, setBusca] = useState('')
  const [desfazer, setDesfazer] = useState<VinculoFeito | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState('')

  const carregar = useCallback(async () => {
    try {
      setProdutos(await listarProdutosComVinculos())
    } catch {
      setErro('Não foi possível carregar os produtos. Feche e abra de novo.')
    }
  }, [])

  useEffect(() => {
    if (!open) return
    setAba('novos')
    setTexto('')
    setPadrao('')
    setDestino('todos')
    setConferindo(false)
    setMarcados(new Set())
    setBusca('')
    setDesfazer(null)
    setErro('')
    carregar()
  }, [open, carregar])

  const linhas = useMemo(
    () => (conferindo ? conferirVinculos(texto, produtos, destino, padrao) : []),
    [conferindo, texto, produtos, destino, padrao],
  )
  const prontas = linhas.filter((l) => l.estado === 'pronto')
  const escolhidas = prontas.filter((l) => marcados.has(l.chave))
  const feitos = useMemo(() => listarVinculosFeitos(produtos), [produtos])
  const termo = busca.trim().toLowerCase()
  const feitosFiltrados = feitos.filter((v) => `${v.codigo} ${v.sku}`.toLowerCase().includes(termo))
  const produtoPorId = useMemo(() => new Map(produtos.map((p) => [p.id, p])), [produtos])
  const nomeCanal = (id: string) =>
    id === 'todos' ? 'Todos' : (canais.find((c) => c.id === id)?.nome ?? id)

  function alternar(chave: string) {
    setMarcados((m) => {
      const n = new Set(m)
      if (n.has(chave)) n.delete(chave)
      else n.add(chave)
      return n
    })
  }

  async function executar(acao: () => Promise<void>) {
    setOcupado(true)
    setErro('')
    try {
      await acao()
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível concluir.')
    } finally {
      setOcupado(false)
    }
  }

  const confirmar = () =>
    executar(async () => {
      const r = await vincularLista({
        canal: destino === 'todos' ? '' : destino,
        todos_canais: destino === 'todos',
        itens: escolhidas.map((l) => ({ sku_canal: l.codigo, produto: l.produto })),
      })
      await carregar()
      setMarcados(new Set())
      onMudou(
        `${r.novos} código(s) vinculado(s)`,
        `${r.vendas_com_lucro} venda(s) pendente(s) ganharam lucro calculado.`,
      )
    })

  const confirmarDesfazer = () =>
    executar(async () => {
      if (!desfazer) return
      await desvincularCodigo({
        produto: desfazer.produto,
        sku_canal: desfazer.codigo,
        canal: desfazer.canal,
      })
      const codigo = desfazer.codigo
      setDesfazer(null)
      await carregar()
      onMudou('Vínculo desfeito', `${codigo} não aponta mais para nenhum produto.`)
    })

  return (
    <Dialog open={open} onOpenChange={(a) => !a && !ocupado && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-auto">
        <DialogHeader>
          <DialogTitle>Vincular códigos dos canais</DialogTitle>
          <DialogDescription>
            Nada é vinculado sozinho: só vale o que você marcar e confirmar.
          </DialogDescription>
        </DialogHeader>
        <Tabs value={aba} onValueChange={setAba}>
          <TabsList>
            <TabsTrigger value="novos">Nova lista</TabsTrigger>
            <TabsTrigger value="feitos">Já vinculados ({feitos.length})</TabsTrigger>
          </TabsList>
        </Tabs>

        {aba === 'novos' && !conferindo && (
          <div className="space-y-3">
            <Textarea
              rows={8}
              aria-label="Lista de códigos"
              className="font-mono text-xs"
              placeholder={'Cole do Excel: código no canal e SKU do GKza\nB122\tLIVRE-BLEVE-Q01'}
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
            />
            <div className="flex flex-wrap gap-3">
              <label className="flex flex-1 flex-col gap-1 text-xs text-muted-foreground">
                SKU para os códigos colados sem SKU
                <select
                  className={campo}
                  value={padrao}
                  onChange={(e) => setPadrao(e.target.value)}
                >
                  <option value="">Nenhum</option>
                  {produtos.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.sku} · {p.nome}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                Vale para
                <select
                  className={campo}
                  value={destino}
                  onChange={(e) => setDestino(e.target.value)}
                >
                  <option value="todos">Todos os canais</option>
                  {canais.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nome}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
        )}

        {aba === 'novos' && conferindo && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>
                {prontas.length} para conferir ·{' '}
                {linhas.filter((l) => l.estado === 'problema').length} com problema ·{' '}
                {linhas.filter((l) => l.estado === 'ja_vinculado').length} já vinculados
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={prontas.length === 0}
                onClick={() =>
                  setMarcados(
                    escolhidas.length === prontas.length
                      ? new Set()
                      : new Set(prontas.map((l) => l.chave)),
                  )
                }
              >
                {prontas.length > 0 && escolhidas.length === prontas.length
                  ? 'Desmarcar todos'
                  : 'Marcar todos'}
              </Button>
            </div>
            <div className="max-h-[48vh] overflow-auto rounded-md border">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-muted text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="w-10 px-3 py-2" />
                    <th className="px-3 py-2">Código no canal</th>
                    <th className="px-3 py-2">SKU do GKza</th>
                  </tr>
                </thead>
                <tbody>
                  {linhas.map((l) => (
                    <tr key={l.chave} className="border-t">
                      <td className="px-3 py-1.5">
                        {l.estado === 'pronto' && (
                          <Checkbox
                            aria-label={`Confirmar ${l.codigo}`}
                            checked={marcados.has(l.chave)}
                            onCheckedChange={() => alternar(l.chave)}
                          />
                        )}
                      </td>
                      <td className="px-3 py-1.5 font-mono text-xs">{l.codigo}</td>
                      <td className="px-3 py-1.5 text-xs">
                        <span className="font-mono">
                          {produtoPorId.get(l.produto)?.sku ?? l.skuInformado}
                        </span>{' '}
                        <span
                          className={
                            l.estado === 'problema' ? 'text-destructive' : 'text-muted-foreground'
                          }
                        >
                          {l.aviso || produtoPorId.get(l.produto)?.nome}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {linhas.length === 0 && (
                    <tr>
                      <td colSpan={3} className="px-3 py-4 text-center text-xs">
                        Nenhum código na lista.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {aba === 'feitos' && (
          <div className="space-y-2">
            <Input
              placeholder="Buscar código ou SKU…"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
            />
            {desfazer && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
                <span>
                  Desfazer <b className="font-mono">{desfazer.codigo}</b> → {desfazer.sku}? As
                  vendas já calculadas não mudam.
                </span>
                <span className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => setDesfazer(null)}>
                    Não
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={ocupado}
                    onClick={confirmarDesfazer}
                  >
                    Sim, desfazer
                  </Button>
                </span>
              </div>
            )}
            <div className="max-h-[48vh] overflow-auto rounded-md border">
              <table className="w-full text-sm">
                <tbody>
                  {feitosFiltrados.map((v) => (
                    <tr
                      key={`${v.produto}|${v.canal}|${v.codigo}`}
                      className="border-t first:border-t-0"
                    >
                      <td className="px-3 py-1.5 font-mono text-xs">{v.codigo}</td>
                      <td className="px-3 py-1.5 font-mono text-xs">{v.sku}</td>
                      <td className="px-3 py-1.5 text-xs text-muted-foreground">
                        {nomeCanal(v.canal)}
                      </td>
                      <td className="px-3 py-1.5 text-right">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7"
                          onClick={() => setDesfazer(v)}
                        >
                          Desfazer
                        </Button>
                      </td>
                    </tr>
                  ))}
                  {feitosFiltrados.length === 0 && (
                    <tr>
                      <td className="px-3 py-4 text-center text-xs text-muted-foreground">
                        Nenhum vínculo.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {erro && (
          <p className="text-sm text-destructive" role="alert">
            {erro}
          </p>
        )}
        <DialogFooter>
          {aba === 'novos' && conferindo ? (
            <>
              <Button
                variant="outline"
                disabled={ocupado}
                onClick={() => {
                  setConferindo(false)
                  setMarcados(new Set())
                  setErro('')
                }}
              >
                Voltar
              </Button>
              <Button disabled={ocupado || escolhidas.length === 0} onClick={confirmar}>
                {ocupado ? 'Vinculando…' : `Confirmar ${escolhidas.length} vínculo(s)`}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" disabled={ocupado} onClick={onClose}>
                Fechar
              </Button>
              {aba === 'novos' && (
                <Button
                  disabled={!texto.trim() || produtos.length === 0}
                  onClick={() => setConferindo(true)}
                >
                  Conferir
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
