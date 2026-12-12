import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  ORIGEM_FORA_PADRAO,
  ROTULO_ORIGEM,
  SEM_VALOR,
  TODOS,
  type FiltroCodigosSku,
  type TemaSku,
  type TipoSku,
} from '@/lib/codigosSku'

/**
 * Filtros por Tema, Tipo, Origem e Curva (ETAPA 5, fase 3) — usados na lista
 * Produtos & Kits e na Triagem. A regra do filtro é passaFiltroCodigosSku
 * (src/lib/codigosSku.ts).
 */
interface Props {
  filtro: FiltroCodigosSku
  onChange: (f: FiltroCodigosSku) => void
  temas: TemaSku[]
  tipos: TipoSku[]
  /** Classe do gatilho de cada select (as telas têm alturas diferentes). */
  classeGatilho?: string
}

export function FiltrosCodigosSku({
  filtro,
  onChange,
  temas,
  tipos,
  classeGatilho = 'h-8 w-40 text-xs',
}: Props) {
  const set = (patch: Partial<FiltroCodigosSku>) => onChange({ ...filtro, ...patch })
  return (
    <>
      <Select value={filtro.tema} onValueChange={(v) => set({ tema: v })}>
        <SelectTrigger className={classeGatilho} aria-label="Filtrar por tema">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={TODOS}>Todos os temas</SelectItem>
          <SelectItem value={SEM_VALOR}>Sem tema</SelectItem>
          {temas.map((t) => (
            <SelectItem key={t.id} value={t.id}>
              {t.codigo} — {t.nome}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select value={filtro.tipoProduto} onValueChange={(v) => set({ tipoProduto: v })}>
        <SelectTrigger className={classeGatilho} aria-label="Filtrar por tipo de produto">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={TODOS}>Todos os tipos (SKU)</SelectItem>
          <SelectItem value={SEM_VALOR}>Sem tipo</SelectItem>
          {tipos.map((t) => (
            <SelectItem key={t.id} value={t.id}>
              {t.codigo} — {t.nome}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select value={filtro.origem} onValueChange={(v) => set({ origem: v })}>
        <SelectTrigger className={classeGatilho} aria-label="Filtrar por origem">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={TODOS}>Todas as origens</SelectItem>
          {['fornecedor', 'catalogo', 'personalizado', ORIGEM_FORA_PADRAO].map((o) => (
            <SelectItem key={o} value={o}>
              {ROTULO_ORIGEM[o]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select value={filtro.curva} onValueChange={(v) => set({ curva: v })}>
        <SelectTrigger className={classeGatilho} aria-label="Filtrar por curva">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={TODOS}>Todas as curvas</SelectItem>
          <SelectItem value="A">Curva A</SelectItem>
          <SelectItem value="B">Curva B</SelectItem>
          <SelectItem value="C">Curva C</SelectItem>
          <SelectItem value={SEM_VALOR}>Sem curva</SelectItem>
        </SelectContent>
      </Select>
    </>
  )
}
