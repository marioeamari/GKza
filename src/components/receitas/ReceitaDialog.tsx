import { useEffect, useState } from 'react'
import { LoaderCircle } from 'lucide-react'

import { ReceitaCampos } from '@/components/receitas/ReceitaCampos'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useToast } from '@/hooks/use-toast'
import { apiMessage } from '@/lib/api-error'
import { formatCurrency, formatDate, getLocalDateStr } from '@/lib/format'
import {
  categoriaSugerida,
  formDoRegistro,
  receitaVazia,
  validarReceita,
  type ReceitaForm,
} from '@/lib/receitas'
import { receitasService } from '@/services/receitas'
import type { Categoria, Conta, Lancamento, TelegramRegistroPendente } from '@/types/domain'

export type AlvoReceita =
  | { modo: 'nova'; conta?: string }
  | { modo: 'editar'; registro: Lancamento }
  | { modo: 'conferir'; registro: TelegramRegistroPendente }

/** Nova receita, correção de uma lançada ou conferência de uma vinda do celular. */
export function ReceitaDialog({
  alvo,
  onFechar,
  onSalvo,
  contas,
  categorias,
  canais,
}: {
  alvo: AlvoReceita | null
  onFechar: () => void
  onSalvo: () => void
  contas: Conta[]
  categorias: Categoria[]
  canais: string[]
}) {
  const { toast } = useToast()
  const [form, setForm] = useState<ReceitaForm>(() => receitaVazia(getLocalDateStr()))
  const [arquivo, setArquivo] = useState<File | null>(null)
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  /** Receitas iguais já lançadas: o segundo clique confirma mesmo assim. */
  const [repetidas, setRepetidas] = useState<Lancamento[]>([])

  useEffect(() => {
    if (!alvo) return
    setErro('')
    setArquivo(null)
    setRepetidas([])
    if (alvo.modo === 'nova') {
      setForm({
        ...receitaVazia(getLocalDateStr(), alvo.conta),
        categoria: categoriaSugerida('canal', categorias),
      })
    } else {
      const f = formDoRegistro(alvo.registro)
      setForm({ ...f, categoria: f.categoria || categoriaSugerida(f.tipoOrigem, categorias) })
    }
    // Só ao abrir: recarregar cadastros não pode apagar o que está sendo digitado
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alvo])

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!alvo || salvando) return
    const problema = validarReceita(form)
    setErro(problema || '')
    if (problema) return
    setSalvando(true)
    try {
      if (repetidas.length === 0) {
        const iguais = await receitasService.parecidas(
          form,
          alvo.modo === 'editar' ? alvo.registro.id : '',
        )
        if (iguais.length > 0) {
          setRepetidas(iguais)
          return
        }
      }
      if (alvo.modo === 'conferir') await receitasService.confirmar(alvo.registro.id, form)
      else
        await receitasService.salvar(
          form,
          alvo.modo === 'editar' ? alvo.registro.id : undefined,
          arquivo,
        )
      toast({
        title: alvo.modo === 'editar' ? 'Receita corrigida' : 'Receita lançada',
        description: `${formatCurrency(form.valor)} no saldo de ${contas.find((c) => c.id === form.conta)?.nome || 'conta'}.`,
      })
      onSalvo()
      onFechar()
    } catch (err) {
      setErro(apiMessage(err))
    } finally {
      setSalvando(false)
    }
  }

  const mudar = (f: ReceitaForm) => {
    setForm(f)
    setRepetidas([])
  }

  return (
    <Dialog open={!!alvo} onOpenChange={(aberto) => !aberto && !salvando && onFechar()}>
      <DialogContent className="max-h-[92vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {alvo?.modo === 'conferir'
              ? 'Conferir receita'
              : alvo?.modo === 'editar'
                ? 'Corrigir receita'
                : 'Nova receita'}
          </DialogTitle>
          <DialogDescription>
            {alvo?.modo === 'conferir'
              ? 'Ao confirmar, o valor entra no saldo da conta.'
              : 'O valor entra no saldo da conta assim que você salvar.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={salvar} className="space-y-4">
          <ReceitaCampos
            form={form}
            onChange={mudar}
            contas={contas}
            categorias={categorias}
            canais={canais}
            arquivo={arquivo}
            onArquivo={alvo?.modo === 'conferir' ? undefined : setArquivo}
          />
          {repetidas.length > 0 && (
            <div
              role="alert"
              className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900"
            >
              <p className="font-bold">Já existe uma receita igual nesta conta:</p>
              {repetidas.map((r) => (
                <p key={r.id}>
                  {r.descricao} · {formatCurrency(r.valor)} · {formatDate(r.data)}
                </p>
              ))}
              <p className="mt-1">Se for outra entrada de mesmo valor, confirme de novo.</p>
            </div>
          )}
          {erro && (
            <p role="alert" className="field-error rounded-lg bg-destructive/10 p-2.5">
              {erro}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onFechar} disabled={salvando}>
              Cancelar
            </Button>
            <Button type="submit" disabled={salvando}>
              {salvando && <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />}
              {repetidas.length > 0
                ? 'Lançar mesmo assim'
                : alvo?.modo === 'conferir'
                  ? 'Confirmar receita'
                  : 'Salvar receita'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
