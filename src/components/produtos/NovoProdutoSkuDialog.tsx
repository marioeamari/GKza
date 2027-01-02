import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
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
import { useAuth } from '@/contexts/AuthContext'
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
 *
 * Três usos: produto em geral (escolhe o item de base); `base` informada (SKU de
 * venda para um item que já se compra); `revenda` com `fornecedores` (produto
 * pronto de fornecedor: cria o item de compra e o de venda de uma vez).
 */
interface Props {
  open: boolean
  onOpenChange: (aberto: boolean) => void
  onSuccess?: (sku: string) => void
  /** Item de compra já cadastrado: só falta o SKU de venda. */
  base?: BaseLite | null
  /** Produto de revenda novo: pede fornecedor e custo. */
  revenda?: boolean
  fornecedores?: Array<{ id: string; nome_fantasia?: string; razao_social?: string }>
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
  kit: false,
  quantidade: '1',
  nome: '',
  classificacao: 'revenda',
  base: '',
  fornecedor: '',
  custo: '',
  curva: '',
  apelidos: '',
}

export function NovoProdutoSkuDialog({
  open,
  onOpenChange,
  onSuccess,
  base = null,
  revenda = false,
  fornecedores = [],
}: Props) {
  const { user } = useAuth()
  const podeCriar = user?.role === 'admin' || user?.role === 'gestor'
  const novaRevenda = revenda && !base
  const [codigos, setCodigos] = useState<CodigosSku | null>(null)
  const [bases, setBases] = useState<BaseLite[]>([])
  const [form, setForm] = useState(FORM_VAZIO)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')

  // Dados só carregam quando o diálogo abre.
  useEffect(() => {
    if (!open) return
    setForm({ ...FORM_VAZIO, nome: base?.nome ?? '', base: base?.id ?? '' })
    setErro('')
    carregarCodigosSku(true)
      .then(setCodigos)
      .catch(() => setCodigos(null))
    if (base || revenda) return
    pb.collection('produtos_base')
      .getFullList<BaseLite>({ sort: 'nome', fields: 'id,nome,custo_unitario' })
      .then(setBases)
      .catch(() => setBases([]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, base?.id, revenda])

  const set = (patch: Partial<typeof FORM_VAZIO>) => setForm((f) => ({ ...f, ...patch }))

  const temas = (codigos?.temas ?? []).filter((t) => t.ativo)
  const tipos = (codigos?.tipos ?? []).filter((t) => t.ativo)
  const tema = temas.find((t) => t.id === form.tema)
  const tipo = tipos.find((t) => t.id === form.tipo)
  const ehLivre = tema?.codigo === TEMA_LIVRE
  const usaModelo = !!tipo?.tem_modelo && !!tema && !ehLivre
  const modelos = (codigos?.modelos ?? []).filter((m) => m.tema === form.tema && m.ativo)
  const quantidades = (codigos?.quantidades ?? []).filter((q) => q.ativo)
  const qtd = form.kit ? Number(form.quantidade) || 1 : 1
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
              quantidade: qtd,
            },
      ),
    [form, tema, tipo, usaModelo, qtd],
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
    if (!form.foraPadrao && form.kit && qtd < 2) {
      setErro('Escolha quantas unidades tem o kit.')
      return
    }
    if (novaRevenda && !form.fornecedor) {
      setErro('Escolha o fornecedor.')
      return
    }
    if (novaRevenda && !form.custo.trim()) {
      setErro('Informe o custo por unidade.')
      return
    }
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
          base: '',
          base_id: form.base,
          base_fornecedor: novaRevenda ? form.fornecedor : '',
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
          <DialogTitle>
            {base ? 'Criar SKU de venda' : novaRevenda ? 'Novo produto de revenda' : 'Novo produto'}
          </DialogTitle>
          <DialogDescription>
            {base
              ? `Item comprado: ${base.nome}. Ao salvar, o produto aparece na Triagem.`
              : novaRevenda
                ? 'Produto que você compra pronto do fornecedor. Ao salvar, ele aparece na Triagem.'
                : 'O SKU é montado pelo sistema a partir dos Códigos do SKU.'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {!podeCriar && (
            <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900" role="alert">
              Só administrador ou gestor pode cadastrar produtos.
            </p>
          )}
          {!novaRevenda && (
            <label className="flex items-center justify-between gap-3 text-sm">
              <span>Fora do padrão (produto que não é toalha, SKU digitado)</span>
              <Switch
                checked={form.foraPadrao}
                onCheckedChange={(v) => set({ foraPadrao: v, kit: false, quantidade: '1' })}
              />
            </label>
          )}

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
              {!novaRevenda && (
                <div className="col-span-2 space-y-2">
                  <label className="flex items-center justify-between gap-3 text-sm">
                    <span>É um kit (pacote com mais de uma unidade)</span>
                    <Switch
                      checked={form.kit}
                      onCheckedChange={(v) => set({ kit: v, quantidade: v ? '' : '1' })}
                    />
                  </label>
                  {form.kit && (
                    <Select value={form.quantidade} onValueChange={(v) => set({ quantidade: v })}>
                      <SelectTrigger className="h-9" aria-label="Quantidade do kit">
                        <SelectValue placeholder="Quantas unidades tem o kit?" />
                      </SelectTrigger>
                      <SelectContent>
                        {quantidades
                          .filter((q) => q.numero > 1)
                          .map((q) => (
                            <SelectItem key={q.id} value={String(q.numero)}>
                              Kit de {q.numero}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="rounded-md bg-muted px-3 py-2 text-sm">
            SKU:{' '}
            <span className="font-mono font-semibold">{'sku' in previa ? previa.sku : '—'}</span>
            {!form.foraPadrao && (
              <p className="mt-1 text-xs text-muted-foreground">
                Não achou o tema, o tipo ou o modelo?{' '}
                <Link
                  to="/precificacao/codigos-sku"
                  className="font-medium text-primary hover:underline"
                  onClick={() => onOpenChange(false)}
                >
                  Cadastre em Códigos do SKU
                </Link>{' '}
                e volte aqui.
              </p>
            )}
          </div>

          <div className="space-y-1">
            <Label htmlFor="np-nome">Nome</Label>
            <Input id="np-nome" value={form.nome} onChange={(e) => set({ nome: e.target.value })} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            {novaRevenda && (
              <div className="space-y-1">
                <Label>Fornecedor</Label>
                <Select value={form.fornecedor} onValueChange={(v) => set({ fornecedor: v })}>
                  <SelectTrigger className="h-9" aria-label="Fornecedor">
                    <SelectValue placeholder="Escolha" />
                  </SelectTrigger>
                  <SelectContent>
                    {fornecedores.map((f) => (
                      <SelectItem key={f.id} value={f.id}>
                        {f.nome_fantasia || f.razao_social}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {!base && !novaRevenda && (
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
            )}
            {!base &&
              !novaRevenda &&
              !ehKit &&
              !(form.foraPadrao && Number(form.quantidade) > 1) && (
                <div className="space-y-1">
                  <Label>Classificação</Label>
                  <Select
                    value={form.classificacao}
                    onValueChange={(v) => set({ classificacao: v })}
                  >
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
            {!base && (
              <div className="space-y-1">
                <Label htmlFor="np-custo">
                  {novaRevenda ? 'Custo por unidade (R$)' : 'Custo (vazio = custo do item de base)'}
                </Label>
                <Input
                  id="np-custo"
                  inputMode="decimal"
                  value={form.custo}
                  onChange={(e) => set({ custo: e.target.value })}
                />
              </div>
            )}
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
          <Button onClick={salvar} disabled={salvando || !podeCriar}>
            {salvando ? 'Salvando…' : 'Salvar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
