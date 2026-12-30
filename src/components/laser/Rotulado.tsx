import { useId, type ReactNode } from 'react'
import { Label } from '@/components/ui/label'

/** Rótulo acima do campo, no mesmo alinhamento do CampoNumero. */
export function Rotulado({
  rotulo,
  children,
}: {
  rotulo: string
  children: (id: string) => ReactNode
}) {
  const id = useId()
  return (
    <div>
      <Label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {rotulo}
      </Label>
      {children(id)}
    </div>
  )
}
