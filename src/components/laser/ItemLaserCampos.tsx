import { useId, useRef, useState } from 'react'
import { FileUp, RefreshCw, Settings2, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatarMoedaBR } from '@/lib/precificacao/orcamentoCalculo'
import {
  MATERIAIS_LASER,
  adicionarExtra,
  atualizarValores,
  descricaoClienteLaser,
  precosLaserPorCanal,
  valoresDaTabela,
  type ConfigLaser,
  type DadosLaser,
  type MaterialLaser,
} from '@/lib/laser/calculoLaser'
import { TAMANHO_MAXIMO_DXF, imagemDoDesenho, medirDxf } from '@/lib/laser/dxf'
import { CampoNumero } from './CampoNumero'
import { Rotulado } from './Rotulado'
import { ResumoCustoLaser } from './ResumoCustoLaser'

const SELECT = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm'

export interface ItemLaserProps {
  numero: number
  nome: string
  quantidade: number
  dados: DadosLaser
  config: ConfigLaser
  canais: Array<{ id: string; nome: string; tipo?: string }>
  imagem?: string
  onNome: (v: string) => void
  onQuantidade: (v: number) => void
  onDados: (d: DadosLaser) => void
  onImagem: (f: File | null) => void
  onRemover: () => void
  onAbrirConfig: () => void
  /** perfil Orçamentos: não muda a tabela nem a margem */
  restrito?: boolean
}

export function ItemLaserCampos(p: ItemLaserProps) {
  const { dados: d, config } = p
  const id = useId()
  const arquivo = useRef<HTMLInputElement>(null)
  const [avisos, setAvisos] = useState<string[]>([])
  const [erro, setErro] = useState('')
  const muda = (x: Partial<DadosLaser>) => p.onDados({ ...d, ...x })
  const precos = precosLaserPorCanal(d, p.quantidade, p.canais)

  const espessuras = config.tabela
    .filter((l) => l.material === d.material)
    .map((l) => l.espessura_mm)
    .sort((a, b) => a - b)
  // espessura de orçamento antigo que saiu da tabela continua escolhida
  if (d.espessura_mm && !espessuras.includes(d.espessura_mm)) espessuras.push(d.espessura_mm)

  const trocarChapa = (material: MaterialLaser, espessura: number | null) =>
    muda({
      material,
      espessura_mm: espessura,
      valores: valoresDaTabela(config, material, espessura),
    })

  const abrirDxf = async (f?: File) => {
    if (arquivo.current) arquivo.current.value = ''
    if (!f) return
    setErro('')
    setAvisos([])
    try {
      if (!/\.dxf$/i.test(f.name)) throw new Error('Escolha um arquivo DXF.')
      if (f.size > TAMANHO_MAXIMO_DXF) throw new Error('O arquivo passa de 15 MB.')
      const m = medirDxf(new TextDecoder('latin1').decode(await f.arrayBuffer()))
      muda({
        largura_mm: m.largura_mm,
        altura_mm: m.altura_mm,
        metros_corte: m.metros_corte,
        furos: m.furos,
        minutos_manual: null,
        arquivo: f.name,
      })
      setAvisos(m.avisos)
      const img = await imagemDoDesenho(m)
      if (img) p.onImagem(img)
    } catch (e: any) {
      setErro(e?.message || 'Não consegui ler este DXF.')
    }
  }

  return (
    <div className="p-4 rounded-xl border border-border bg-card space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold">
            {p.numero}. {d.tipo === 'chapa' ? 'Chapa decorativa' : 'Corte a laser'}
          </h3>
          <p className="text-xs text-muted-foreground">
            O cliente vê o nome, a descrição, a imagem e o preço.
          </p>
        </div>
        <div className="flex gap-1">
          {!p.restrito && (
            <Button type="button" size="sm" variant="outline" onClick={p.onAbrirConfig}>
              <Settings2 className="w-4 h-4 mr-1" /> Valores
            </Button>
          )}
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label="Remover item"
            className="h-9 w-9"
            onClick={p.onRemover}
          >
            <Trash2 className="w-4 h-4" />
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-[1fr_120px] gap-3">
        <div>
          <Label htmlFor={`${id}n`} className="text-xs font-medium text-muted-foreground">
            Nome da peça
          </Label>
          <Input
            id={`${id}n`}
            className="h-9 text-sm"
            placeholder="Ex.: Frase Família com LED"
            value={p.nome}
            onChange={(e) => p.onNome(e.target.value)}
          />
        </div>
        <CampoNumero
          rotulo="Quantidade"
          valor={p.quantidade}
          onChange={(v) => p.onQuantidade(Math.max(1, Math.round(v ?? 1)))}
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={arquivo}
          type="file"
          accept=".dxf"
          className="sr-only"
          aria-label="Desenho em DXF"
          tabIndex={-1}
          onChange={(e) => abrirDxf(e.target.files?.[0])}
        />
        <Button type="button" size="sm" onClick={() => arquivo.current?.click()}>
          <FileUp className="w-4 h-4 mr-1" /> Abrir desenho DXF
        </Button>
        <span className="text-xs text-muted-foreground">
          {d.arquivo || 'Preenche medidas, metros de corte e furos. Ou digite abaixo.'}
        </span>
        {p.imagem && (
          <span className="flex items-center gap-2">
            <img
              src={p.imagem}
              alt="Desenho da peça"
              className="h-14 w-14 object-contain rounded border border-border bg-white"
            />
            <Button type="button" size="sm" variant="ghost" onClick={() => p.onImagem(null)}>
              Tirar imagem
            </Button>
          </span>
        )}
      </div>
      {erro && (
        <p role="alert" className="text-sm font-medium text-red-700">
          {erro}
        </p>
      )}
      {avisos.map((a) => (
        <p key={a} className="text-xs text-amber-800">
          {a}
        </p>
      ))}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Rotulado rotulo="Material">
          {(id) => (
            <select
              id={id}
              className={SELECT}
              value={d.material}
              onChange={(e) => {
                const m = e.target.value as MaterialLaser
                const tem = config.tabela.filter((l) => l.material === m)
                const mesma = tem.find((l) => l.espessura_mm === d.espessura_mm)
                trocarChapa(m, (mesma ?? tem[0])?.espessura_mm ?? null)
              }}
            >
              {Object.entries(MATERIAIS_LASER).map(([k, m]) => (
                <option key={k} value={k}>
                  {m.nome}
                </option>
              ))}
            </select>
          )}
        </Rotulado>
        <Rotulado rotulo="Espessura">
          {(id) => (
            <select
              id={id}
              className={SELECT}
              value={d.espessura_mm ?? ''}
              onChange={(e) =>
                trocarChapa(d.material, e.target.value ? Number(e.target.value) : null)
              }
            >
              <option value="">{espessuras.length ? 'Escolha' : 'Nenhuma cadastrada'}</option>
              {espessuras.map((x) => (
                <option key={x} value={x}>
                  {x.toLocaleString('pt-BR')} mm
                </option>
              ))}
            </select>
          )}
        </Rotulado>
        <CampoNumero
          rotulo="Largura (mm)"
          valor={d.largura_mm}
          onChange={(v) => muda({ largura_mm: v })}
        />
        <CampoNumero
          rotulo="Altura (mm)"
          valor={d.altura_mm}
          onChange={(v) => muda({ altura_mm: v })}
        />
        <Rotulado rotulo="Cobrar o corte por">
          {(id) => (
            <select
              id={id}
              className={SELECT}
              value={d.modo_corte}
              onChange={(e) => muda({ modo_corte: e.target.value as 'tempo' | 'metro' })}
            >
              <option value="tempo">tempo de máquina</option>
              <option value="metro">metro cortado</option>
            </select>
          )}
        </Rotulado>
        <CampoNumero
          rotulo="Metros de corte"
          valor={d.metros_corte}
          onChange={(v) => muda({ metros_corte: v })}
        />
        {d.modo_corte === 'tempo' && (
          <>
            <CampoNumero rotulo="Furos" valor={d.furos} onChange={(v) => muda({ furos: v })} />
            <CampoNumero
              rotulo="Minutos na máquina"
              placeholder="estimado"
              valor={d.minutos_manual}
              onChange={(v) => muda({ minutos_manual: v })}
            />
          </>
        )}
      </div>

      <div className="space-y-2">
        <h4 className="text-xs font-bold">Extras</h4>
        {d.extras.map((e, i) => (
          <div key={e.id} className="flex flex-wrap items-end gap-2">
            <span className="text-sm font-medium w-full sm:w-40 sm:pb-2">{e.nome}</span>
            <CampoNumero
              className="w-28"
              rotulo={`Qtd. (${e.unidade})`}
              valor={e.qtd}
              onChange={(v) =>
                muda({ extras: d.extras.map((x, j) => (j === i ? { ...x, qtd: v ?? 0 } : x)) })
              }
            />
            <CampoNumero
              className="w-28"
              rotulo="Custo (R$)"
              valor={e.valor}
              onChange={(v) =>
                muda({ extras: d.extras.map((x, j) => (j === i ? { ...x, valor: v } : x)) })
              }
            />
            <span className="text-xs text-muted-foreground pb-2.5">
              {e.rateio === 'pedido' ? 'uma vez no pedido' : 'por peça'}
            </span>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-9 w-9"
              aria-label={`Tirar ${e.nome}`}
              onClick={() => muda({ extras: d.extras.filter((_, j) => j !== i) })}
            >
              <Trash2 className="w-4 h-4" />
            </Button>
          </div>
        ))}
        <select
          className={`${SELECT} max-w-[220px]`}
          aria-label="Adicionar extra"
          value=""
          onChange={(ev) => {
            const e = config.extras.find((x) => x.id === ev.target.value)
            if (e) p.onDados(adicionarExtra(d, e))
          }}
        >
          <option value="">Adicionar extra...</option>
          {config.extras
            .filter((e) => !d.extras.some((x) => x.id === e.id))
            .map((e) => (
              <option key={e.id} value={e.id}>
                {e.nome}
              </option>
            ))}
        </select>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <Label htmlFor={`${id}a`} className="text-xs font-medium text-muted-foreground">
            Acabamento
          </Label>
          <Input
            id={`${id}a`}
            className="h-9 text-sm"
            placeholder="Ex.: pintura preta fosca"
            value={d.acabamento}
            onChange={(e) => muda({ acabamento: e.target.value })}
          />
        </div>
        <div>
          <Label htmlFor={`${id}d`} className="text-xs font-medium text-muted-foreground">
            Observação para o cliente
          </Label>
          <Input
            id={`${id}d`}
            className="h-9 text-sm"
            value={d.detalhe}
            onChange={(e) => muda({ detalhe: e.target.value })}
          />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">Cliente lê: {descricaoClienteLaser(d)}</p>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 border-t border-border pt-4">
        <div className="space-y-3">
          <ResumoCustoLaser dados={d} quantidade={p.quantidade} />
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="px-0"
            onClick={() => p.onDados(atualizarValores(d, config))}
          >
            <RefreshCw className="w-3.5 h-3.5 mr-1" /> Usar os valores de hoje
          </Button>
        </div>
        <div className="space-y-3">
          {!p.restrito && (
            <CampoNumero
              className="w-36"
              rotulo="Margem desta peça (%)"
              valor={d.margem_pct}
              onChange={(v) => muda({ margem_pct: v })}
            />
          )}
          {p.canais.map((c) => {
            const { sugerido, unitario } = precos[c.id]
            const manual = d.precos_manuais[c.id]
            const mudaPreco = (v: number | null) => {
              const { [c.id]: _tirado, ...resto } = d.precos_manuais
              muda({ precos_manuais: v === null ? resto : { ...resto, [c.id]: v } })
            }
            return (
              <div key={c.id} className="flex flex-wrap items-end gap-3">
                <CampoNumero
                  className="w-36"
                  rotulo={`${c.nome}: por peça (R$)`}
                  valor={manual ?? sugerido}
                  onChange={mudaPreco}
                />
                <div className="pb-1 text-sm">
                  <b className="tabular-nums">{formatarMoedaBR(unitario * p.quantidade)}</b> no
                  total
                  {manual !== undefined && sugerido !== null && (
                    <button
                      type="button"
                      className="block text-xs text-primary underline"
                      onClick={() => mudaPreco(null)}
                    >
                      Voltar ao sugerido, {formatarMoedaBR(sugerido)}
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
