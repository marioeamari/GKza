import { useCallback, useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  excluirProdutos,
  previaExclusaoProduto,
  type ExclusaoResultado,
  type PreviaExclusao,
} from '@/services/produtosExcluir'
import { useToast } from '@/hooks/use-toast'

interface TriagemExcluirProdutoDialogProps {
  /** Produto alvo (id de prec_produtos); null = diálogo fechado. */
  produto: { id: string; sku: string; nome: string } | null
  onClose: () => void
  /** Chamado após exclusão bem-sucedida (recebe kits_alterados da resposta). */
  onExcluido: (resultado: ExclusaoResultado) => void
}

/**
 * Confirmação da exclusão completa de produto (ETAPA 3 — Parte 2).
 *
 * Regras gravadas:
 * - a prévia (cenários / kits / orçamentos afetados) só carrega QUANDO O
 *   DIÁLOGO ABRE (GET /backend/v1/produtos/excluir/previa?id=...) — nada de
 *   dados do modal vivendo fora do ciclo de abertura;
 * - o botão final só habilita com o SKU do produto digitado exatamente;
 * - se a resposta trouxer kits_alterados, a lista aparece para revisão;
 * - se trouxer erros, cada id excluído com falha vira mensagem própria.
 */
export function TriagemExcluirProdutoDialog({
  produto,
  onClose,
  onExcluido,
}: TriagemExcluirProdutoDialogProps) {
  const { toast } = useToast()
  const [previa, setPrevia] = useState<PreviaExclusao | null>(null)
  const [carregandoPrevia, setCarregandoPrevia] = useState(false)
  const [erroPrevia, setErroPrevia] = useState('')
  const [skuDigitado, setSkuDigitado] = useState('')
  const [executando, setExecutando] = useState(false)
  const [resultado, setResultado] = useState<ExclusaoResultado | null>(null)
  const [erroExecucao, setErroExecucao] = useState('')

  const aberto = !!produto

  // Prévia só quando abre (regra do pedido: "a prévia só carrega quando o
  // diálogo abre"); reset completo ao fechar — nada de estado velho.
  useEffect(() => {
    if (!produto) return
    let vivo = true
    setPrevia(null)
    setErroPrevia('')
    setSkuDigitado('')
    setResultado(null)
    setErroExecucao('')
    setCarregandoPrevia(true)
    previaExclusaoProduto(produto.id)
      .then((p) => {
        if (vivo) setPrevia(p)
      })
      .catch((e: Error) => {
        if (vivo) setErroPrevia(e.message || 'Falha ao carregar a prévia.')
      })
      .finally(() => {
        if (vivo) setCarregandoPrevia(false)
      })
    return () => {
      vivo = false
    }
  }, [produto])

  const skuNormalizado = (produto?.sku || '').trim().toLowerCase()
  const skuOk =
    !!produto && skuDigitado.trim().toLowerCase() === skuNormalizado && skuNormalizado !== ''

  const executar = useCallback(async () => {
    if (!produto || !skuOk || executando) return
    setExecutando(true)
    setErroExecucao('')
    try {
      const r = await excluirProdutos([produto.id])
      setResultado(r)
      if (r.erros && r.erros.length > 0) {
        // falhou para este id — não é sucesso, mostra mensagem por id
        setErroExecucao(r.erros.map((e) => `${e.id}: ${e.mensagem}`).join(' · '))
      } else {
        onExcluido(r)
      }
    } catch (e) {
      setErroExecucao((e as Error).message || 'Falha ao excluir o produto.')
    } finally {
      setExecutando(false)
    }
  }, [produto, skuOk, executando, onExcluido])

  // toast de erro fora do corpo do diálogo (não some com o fechamento)
  useEffect(() => {
    if (erroExecucao && aberto) {
      toast({ title: 'Erro na exclusão', description: erroExecucao, variant: 'destructive' })
    }
  }, [erroExecucao, aberto, toast])

  return (
    <Dialog
      open={aberto}
      onOpenChange={(abriu) => {
        if (!abriu) onClose()
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Excluir produto</DialogTitle>
          <DialogDescription>
            Exclusão definitiva com backup no servidor. Digite o SKU para liberar o botão.
          </DialogDescription>
        </DialogHeader>

        {produto && (
          <div className="space-y-3">
            <div className="rounded-lg border bg-muted/40 px-3 py-2 text-sm">
              <p className="font-semibold">{produto.nome}</p>
              <p className="text-xs text-muted-foreground">SKU: {produto.sku || '—'}</p>
            </div>

            {/* Prévia de impacto — carregada na abertura do diálogo */}
            {carregandoPrevia && (
              <p className="text-sm text-muted-foreground" role="status">
                Carregando prévia de impacto…
              </p>
            )}
            {erroPrevia && (
              <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
                {erroPrevia}
              </p>
            )}
            {previa && (
              <div
                className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
                role="status"
              >
                <p className="font-semibold">Serão afetados:</p>
                <ul className="mt-1 list-disc pl-5">
                  <li>
                    {previa.cenarios} cenário{previa.cenarios === 1 ? '' : 's'} de preço
                  </li>
                  <li>
                    {previa.kits_pai} kit{previa.kits_pai === 1 ? '' : 's'} em que este produto é o
                    produto principal
                  </li>
                  <li>
                    {previa.kits_como_item} kit{previa.kits_como_item === 1 ? '' : 's'} em que ele
                    aparece como item de composição
                  </li>
                  <li>
                    {previa.orcamentos} orçamento{previa.orcamentos === 1 ? '' : 's'}
                  </li>
                </ul>
              </div>
            )}

            {/* Pós-sucesso: lista de kits alterados para revisão */}
            {resultado && resultado.kits_alterados.length > 0 && (
              <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">
                <p className="font-semibold">Kits alterados — revise:</p>
                <ul className="mt-1 list-disc pl-5">
                  {resultado.kits_alterados.map((k) => (
                    <li key={k.id}>{k.nome}</li>
                  ))}
                </ul>
              </div>
            )}

            {!resultado && (
              <div className="space-y-1.5">
                <Label htmlFor="sku-confirmacao-exclusao">Digite o SKU do produto</Label>
                <Input
                  id="sku-confirmacao-exclusao"
                  value={skuDigitado}
                  onChange={(e) => setSkuDigitado(e.target.value)}
                  autoComplete="off"
                  placeholder={produto.sku ? `ex.: ${produto.sku}` : 'SKU do produto'}
                  aria-describedby="sku-confirmacao-erro"
                />
                {!skuOk && skuDigitado.trim() !== '' && (
                  <p id="sku-confirmacao-erro" className="text-xs text-red-600">
                    O SKU digitado não confere com o do produto.
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          {resultado ? (
            <Button type="button" onClick={onClose}>
              Fechar
            </Button>
          ) : (
            <>
              <Button type="button" variant="outline" onClick={onClose} disabled={executando}>
                Cancelar
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => void executar()}
                disabled={!skuOk || executando || carregandoPrevia || !!erroPrevia}
              >
                {executando ? 'Excluindo…' : 'Excluir definitivamente'}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
