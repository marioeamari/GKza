import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import pb from '@/lib/pocketbase/client'
import {
  FRASE_APAGAR_TODOS_PRODUTOS,
  nomeArquivoExportacao,
  planificarLinhas,
  podeApagarTudo,
} from '@/lib/limpezaProdutos'
import {
  excluirProdutos,
  exportarProdutosLimpeza,
  limparSobras,
  type ExclusaoResultado,
} from '@/services/produtosExcluir'

const CHAVE_EXPORTOU = 'gkza-manutencao-exportou-produtos'
const TAMANHO_LOTE = 100

interface Contagens {
  precProdutos: number
  produtos: number
  produtosBase: number
}

async function contar(colecao: string): Promise<number> {
  const r = await pb.collection(colecao).getList(1, 1, { fields: 'id' })
  return r.totalItems
}

async function lerContagens(): Promise<Contagens> {
  const [precProdutos, produtos, produtosBase] = await Promise.all([
    contar('prec_produtos'),
    contar('produtos'),
    contar('produtos_base'),
  ])
  return { precProdutos, produtos, produtosBase }
}

async function todosIdsPrecProdutos(): Promise<string[]> {
  const ids: string[] = []
  let pagina = 1
  for (;;) {
    const r = await pb.collection('prec_produtos').getList(pagina, 500, { fields: 'id' })
    for (const item of r.items) ids.push(item.id)
    if (pagina >= r.totalPages || r.items.length === 0) break
    pagina++
  }
  return ids
}

export function ManutencaoProdutosCard() {
  const [contagens, setContagens] = useState<Contagens | null>(null)
  const [antes, setAntes] = useState<Contagens | null>(null)
  const [exportouSessao, setExportouSessao] = useState(
    () => sessionStorage.getItem(CHAVE_EXPORTOU) === '1',
  )
  const [exportando, setExportando] = useState(false)
  const [texto, setTexto] = useState('')
  const [apagando, setApagando] = useState(false)
  const [feitos, setFeitos] = useState(0)
  const [total, setTotal] = useState(0)
  const [mensagem, setMensagem] = useState<string | null>(null)
  const [erros, setErros] = useState<string[]>([])

  useEffect(() => {
    lerContagens()
      .then(setContagens)
      .catch(() => setContagens(null))
  }, [])

  async function baixarExportacao() {
    setExportando(true)
    setMensagem(null)
    try {
      const dados = await exportarProdutosLimpeza()
      const XLSX = await import('xlsx')
      const wb = XLSX.utils.book_new()
      const abas: Array<[string, Array<Record<string, unknown>>]> = [
        ['Produtos', dados.produtos],
        ['Compostos', dados.compostos],
        ['Cenarios', dados.cenarios],
        ['Kits', dados.kits],
      ]
      for (const [nome, linhas] of abas) {
        const registros =
          linhas.length > 0 ? planificarLinhas(linhas) : [{ aviso: 'Sem registros' }]
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(registros), nome)
      }
      XLSX.writeFile(wb, nomeArquivoExportacao(new Date()))
      sessionStorage.setItem(CHAVE_EXPORTOU, '1')
      setExportouSessao(true)
    } catch (err) {
      setMensagem(err instanceof Error ? err.message : 'Falha ao exportar os produtos.')
    } finally {
      setExportando(false)
    }
  }

  async function apagarTudo() {
    if (!podeApagarTudo(exportouSessao, texto)) return
    setApagando(true)
    setErros([])
    setMensagem(null)
    setAntes(contagens)
    try {
      const ids = await todosIdsPrecProdutos()
      setTotal(ids.length)
      setFeitos(0)
      let excluidos = 0
      for (let i = 0; i < ids.length; i += TAMANHO_LOTE) {
        const lote = ids.slice(i, i + TAMANHO_LOTE)
        const res: ExclusaoResultado = await excluirProdutos(lote, true)
        excluidos += res.excluidos
        setFeitos(Math.min(i + lote.length, ids.length))
        if (res.erros.length > 0) {
          setErros(res.erros.map((e) => `${e.id}: ${e.mensagem}`))
          setMensagem(
            'Exclusão interrompida: um lote teve erros. Os lotes seguintes não foram executados.',
          )
          return
        }
      }
      const sobras = await limparSobras()
      setContagens(await lerContagens())
      setMensagem(
        `Concluído: ${excluidos} produtos excluídos; sobras removidas: ${sobras.produtos_removidos} produtos e ${sobras.grupos_removidos} grupos de triagem.`,
      )
    } catch (err) {
      setMensagem(err instanceof Error ? err.message : 'Falha inesperada na limpeza.')
    } finally {
      setApagando(false)
    }
  }

  const podeApagar = podeApagarTudo(exportouSessao, texto) && !apagando

  return (
    <Card>
      <CardHeader>
        <CardTitle>Manutenção</CardTitle>
        <p className="text-xs text-muted-foreground">
          Ferramentas administrativas de produtos. Exporte antes de qualquer limpeza.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid grid-cols-3 gap-2 text-sm">
          <div>
            <dt className="text-xs text-muted-foreground">Produtos (prec_produtos)</dt>
            <dd className="font-semibold">{contagens?.precProdutos ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Produtos de origem (produtos)</dt>
            <dd className="font-semibold">{contagens?.produtos ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Itens de base (produtos_base)</dt>
            <dd className="font-semibold">{contagens?.produtosBase ?? '—'}</dd>
          </div>
        </dl>

        <div>
          <Button variant="outline" onClick={baixarExportacao} disabled={exportando || apagando}>
            {exportando ? 'Exportando…' : 'Exportar produtos'}
          </Button>
        </div>

        <div className="space-y-2 rounded-xl border border-destructive/40 p-4">
          <Label htmlFor="confirmar-apagar-produtos">
            Para apagar, digite {FRASE_APAGAR_TODOS_PRODUTOS}
          </Label>
          <Input
            id="confirmar-apagar-produtos"
            value={texto}
            onChange={(ev) => setTexto(ev.target.value)}
            autoComplete="off"
            disabled={!exportouSessao || apagando}
          />
          {!exportouSessao && (
            <p className="text-xs text-muted-foreground">
              Exporte os produtos nesta sessão para liberar a exclusão.
            </p>
          )}
          <Button variant="destructive" onClick={apagarTudo} disabled={!podeApagar}>
            Apagar todos os produtos
          </Button>
        </div>

        {apagando && (
          <p className="text-sm" role="status">
            Excluindo: {feitos} de {total} produtos
          </p>
        )}
        {mensagem && (
          <p className="text-sm" role="status">
            {mensagem}
          </p>
        )}
        {antes && contagens && !apagando && (
          <p className="text-xs text-muted-foreground">
            Antes: {antes.precProdutos} produtos · Depois: {contagens.precProdutos} produtos
          </p>
        )}
        {erros.length > 0 && (
          <ul className="list-disc space-y-1 pl-5 text-sm text-destructive" role="alert">
            {erros.map((msg) => (
              <li key={msg}>{msg}</li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
