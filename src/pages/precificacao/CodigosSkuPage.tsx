import { useCallback, useEffect, useMemo, useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/hooks/use-toast'
import {
  codigoTemaValido,
  codigoTipoValido,
  normalizarCodigoDigitado,
  proximoNumeroModelo,
  ROTULO_ORIGEM,
  type ModeloSku,
  type QuantidadeSku,
  type TemaSku,
  type TipoSku,
} from '@/lib/codigosSku'
import { montarSku } from '@/lib/skuProduto'
import {
  carregarCodigosSku,
  contarUsoCodigoSku,
  excluirCodigoSku,
  mensagemErroCodigoSku,
  salvarCodigoSku,
  urlImagemModelo,
  type CodigosSku,
  type ColecaoCodigoSku,
} from '@/services/codigosSku'

/**
 * "Códigos do SKU" — ETAPA 5, fase 3. As quatro partes do SKU
 * TEMA-TIPO[-Mnn][-Qnn] são cadastros livres: Temas, Tipos, Modelos e
 * Quantidades. Admin e gestor criam e editam; só admin exclui; os demais só
 * consultam. Código em uso não muda (trava no servidor — a tela só avisa).
 */

type Aba = 'temas' | 'tipos' | 'modelos' | 'quantidades'

const COLECAO_DA_ABA: Record<Aba, ColecaoCodigoSku> = {
  temas: 'prod_temas',
  tipos: 'prod_tipos',
  modelos: 'prod_modelos',
  quantidades: 'prod_quantidades',
}

interface Edicao {
  aba: Aba
  id: string | null
  /** Produtos que usam o registro (0 em novo). Trava os campos de código. */
  uso: number
  valores: Record<string, any>
  arquivo?: File | null
}

const VAZIO: CodigosSku = { temas: [], tipos: [], modelos: [], quantidades: [] }

export default function CodigosSkuPage() {
  const { user } = useAuth()
  const { toast } = useToast()
  const podeEditar = user?.role === 'admin' || user?.role === 'gestor'
  const podeExcluir = user?.role === 'admin'

  const [aba, setAba] = useState<Aba>('temas')
  const [dados, setDados] = useState<CodigosSku>(VAZIO)
  const [carregando, setCarregando] = useState(true)
  const [busca, setBusca] = useState('')
  const [temaModelos, setTemaModelos] = useState('')
  const [edicao, setEdicao] = useState<Edicao | null>(null)
  const [salvando, setSalvando] = useState(false)
  const [erroForm, setErroForm] = useState('')

  const recarregar = useCallback(
    async (forcar = false) => {
      setCarregando(true)
      try {
        setDados(await carregarCodigosSku(forcar))
      } catch (err) {
        toast({
          variant: 'destructive',
          title: 'Erro ao carregar',
          description: mensagemErroCodigoSku(err),
        })
      } finally {
        setCarregando(false)
      }
    },
    [toast],
  )

  useEffect(() => {
    recarregar()
  }, [recarregar])

  const temaLivre = dados.temas.find((t) => t.codigo === 'LIVRE')
  const temaPorId = useMemo(() => new Map(dados.temas.map((t) => [t.id, t])), [dados.temas])
  const temaSelecionado = temaModelos || dados.temas.find((t) => t.codigo !== 'LIVRE')?.id || ''

  const termo = busca.trim().toLowerCase()
  const casa = (...textos: Array<string | number | undefined>) =>
    !termo ||
    textos.some((t) =>
      String(t ?? '')
        .toLowerCase()
        .includes(termo),
    )

  async function abrir(abaAlvo: Aba, registro: Record<string, any> | null) {
    setErroForm('')
    let uso = 0
    if (registro) {
      try {
        uso = await contarUsoCodigoSku(COLECAO_DA_ABA[abaAlvo], registro as any, temaLivre?.id)
      } catch {
        uso = 0
      }
    }
    const padrao: Record<Aba, Record<string, any>> = {
      temas: { codigo: '', nome: '', ativo: true },
      tipos: {
        codigo: '',
        nome: '',
        peca: 'banho',
        origem: 'fornecedor',
        gramatura_gm2: '',
        tem_modelo: false,
        exige_arte_cliente: false,
        ativo: true,
      },
      modelos: {
        tema: temaSelecionado,
        numero: proximoNumeroModelo(dados.modelos, temaSelecionado) ?? '',
        nome: '',
        ativo: true,
      },
      quantidades: { numero: '', ativo: true },
    }
    setEdicao({
      aba: abaAlvo,
      id: registro?.id ?? null,
      uso,
      valores: registro ? { ...padrao[abaAlvo], ...registro } : padrao[abaAlvo],
      arquivo: null,
    })
  }

  function setValor(campo: string, valor: unknown) {
    setEdicao((e) => (e ? { ...e, valores: { ...e.valores, [campo]: valor } } : e))
  }

  async function salvar() {
    if (!edicao) return
    const v = edicao.valores
    setErroForm('')
    if (edicao.aba === 'temas' && !codigoTemaValido(v.codigo)) {
      setErroForm('Código do tema: 2 a 8 letras ou números, sem espaço.')
      return
    }
    if (edicao.aba === 'tipos' && !codigoTipoValido(v.codigo)) {
      setErroForm('Código do tipo: 4 ou 5 letras, sem números e sem espaço.')
      return
    }
    if (
      (edicao.aba === 'temas' || edicao.aba === 'tipos' || edicao.aba === 'modelos') &&
      !String(v.nome || '').trim()
    ) {
      setErroForm('Informe o nome.')
      return
    }
    const numero = Number(v.numero)
    if (
      (edicao.aba === 'modelos' || edicao.aba === 'quantidades') &&
      !(numero >= 1 && numero <= 99 && Number.isInteger(numero))
    ) {
      setErroForm('O número vai de 1 a 99.')
      return
    }

    let corpo: Record<string, unknown> | FormData
    if (edicao.aba === 'temas') {
      corpo = {
        codigo: normalizarCodigoDigitado(v.codigo),
        nome: String(v.nome).trim(),
        ativo: !!v.ativo,
      }
    } else if (edicao.aba === 'tipos') {
      corpo = {
        codigo: normalizarCodigoDigitado(v.codigo),
        nome: String(v.nome).trim(),
        peca: v.peca,
        origem: v.origem,
        gramatura_gm2: v.gramatura_gm2 === '' ? null : Number(v.gramatura_gm2) || 0,
        tem_modelo: !!v.tem_modelo,
        exige_arte_cliente: !!v.exige_arte_cliente,
        ativo: !!v.ativo,
      }
    } else if (edicao.aba === 'modelos') {
      const fd = new FormData()
      fd.append('tema', v.tema)
      fd.append('numero', String(numero))
      fd.append('nome', String(v.nome).trim())
      fd.append('ativo', String(!!v.ativo))
      if (edicao.arquivo) fd.append('imagem', edicao.arquivo)
      corpo = fd
    } else {
      corpo = { numero, ativo: !!v.ativo }
    }

    setSalvando(true)
    try {
      await salvarCodigoSku(COLECAO_DA_ABA[edicao.aba], edicao.id, corpo)
      setEdicao(null)
      await recarregar(true)
      toast({ title: 'Salvo' })
    } catch (err) {
      setErroForm(mensagemErroCodigoSku(err))
    } finally {
      setSalvando(false)
    }
  }

  async function excluir(abaAlvo: Aba, registro: { id: string }, rotulo: string) {
    if (
      !window.confirm(
        `Excluir ${rotulo}? Se já houver produto usando, o sistema não deixa — desative em vez de excluir.`,
      )
    )
      return
    try {
      await excluirCodigoSku(COLECAO_DA_ABA[abaAlvo], registro.id)
      await recarregar(true)
      toast({ title: 'Excluído' })
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Não foi possível excluir',
        description: mensagemErroCodigoSku(err),
      })
    }
  }

  // Exemplo vivo do SKU com o que existe cadastrado.
  const exemplo = useMemo(() => {
    const tema = dados.temas.find((t) => t.codigo !== 'LIVRE' && t.ativo)
    const tipo = dados.tipos.find((t) => t.tem_modelo && t.ativo)
    const modelo = tema && dados.modelos.find((m) => m.tema === tema.id)
    if (!tema || !tipo) return 'LIVRE-BLEVE-Q10'
    const r = montarSku({
      temaCodigo: tema.codigo,
      tipoCodigo: tipo.codigo,
      tipoTemModelo: true,
      modeloNum: modelo?.numero ?? 1,
    })
    return 'sku' in r ? r.sku : ''
  }, [dados])

  const travado = !!edicao && edicao.uso > 0
  const avisoTrava = travado
    ? `Usado em ${edicao!.uso} ${edicao!.uso === 1 ? 'produto' : 'produtos'}: o código não pode mudar. Nome e demais campos podem.`
    : ''

  function Acoes({
    abaAlvo,
    registro,
    rotulo,
    protegido,
  }: {
    abaAlvo: Aba
    registro: any
    rotulo: string
    protegido?: boolean
  }) {
    if (!podeEditar) return null
    return (
      <div className="flex justify-end gap-1">
        <Button
          size="icon"
          variant="ghost"
          className="h-7 w-7"
          aria-label={`Editar ${rotulo}`}
          onClick={() => abrir(abaAlvo, registro)}
        >
          <Pencil className="h-3.5 w-3.5" />
        </Button>
        {podeExcluir && !protegido && (
          <Button
            size="icon"
            variant="ghost"
            className="h-7 w-7 text-destructive"
            aria-label={`Excluir ${rotulo}`}
            onClick={() => excluir(abaAlvo, registro, rotulo)}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>
    )
  }

  const situacao = (ativo: boolean) => (
    <span className={ativo ? 'text-emerald-700' : 'text-muted-foreground'}>
      {ativo ? 'Ativo' : 'Desativado'}
    </span>
  )

  const cabecalho = (...cols: string[]) => (
    <thead className="bg-muted/60 text-left text-xs text-muted-foreground">
      <tr>
        {cols.map((c) => (
          <th key={c} className="px-3 py-2 font-medium">
            {c}
          </th>
        ))}
        <th className="px-3 py-2" />
      </tr>
    </thead>
  )

  return (
    <>
      <PageHeader
        title="Códigos do SKU"
        description={`Formato fixo TEMA-TIPO-Mnn-Qnn (ex.: ${exemplo}). Cadastre aqui as partes que o sistema usa para montar o SKU.`}
      />

      <Tabs value={aba} onValueChange={(v) => setAba(v as Aba)}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <TabsList>
            <TabsTrigger value="temas">Temas</TabsTrigger>
            <TabsTrigger value="tipos">Tipos</TabsTrigger>
            <TabsTrigger value="modelos">Modelos</TabsTrigger>
            <TabsTrigger value="quantidades">Quantidades</TabsTrigger>
          </TabsList>
          <div className="flex items-center gap-2">
            <Input
              placeholder="Buscar…"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              className="h-8 w-48 text-xs"
            />
            {podeEditar && (
              <Button
                size="sm"
                className="h-8"
                onClick={() => abrir(aba, null)}
                disabled={aba === 'modelos' && !temaSelecionado}
              >
                <Plus className="mr-1 h-4 w-4" /> Novo
              </Button>
            )}
          </div>
        </div>

        <Card className="mt-3">
          <CardContent className="overflow-x-auto p-0">
            {carregando ? (
              <p className="p-4 text-sm text-muted-foreground">Carregando…</p>
            ) : (
              <>
                <TabsContent value="temas" className="m-0">
                  <table className="w-full text-sm">
                    {cabecalho('Código', 'Nome', 'Situação')}
                    <tbody>
                      {dados.temas
                        .filter((t) => casa(t.codigo, t.nome))
                        .map((t: TemaSku) => (
                          <tr key={t.id} className="border-t">
                            <td className="px-3 py-2 font-mono">{t.codigo}</td>
                            <td className="px-3 py-2">{t.nome}</td>
                            <td className="px-3 py-2">{situacao(t.ativo)}</td>
                            <td className="px-3 py-2">
                              <Acoes
                                abaAlvo="temas"
                                registro={t}
                                rotulo={`o tema ${t.codigo}`}
                                protegido={t.codigo === 'LIVRE'}
                              />
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </TabsContent>

                <TabsContent value="tipos" className="m-0">
                  <table className="w-full text-sm">
                    {cabecalho(
                      'Código',
                      'Nome',
                      'Peça',
                      'Origem',
                      'Gramatura',
                      'Modelo',
                      'Arte do cliente',
                      'Situação',
                    )}
                    <tbody>
                      {dados.tipos
                        .filter((t) => casa(t.codigo, t.nome))
                        .map((t: TipoSku) => (
                          <tr key={t.id} className="border-t">
                            <td className="px-3 py-2 font-mono">{t.codigo}</td>
                            <td className="px-3 py-2">{t.nome}</td>
                            <td className="px-3 py-2 capitalize">{t.peca}</td>
                            <td className="px-3 py-2">{ROTULO_ORIGEM[t.origem] || t.origem}</td>
                            <td className="px-3 py-2">
                              {t.gramatura_gm2 ? `${t.gramatura_gm2} g/m²` : '—'}
                            </td>
                            <td className="px-3 py-2">{t.tem_modelo ? 'Sim' : 'Não'}</td>
                            <td className="px-3 py-2">{t.exige_arte_cliente ? 'Sim' : 'Não'}</td>
                            <td className="px-3 py-2">{situacao(t.ativo)}</td>
                            <td className="px-3 py-2">
                              <Acoes abaAlvo="tipos" registro={t} rotulo={`o tipo ${t.codigo}`} />
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </TabsContent>

                <TabsContent value="modelos" className="m-0">
                  <div className="flex items-center gap-2 border-b p-3">
                    <Label className="text-xs">Tema</Label>
                    <Select value={temaSelecionado} onValueChange={setTemaModelos}>
                      <SelectTrigger className="h-8 w-56 text-xs">
                        <SelectValue placeholder="Escolha o tema" />
                      </SelectTrigger>
                      <SelectContent>
                        {dados.temas
                          .filter((t) => t.codigo !== 'LIVRE')
                          .map((t) => (
                            <SelectItem key={t.id} value={t.id}>
                              {t.codigo} — {t.nome}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                    {!temaSelecionado && (
                      <span className="text-xs text-muted-foreground">
                        Cadastre um tema primeiro (o LIVRE não tem modelos).
                      </span>
                    )}
                  </div>
                  <table className="w-full text-sm">
                    {cabecalho('Arte', 'Número', 'Nome', 'Situação')}
                    <tbody>
                      {dados.modelos
                        .filter((m) => m.tema === temaSelecionado && casa(m.numero, m.nome))
                        .map((m: ModeloSku) => {
                          const url = urlImagemModelo(m)
                          return (
                            <tr key={m.id} className="border-t">
                              <td className="px-3 py-2">
                                {url ? (
                                  <img
                                    src={url}
                                    alt={m.nome}
                                    className="h-10 w-10 rounded object-cover"
                                    loading="lazy"
                                  />
                                ) : (
                                  <div className="h-10 w-10 rounded bg-muted" />
                                )}
                              </td>
                              <td className="px-3 py-2 font-mono">
                                M{String(m.numero).padStart(2, '0')}
                              </td>
                              <td className="px-3 py-2">{m.nome}</td>
                              <td className="px-3 py-2">{situacao(m.ativo)}</td>
                              <td className="px-3 py-2">
                                <Acoes
                                  abaAlvo="modelos"
                                  registro={m}
                                  rotulo={`o modelo ${m.numero} de ${temaPorId.get(m.tema)?.codigo ?? ''}`}
                                />
                              </td>
                            </tr>
                          )
                        })}
                    </tbody>
                  </table>
                </TabsContent>

                <TabsContent value="quantidades" className="m-0">
                  <p className="border-b p-3 text-xs text-muted-foreground">
                    Tamanhos de pacote aceitos nos anúncios do tema LIVRE (viram o -Qnn do SKU).
                  </p>
                  <table className="w-full text-sm">
                    {cabecalho('Quantidade', 'No SKU', 'Situação')}
                    <tbody>
                      {dados.quantidades
                        .filter((q) => casa(q.numero))
                        .map((q: QuantidadeSku) => (
                          <tr key={q.id} className="border-t">
                            <td className="px-3 py-2">{q.numero}</td>
                            <td className="px-3 py-2 font-mono">
                              Q{String(q.numero).padStart(2, '0')}
                            </td>
                            <td className="px-3 py-2">{situacao(q.ativo)}</td>
                            <td className="px-3 py-2">
                              <Acoes
                                abaAlvo="quantidades"
                                registro={q}
                                rotulo={`a quantidade ${q.numero}`}
                              />
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </TabsContent>
              </>
            )}
          </CardContent>
        </Card>
      </Tabs>

      <Dialog open={!!edicao} onOpenChange={(aberto) => !aberto && setEdicao(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {edicao?.id ? 'Editar' : 'Novo'}{' '}
              {
                { temas: 'tema', tipos: 'tipo', modelos: 'modelo', quantidades: 'quantidade' }[
                  edicao?.aba ?? 'temas'
                ]
              }
            </DialogTitle>
          </DialogHeader>
          {edicao && (
            <div className="space-y-3">
              {avisoTrava && (
                <p className="rounded bg-amber-50 px-3 py-2 text-xs text-amber-800">{avisoTrava}</p>
              )}

              {(edicao.aba === 'temas' || edicao.aba === 'tipos') && (
                <div className="grid grid-cols-[120px_1fr] gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="cs-codigo">Código</Label>
                    <Input
                      id="cs-codigo"
                      value={edicao.valores.codigo}
                      maxLength={edicao.aba === 'temas' ? 8 : 5}
                      disabled={travado || edicao.valores.codigo === 'LIVRE'}
                      onChange={(e) => setValor('codigo', e.target.value.toUpperCase())}
                      className="font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="cs-nome">Nome</Label>
                    <Input
                      id="cs-nome"
                      value={edicao.valores.nome}
                      onChange={(e) => setValor('nome', e.target.value)}
                    />
                  </div>
                </div>
              )}

              {edicao.aba === 'tipos' && (
                <>
                  <div className="grid grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <Label>Peça</Label>
                      <Select
                        value={edicao.valores.peca}
                        onValueChange={(v) => setValor('peca', v)}
                      >
                        <SelectTrigger className="h-9">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="rosto">Rosto</SelectItem>
                          <SelectItem value="banho">Banho</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="col-span-2 space-y-1">
                      <Label>Origem</Label>
                      <Select
                        value={edicao.valores.origem}
                        onValueChange={(v) => setValor('origem', v)}
                      >
                        <SelectTrigger className="h-9">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {(['fornecedor', 'catalogo', 'personalizado'] as const).map((o) => (
                            <SelectItem key={o} value={o}>
                              {ROTULO_ORIGEM[o]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="cs-gram">Gramatura (g/m², opcional)</Label>
                    <Input
                      id="cs-gram"
                      type="number"
                      min={0}
                      value={edicao.valores.gramatura_gm2 ?? ''}
                      onChange={(e) => setValor('gramatura_gm2', e.target.value)}
                    />
                  </div>
                  <label className="flex items-center justify-between gap-3 text-sm">
                    <span>Tem modelo (o SKU leva -Mnn)</span>
                    <Switch
                      checked={!!edicao.valores.tem_modelo}
                      disabled={travado}
                      onCheckedChange={(v) => setValor('tem_modelo', v)}
                    />
                  </label>
                  <label className="flex items-center justify-between gap-3 text-sm">
                    <span>Exige arte do cliente</span>
                    <Switch
                      checked={!!edicao.valores.exige_arte_cliente}
                      onCheckedChange={(v) => setValor('exige_arte_cliente', v)}
                    />
                  </label>
                </>
              )}

              {edicao.aba === 'modelos' && (
                <>
                  <p className="text-xs text-muted-foreground">
                    Tema: <strong>{temaPorId.get(edicao.valores.tema)?.codigo}</strong> — o modelo
                    vale para todos os tipos com modelo deste tema.
                  </p>
                  <div className="grid grid-cols-[100px_1fr] gap-3">
                    <div className="space-y-1">
                      <Label htmlFor="cs-num">Número</Label>
                      <Input
                        id="cs-num"
                        type="number"
                        min={1}
                        max={99}
                        disabled={travado}
                        value={edicao.valores.numero}
                        onChange={(e) => setValor('numero', e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="cs-mnome">Nome da arte</Label>
                      <Input
                        id="cs-mnome"
                        value={edicao.valores.nome}
                        onChange={(e) => setValor('nome', e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="cs-img">Imagem da arte (JPG, PNG ou WEBP, até 5 MB)</Label>
                    <Input
                      id="cs-img"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) =>
                        setEdicao((ed) =>
                          ed ? { ...ed, arquivo: e.target.files?.[0] ?? null } : ed,
                        )
                      }
                    />
                  </div>
                </>
              )}

              {edicao.aba === 'quantidades' && (
                <div className="space-y-1">
                  <Label htmlFor="cs-qtd">Quantidade no pacote</Label>
                  <Input
                    id="cs-qtd"
                    type="number"
                    min={1}
                    max={99}
                    disabled={travado}
                    value={edicao.valores.numero}
                    onChange={(e) => setValor('numero', e.target.value)}
                  />
                </div>
              )}

              <label className="flex items-center justify-between gap-3 text-sm">
                <span>Ativo (desativado não aparece para produtos novos)</span>
                <Switch
                  checked={!!edicao.valores.ativo}
                  disabled={
                    edicao.aba === 'temas' && edicao.valores.codigo === 'LIVRE' && !!edicao.id
                  }
                  onCheckedChange={(v) => setValor('ativo', v)}
                />
              </label>

              {erroForm && (
                <p className="text-sm text-destructive" role="alert">
                  {erroForm}
                </p>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEdicao(null)} disabled={salvando}>
              Cancelar
            </Button>
            <Button onClick={salvar} disabled={salvando}>
              {salvando ? 'Salvando…' : 'Salvar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
