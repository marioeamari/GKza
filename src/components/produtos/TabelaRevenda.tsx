import { Edit, Plus, Trash2, Truck } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { formatCurrency } from '@/lib/format'
import type { ProdutoBaseRecord } from '@/types/domain'

interface Props {
  carregando: boolean
  itens: ProdutoBaseRecord[]
  /** SKUs de venda que usam cada item comprado. */
  skusPorBase: Map<string, string[]>
  onCriarSku: (item: ProdutoBaseRecord) => void
  onEditar: (item: ProdutoBaseRecord) => void
  onExcluir: (id: string, e: React.MouseEvent) => void
}

/** Produtos comprados prontos: o que se paga e com quais SKUs se vende. */
export function TabelaRevenda({
  carregando,
  itens,
  skusPorBase,
  onCriarSku,
  onEditar,
  onExcluir,
}: Props) {
  if (carregando) {
    return <div className="py-12 text-center text-muted-foreground">Carregando…</div>
  }
  if (itens.length === 0) {
    return (
      <Card className="border-dashed p-8 text-center">
        <Truck className="mx-auto mb-2 h-10 w-10 text-muted-foreground/50" aria-hidden="true" />
        <p className="text-sm font-medium">Nenhum produto de revenda encontrado.</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Aqui ficam os produtos que você compra prontos do fornecedor.
        </p>
      </Card>
    )
  }
  return (
    <div className="overflow-x-auto rounded-lg border bg-white shadow-sm">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="border-b bg-neutral-50 text-xs text-neutral-600">
          <tr>
            <th className="px-4 py-3 font-semibold">Produto comprado</th>
            <th className="px-3 py-3 font-semibold">Fornecedor</th>
            <th className="px-3 py-3 text-right font-semibold">Custo</th>
            <th className="px-3 py-3 font-semibold">SKU de venda</th>
            <th className="px-4 py-3" />
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {itens.map((b) => {
            const skus = skusPorBase.get(b.id) ?? []
            return (
              <tr key={b.id} className="align-top">
                <td className="px-4 py-3 font-semibold">{b.nome}</td>
                <td className="px-3 py-3">
                  {b.expand?.fornecedor?.nome_fantasia || b.expand?.fornecedor?.razao_social || '—'}
                </td>
                <td className="whitespace-nowrap px-3 py-3 text-right font-semibold">
                  {formatCurrency(Number(b.custo_unitario) || 0)}
                </td>
                <td className="px-3 py-3">
                  {skus.length === 0 && (
                    <p className="mb-1 text-xs text-muted-foreground">
                      Nenhum: não aparece na Triagem
                    </p>
                  )}
                  {skus.map((s) => (
                    <span key={s} className="block font-mono text-xs">
                      {s}
                    </span>
                  ))}
                  <Button
                    variant={skus.length === 0 ? 'outline' : 'ghost'}
                    size="sm"
                    className={`h-7 text-xs ${skus.length === 0 ? 'px-2' : '-ml-2 px-2'}`}
                    onClick={() => onCriarSku(b)}
                  >
                    <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                    {skus.length === 0 ? 'Criar SKU de venda' : 'Outro SKU'}
                  </Button>
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-right">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    onClick={() => onEditar(b)}
                    aria-label={`Editar compra de ${b.nome}`}
                    title="Editar fornecedor e custo"
                  >
                    <Edit className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-red-600 hover:bg-red-50"
                    onClick={(e) => onExcluir(b.id, e)}
                    aria-label={`Excluir ${b.nome}`}
                    title="Excluir"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
