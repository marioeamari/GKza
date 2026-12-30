import { useId } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

/** Campo numérico que aceita vazio (vazio = ainda não informado, diferente de zero). */
export function CampoNumero({
  rotulo,
  valor,
  onChange,
  placeholder,
  className,
}: {
  rotulo: string
  valor: number | null
  onChange: (v: number | null) => void
  placeholder?: string
  className?: string
}) {
  const id = useId()
  return (
    <div className={className}>
      <Label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {rotulo}
      </Label>
      <Input
        id={id}
        type="number"
        inputMode="decimal"
        min="0"
        step="any"
        placeholder={placeholder}
        value={valor ?? ''}
        onChange={(e) => {
          const n = e.target.value === '' ? null : Number(e.target.value)
          onChange(n !== null && Number.isFinite(n) && n >= 0 ? n : null)
        }}
        className="h-9 text-sm"
      />
    </div>
  )
}
