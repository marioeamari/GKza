import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import pb from '@/lib/pocketbase/client'
import { montarSku, TEMA_LIVRE } from '@/lib/skuProduto'
import { carregarCodigosSku, type CodigosSku } from '@/services/codigosSku'
import { gravarImportacao, ImportacaoProdutosError } from '@/services/produtosImportar'
import { invalidarCacheTriagem } from '@/services/triagem'

/**
 * Cadastro de UM produto com o SKU novo (ETAPA 5, fase 3). Usa a mesma rota da
 * importação por planilha (POST /backend/v1/produtos/importar, uma linha) — o
 * servidor monta o SKU, confere tema/tipo/modelo/quantidade/base e grava
 * produtos + espelho (unidade) ou prec_produtos + prec_kits (kit).
 * Só admin e gestor (a rota devolve 403 para os demais).
 */
interface Props {
  open: boolean
  onOpenChange: (aberto: boolean) => void
  onSuccess?: (sku: string) => void
}

interface BaseLite {
  id: string
  nome: string
  custo_unitario?: number
}

const NENHUM = '__nenhum__'

const FORM_VAZIO = {
  foraPadrao: false,
  skuDigitado: '',
  tema: '',
  tipo: '',
  modelo: '',
  quantidade: '1',
  nome: '',
  classificacao: 'revenda',
  base: '',
  custo: '',
  curva: '',
  apelidos: '',
}

export function NovoProdutoSkuDialog({ open, onOpenChange, onSuccess }: Props) {
  const [codigos, setCodigos] = useState<CodigosSku | null>(null)
  const [bases, setBases] = useState<BaseLite[]>([])
  const [form, setForm] = useState(FORM_VAZIO)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')

  // Dados só carregam quando o diálogo abre.
  useEffect(() => {
    if (!open) return
    setForm(FORM_VAZIO)
    setErro('')
    carregarCodigosSku()
      .then(setCodigos)
      .catch(() => setCodigos(null))
    pb.collection('produtos_base')
      .getFullList<BaseLite>({ sort: 'nome', fields: 'id,nome,custo_unitario' })
      .then(setBases)
      .catch(() => setBases([]))
  }, [open])

  const set = (patch: Partial<typeof FORM_VAZIO>) => setForm((f) => ({ ...f, ...patch }))

  const temas = (codigos?.temas ?? []).filter((t) => t.ativo)
  const tipos = (codigos?.tipos ?? []).filter((t) => t.ativo)
  const tema = temas.find((t) => t.id === form.tema)
  const tipo = tipos.find((t) => t.id === form.tipo)
  const ehLivre = tema?.codigo === TEMA_LIVRE
  const usaModelo = !!tipo?.tem_modelo && !!tema && !ehLivre
  const modelos = (codigos?.modelos ?? []).filter((m) => m.tema === form.tema && m.ativo)
  const quantidades = (codigos?.quantidades ?? []).filter((q) => q.ativo)
  const qtd = ehLivre ? Number(form.quantidade) || 1 : 1
  const ehKit = qtd > 1

  const previa = useMemo(
    () =>
      montarSku(
        form.foraPadrao
          ? { foraPadrao: true, skuDigitado: form.skuDigitado }
          : {
              temaCodigo: tema?.codigo,
              tipoCodigo: tipo?.codigo,
              tipoTemModelo: tipo?.tem_modelo,
              modeloNum: usaModelo ? Number(form.modelo) || null : null,
              quantidade: ehLivre ? qtd : null,
            },
      ),
    [form, tema, tipo, usaModelo, ehLivre, qtd],
  )

  async function salvar() {
    setErro('')
    if (!form.nome.trim()) {
      setErro('Informe o nome do produto.')
      return
    }
    if ('erro' in previa) {
      setErro(previa.erro)
      return
    }
    const baseNome = bases.find((b) => b.id === form.base)?.nome ?? ''
    setSalvando(true)
    try {
      const r = await gravarImportacao([
        {
          linha: 1,
          tema: form.foraPadrao ? '' : (tema?.codigo ?? ''),
          tipo: form.foraPadrao ? '' : (tipo?.codigo ?? ''),
          modelo: usaModelo ? form.modelo : '',
          quantidade: form.foraPadrao ? form.quantidade : String(qtd),
          sku_fora_padrao: form.foraPadrao ? form.skuDigitado : '',
          nome: form.nome.trim(),
          classificacao:
            ehKit || (form.foraPadrao && Number(form.quantidade) > 1) ? 'kit' : form.classificacao,
          base: baseNome,
          custo: form.custo,
          curva: form.curva,
          apelidos: form.apelidos,
        },
      ])
      invalidarCacheTriagem()
      onSuccess?.(r.skus[0] ?? previa.sku)
      onOpenChange(false)
    } catch (err) {
      if (err instanceof ImportacaoProdutosError && err.linhas[0]?.erro) setErro(err.linhas[0].erro)
      else setErro(err instanceof Error ? err.message : 'Não foi possível salvar.')
    } finally {
      setSalvando(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Novo produto</DialogTitle>
          <DialogDescription>
            O SKU é montado pelo sistema a partir dos Códigos do SKU.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <label className="flex items-center justify-between gap-3 text-sm">
            <span>Fora do padrão (produto que não é toalha, SKU digitado)</span>
            <Switch checked={form.foraPadrao} onCheckedChange={(v) => set({ foraPadrao: v })} />
          </label>

          {form.foraPadrao ? (
            <div className="grid grid-cols-[1fr_110px] gap-3">
              <div className="space-y-1">
                <Label htmlFor="np-sku">SKU</Label>
                <Input
                  id="np-sku"
                  className="font-mono"
                  value={form.skuDigitado}
                  placeholder="PET-COMEDOURO-P"
                  onChange={(e) => set({ skuDigitado: e.target.value.toUpperCase() })}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="np-qtd-fp">Quantidade</Label>
                <Input
                  id="np-qtd-fp"
                  type="number"
                  min={1}
                  max={99}
                  value={form.quantidade}
                  onChange={(e) => set({ quantidade: e.target.value })}
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Tema</Label>
                <Select value={form.tema} onValueChange={(v) => set({ tema: v, modelo: '' })}>
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder="Escolha" />
                  </SelectTrigger>
                  <SelectContent>
                    {temas.map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.codigo} — {t.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Tipo</Label>
                <Select value={form.tipo} onValueChange={(v) => set({ tipo: v })}>
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder="Escolha" />
                  </SelectTrigger>
                  <SelectContent>
                    {tipos.map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.codigo} — {t.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {usaModelo && (
                <div className="col-span-2 space-y-1">
                  <Label>Modelo</Label>
                  <Select value={form.modelo} onValueChange={(v) => set({ modelo: v })}>
                    <SelectTrigger className="h-9">
                      <SelectValue
                        placeholder={
                          modelos.length
                            ? 'Escolha o modelo'
                            : 'Nenhum modelo cadastrado neste tema'
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {modelos.map((m) => (
                        <SelectItem key={m.id} value={String(m.numero)}>
                          M{String(m.numero).padStart(2, '0')} — {m.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              {ehLivre && (
                <div className="col-span-2 space-y-1">
                  <Label>Quantidade do pacote</Label>
                  <Select value={form.quantidade} onValueChange={(v) => set({ quantidade: v })}>
                    <SelectTrigger className="h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {quantidades.map((q) => (
                        <SelectItem key={q.id} value={String(q.numero)}>
                          {q.numero} {q.numero === 1 ? 'unidade' : 'unidades (kit)'}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
          )}

          <div className="rounded-md bg-muted px-3 py-2 text-sm">
            SKU:{' '}
            <span className="font-mono font-semibold">{'sku' in previa ? previa.sku : '—'}</span>
          </div>

          <div className="space-y-1">
            <Label htmlFor="np-nome">Nome</Label>
            <Input id="np-nome" value={form.nome} onChange={(e) => set({ nome: e.target.value })} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>Item de base {ehKit ? '(do kit)' : ''}</Label>
              <Select
                value={form.base || NENHUM}
                onValueChange={(v) => set({ base: v === NENHUM ? '' : v })}
              >
                <SelectTrigger className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NENHUM}>Nenhum (só fabricação própria)</SelectItem>
                  {bases.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {!ehKit && !(form.foraPadrao && Number(form.quantidade) > 1) && (
              <div className="space-y-1">
                <Label>Classificação</Label>
                <Select value={form.classificacao} onValueChange={(v) => set({ classificacao: v })}>
                  <SelectTrigger className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="revenda">Revenda</SelectItem>
                    <SelectItem value="fabricacao_propria">Fabricação própria</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1">
              <Label htmlFor="np-custo">Custo (vazio = custo do item de base)</Label>
              <Input
                id="np-custo"
                inputMode="decimal"
                value={form.custo}
                onChange={(e) => set({ custo: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>Curva</Label>
              <Select
                value={form.curva || NENHUM}
                onValueChange={(v) => set({ curva: v === NENHUM ? '' : v })}
              >
                <SelectTrigger className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NENHUM}>Sem curva</SelectItem>
                  <SelectItem value="A">A</SelectItem>
                  <SelectItem value="B">B</SelectItem>
                  <SelectItem value="C">C</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="np-apelidos">
              Apelidos (códigos antigos ou dos canais, separados por ;)
            </Label>
            <Input
              id="np-apelidos"
              value={form.apelidos}
              onChange={(e) => set({ apelidos: e.target.value })}
            />
          </div>

          {erro && (
            <p className="text-sm text-destructive" role="alert">
              {erro}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={salvando}>
            Cancelar
          </Button>
          <Button onClick={salvar} disabled={salvando}>
            {salvando ? 'Salvando…' : 'Salvar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
