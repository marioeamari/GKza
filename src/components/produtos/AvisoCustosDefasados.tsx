import { useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/hooks/use-toast'
import { formatCurrency } from '@/lib/format'
import {
  atualizarCustosDefasados,
  listarCustosDefasados,
  type ProdutoDefasado,
} from '@/services/custoUnico'

/** Faixa que só aparece quando há produto com custo diferente do item de base. */
export function AvisoCustosDefasados({ onAtualizado }: { onAtualizado: () => void }) {
  const { user } = useAuth()
  const { toast } = useToast()
  const [produtos, setProdutos] = useState<ProdutoDefasado[]>([])
  const [aberto, setAberto] = useState(false)
  const [gravando, setGravando] = useState(false)
  const pode = user?.role === 'admin' || user?.role === 'gestor'

  useEffect(() => {
    if (!pode) return
    listarCustosDefasados()
      .then(setProdutos)
      .catch(() => setProdutos([]))
  }, [pode])

  if (produtos.length === 0) return null
  const precos = produtos.reduce((s, p) => s + p.precos, 0)

  async function atualizar() {
    setGravando(true)
    try {
      const feitos = await atualizarCustosDefasados()
      setProdutos([])
      setAberto(false)
      toast({ title: `Custo atualizado em ${feitos.length} produto(s).` })
      onAtualizado()
    } catch (err) {
      toast({
        title: 'Não foi possível atualizar os custos',
        description: err instanceof Error ? err.message : undefined,
        variant: 'destructive',
      })
    } finally {
      setGravando(false)
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <span className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          {produtos.length} produto(s) com custo diferente do cadastro atual.
        </span>
        <Button size="sm" variant="outline" onClick={() => setAberto(true)}>
          Ver e atualizar
        </Button>
      </div>
      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Atualizar custos</DialogTitle>
            <DialogDescription>
              O custo passa a ser o do cadastro de Produtos Base / Insumos. Vendas e produções já
              registradas não mudam.
              {precos > 0 && ` ${precos} preço(s) aprovado(s) vão pedir nova aprovação.`}
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[50dvh] overflow-y-auto rounded-md border">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-muted text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">Produto</th>
                  <th className="px-3 py-2 text-right">Hoje</th>
                  <th className="px-3 py-2 text-right">Vai para</th>
                </tr>
              </thead>
              <tbody>
                {produtos.map((p) => (
                  <tr key={p.sku} className="border-t">
                    <td className="px-3 py-2">
                      <span className="block font-mono text-xs text-muted-foreground">{p.sku}</span>
                      {p.nome}
                    </td>
                    <td className="px-3 py-2 text-right">{formatCurrency(p.antes)}</td>
                    <td className="px-3 py-2 text-right font-semibold">
                      {formatCurrency(p.depois)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAberto(false)} disabled={gravando}>
              Cancelar
            </Button>
            <Button onClick={() => void atualizar()} disabled={gravando}>
              {gravando ? 'Atualizando…' : 'Atualizar custos'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
