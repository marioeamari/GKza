import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { MoneyInput } from '@/components/MoneyInput'
import { Button } from '@/components/ui/button'
import {
  categoriaSugerida,
  contasParaReceber,
  type ReceitaForm,
  type TipoOrigem,
} from '@/lib/receitas'
import { antesDoSaldo } from '@/lib/faturas'
import { formatDate } from '@/lib/format'
import type { Categoria, Conta } from '@/types/domain'

const TIPOS: { id: TipoOrigem; label: string }[] = [
  { id: 'canal', label: 'Saque de canal' },
  { id: 'cliente', label: 'Cliente' },
  { id: 'outro', label: 'Outro' },
]
const CLASSE_SELECT =
  'h-11 w-full rounded-md border border-input bg-background px-3 text-base sm:h-10 sm:text-sm'

/** Campos da receita, iguais no celular e no computador. */
export function ReceitaCampos({
  form,
  onChange,
  contas,
  categorias,
  canais,
  arquivo,
  onArquivo,
}: {
  form: ReceitaForm
  onChange: (form: ReceitaForm) => void
  contas: Conta[]
  categorias: Categoria[]
  canais: string[]
  arquivo: File | null
  onArquivo?: (arquivo: File | null) => void
}) {
  const mudar = (p: Partial<ReceitaForm>) => onChange({ ...form, ...p })
  const opcoesConta = contasParaReceber(contas)
  const contaAtual = contas.find((c) => c.id === form.conta)
  if (contaAtual && !opcoesConta.includes(contaAtual)) opcoesConta.push(contaAtual)
  // Um canal antigo, fora do cadastro, continua aparecendo ao editar
  const opcoesCanal =
    form.tipoOrigem === 'canal' && form.origem && !canais.includes(form.origem)
      ? [...canais, form.origem]
      : canais

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="receita-valor">Quanto entrou</Label>
        <MoneyInput id="receita-valor" value={form.valor} onChange={(valor) => mudar({ valor })} />
      </div>

      <div className="space-y-1.5">
        <Label>De onde veio</Label>
        <div className="grid grid-cols-3 gap-2">
          {TIPOS.map((t) => (
            <Button
              key={t.id}
              type="button"
              variant={form.tipoOrigem === t.id ? 'default' : 'outline'}
              aria-pressed={form.tipoOrigem === t.id}
              className="h-11 px-2 text-xs font-bold sm:h-10"
              onClick={() =>
                form.tipoOrigem !== t.id &&
                mudar({
                  tipoOrigem: t.id,
                  origem: '',
                  categoria: categoriaSugerida(t.id, categorias),
                })
              }
            >
              {t.label}
            </Button>
          ))}
        </div>
        {form.tipoOrigem === 'canal' ? (
          <div className="flex flex-wrap gap-2 pt-1">
            {opcoesCanal.map((nome) => (
              <button
                key={nome}
                type="button"
                aria-pressed={form.origem === nome}
                onClick={() => mudar({ origem: nome })}
                className={`min-h-10 rounded-full border px-3.5 text-sm font-semibold ${
                  form.origem === nome
                    ? 'border-success bg-success text-white'
                    : 'border-border bg-white text-foreground'
                }`}
              >
                {nome}
              </button>
            ))}
          </div>
        ) : (
          <Input
            aria-label={form.tipoOrigem === 'cliente' ? 'Nome do cliente' : 'Descrição'}
            className="h-11 text-base sm:h-10 sm:text-sm"
            maxLength={120}
            value={form.origem}
            onChange={(e) => mudar({ origem: e.target.value })}
            placeholder={
              form.tipoOrigem === 'cliente' ? 'Nome do cliente (opcional)' : 'Ex.: venda de máquina'
            }
          />
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="receita-conta">Entrou em qual conta</Label>
          <select
            id="receita-conta"
            className={CLASSE_SELECT}
            value={form.conta}
            onChange={(e) => mudar({ conta: e.target.value })}
          >
            <option value="">Escolha a conta</option>
            {opcoesConta.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="receita-data">Quando entrou</Label>
          <Input
            id="receita-data"
            type="date"
            className="h-11 text-base sm:h-10 sm:text-sm"
            value={form.data}
            onChange={(e) => mudar({ data: e.target.value })}
          />
        </div>
        {antesDoSaldo(contaAtual, form.data) && (
          <p className="rounded-lg bg-amber-50 p-2.5 text-xs text-amber-900 sm:col-span-2">
            Data anterior ao início do saldo desta conta ({formatDate(contaAtual?.saldo_desde)}):
            fica no histórico, mas não muda o saldo.
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="receita-categoria">Categoria</Label>
        <select
          id="receita-categoria"
          className={CLASSE_SELECT}
          value={form.categoria}
          onChange={(e) => mudar({ categoria: e.target.value })}
        >
          <option value="">Escolha a categoria</option>
          {categorias
            .filter((c) => c.tipo === 'receita')
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
              </option>
            ))}
        </select>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="receita-obs">Observação (opcional)</Label>
        <Input
          id="receita-obs"
          className="h-11 text-base sm:h-10 sm:text-sm"
          maxLength={500}
          value={form.observacoes}
          onChange={(e) => mudar({ observacoes: e.target.value })}
        />
      </div>

      {onArquivo && (
        <div className="space-y-1.5">
          <Label htmlFor="receita-anexo">Comprovante (opcional)</Label>
          <Input
            id="receita-anexo"
            type="file"
            accept="image/*,application/pdf"
            className="h-11 pt-2.5 text-sm sm:h-10 sm:pt-2"
            onChange={(e) => onArquivo(e.target.files?.[0] || null)}
          />
          {arquivo && <p className="text-xs text-muted-foreground">Anexo: {arquivo.name}</p>}
        </div>
      )}
    </div>
  )
}
