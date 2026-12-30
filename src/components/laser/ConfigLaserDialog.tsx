import { useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { toast } from '@/hooks/use-toast'
import { laserService } from '@/services/laser'
import {
  MATERIAIS_LASER,
  type ConfigLaser,
  type ExtraLaserConfig,
  type LinhaTabelaLaser,
  type MaterialLaser,
} from '@/lib/laser/calculoLaser'
import { CampoNumero } from './CampoNumero'
import { Rotulado } from './Rotulado'

const SELECT = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm'

export function ConfigLaserDialog({
  aberto,
  config,
  onFechar,
  onSalvo,
}: {
  aberto: boolean
  config: ConfigLaser
  onFechar: () => void
  onSalvo: (c: ConfigLaser) => void
}) {
  const [c, setC] = useState(config)
  const [salvando, setSalvando] = useState(false)
  useEffect(() => {
    if (aberto) setC(config)
  }, [aberto, config])

  const linha = (i: number, p: Partial<LinhaTabelaLaser>) =>
    setC((x) => ({ ...x, tabela: x.tabela.map((l, j) => (j === i ? { ...l, ...p } : l)) }))
  const extra = (i: number, p: Partial<ExtraLaserConfig>) =>
    setC((x) => ({ ...x, extras: x.extras.map((l, j) => (j === i ? { ...l, ...p } : l)) }))

  const salvar = async () => {
    const chaves = c.tabela.map((l) => `${l.material}|${l.espessura_mm}`)
    const erro = c.tabela.some((l) => !l.espessura_mm)
      ? 'Informe a espessura de cada chapa.'
      : new Set(chaves).size < chaves.length
        ? 'Há duas linhas com o mesmo material e espessura.'
        : c.extras.some((e) => !e.nome.trim())
          ? 'Dê um nome a cada extra.'
          : ''
    if (erro) {
      toast({ title: 'Confira os valores', description: erro, variant: 'destructive' })
      return
    }
    try {
      setSalvando(true)
      onSalvo(await laserService.salvarConfig(c))
      onFechar()
    } catch (err: any) {
      toast({ title: 'Não salvou', description: err?.message, variant: 'destructive' })
    } finally {
      setSalvando(false)
    }
  }

  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && onFechar()}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>Valores do laser</DialogTitle>
          <DialogDescription>
            Valem para este orçamento e para os próximos. Os já salvos não mudam.
          </DialogDescription>
        </DialogHeader>

        <section className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <CampoNumero
            rotulo="Hora da máquina (R$)"
            valor={c.valor_hora}
            onChange={(v) => setC({ ...c, valor_hora: v })}
          />
          <CampoNumero
            rotulo="Preparo (min)"
            valor={c.preparo_min}
            onChange={(v) => setC({ ...c, preparo_min: v })}
          />
          <CampoNumero
            rotulo="Perda de chapa (%)"
            valor={c.perda_pct}
            onChange={(v) => setC({ ...c, perda_pct: v })}
          />
          <CampoNumero
            rotulo="Margem (%)"
            valor={c.margem_pct}
            onChange={(v) => setC({ ...c, margem_pct: v })}
          />
          <CampoNumero
            rotulo="Imposto (%)"
            valor={c.imposto_pct}
            onChange={(v) => setC({ ...c, imposto_pct: v })}
          />
        </section>
        <p className="text-xs text-muted-foreground -mt-2">
          O preparo conta uma vez por pedido. A margem é o que sobra do preço de venda.
        </p>

        <section className="space-y-2">
          <h3 className="text-sm font-bold">Chapas</h3>
          {c.tabela.map((l, i) => (
            <div
              key={i}
              className="grid grid-cols-2 sm:grid-cols-[1.4fr_repeat(5,1fr)_auto] gap-2 items-end border-b border-border/60 pb-2"
            >
              <Rotulado rotulo="Material">
                {(id) => (
                  <select
                    id={id}
                    className={SELECT}
                    value={l.material}
                    onChange={(e) => linha(i, { material: e.target.value as MaterialLaser })}
                  >
                    {Object.entries(MATERIAIS_LASER).map(([k, m]) => (
                      <option key={k} value={k}>
                        {m.nome}
                      </option>
                    ))}
                  </select>
                )}
              </Rotulado>
              <CampoNumero
                rotulo="Espessura (mm)"
                valor={l.espessura_mm || null}
                onChange={(v) => linha(i, { espessura_mm: v ?? 0 })}
              />
              <CampoNumero
                rotulo="R$ por kg"
                valor={l.preco_kg}
                onChange={(v) => linha(i, { preco_kg: v })}
              />
              <CampoNumero
                rotulo="Corte (m/min)"
                valor={l.velocidade_m_min}
                onChange={(v) => linha(i, { velocidade_m_min: v })}
              />
              <CampoNumero
                rotulo="Furo (seg)"
                valor={l.furo_seg}
                onChange={(v) => linha(i, { furo_seg: v })}
              />
              <CampoNumero
                rotulo="R$ por metro"
                valor={l.preco_metro}
                onChange={(v) => linha(i, { preco_metro: v })}
              />
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label="Remover chapa"
                onClick={() => setC({ ...c, tabela: c.tabela.filter((_, j) => j !== i) })}
              >
                <Trash2 className="w-4 h-4" />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              setC({
                ...c,
                tabela: [
                  ...c.tabela,
                  {
                    material: 'aco_carbono',
                    espessura_mm: 0,
                    preco_kg: null,
                    velocidade_m_min: null,
                    furo_seg: null,
                    preco_metro: null,
                  },
                ],
              })
            }
          >
            <Plus className="w-4 h-4 mr-1" /> Chapa
          </Button>
        </section>

        <section className="space-y-2">
          <h3 className="text-sm font-bold">Extras</h3>
          {c.extras.map((e, i) => (
            <div
              key={e.id}
              className="grid grid-cols-2 sm:grid-cols-[1.6fr_1fr_1fr_1.2fr_auto_auto_auto] gap-2 items-end border-b border-border/60 pb-2"
            >
              <Rotulado rotulo="Nome">
                {(id) => (
                  <Input
                    id={id}
                    className="h-9 text-sm"
                    maxLength={60}
                    value={e.nome}
                    onChange={(ev) => extra(i, { nome: ev.target.value })}
                  />
                )}
              </Rotulado>
              <Rotulado rotulo="Unidade">
                {(id) => (
                  <Input
                    id={id}
                    className="h-9 text-sm"
                    maxLength={20}
                    value={e.unidade}
                    onChange={(ev) => extra(i, { unidade: ev.target.value })}
                  />
                )}
              </Rotulado>
              <CampoNumero
                rotulo="Custo (R$)"
                valor={e.valor}
                onChange={(v) => extra(i, { valor: v })}
              />
              <Rotulado rotulo="Cobrar">
                {(id) => (
                  <select
                    id={id}
                    className={SELECT}
                    value={e.rateio}
                    onChange={(ev) => extra(i, { rateio: ev.target.value as 'peca' | 'pedido' })}
                  >
                    <option value="peca">em cada peça</option>
                    <option value="pedido">uma vez no pedido</option>
                  </select>
                )}
              </Rotulado>
              <label className="flex items-center gap-1.5 h-9 text-xs">
                <Checkbox
                  checked={e.mostrar}
                  onCheckedChange={(v) => extra(i, { mostrar: v === true })}
                />
                Cliente vê
              </label>
              <label className="flex items-center gap-1.5 h-9 text-xs">
                <Checkbox
                  checked={e.chapa}
                  onCheckedChange={(v) => extra(i, { chapa: v === true })}
                />
                Já vem na chapa
              </label>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={`Remover ${e.nome || 'extra'}`}
                onClick={() => setC({ ...c, extras: c.extras.filter((_, j) => j !== i) })}
              >
                <Trash2 className="w-4 h-4" />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              setC({
                ...c,
                extras: [
                  ...c.extras,
                  {
                    id: 'x' + Date.now().toString(36),
                    nome: '',
                    unidade: 'un',
                    valor: null,
                    rateio: 'peca',
                    mostrar: false,
                    chapa: false,
                  },
                ],
              })
            }
          >
            <Plus className="w-4 h-4 mr-1" /> Extra
          </Button>
        </section>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onFechar}>
            Cancelar
          </Button>
          <Button type="button" onClick={salvar} disabled={salvando}>
            {salvando ? 'Salvando...' : 'Salvar valores'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
