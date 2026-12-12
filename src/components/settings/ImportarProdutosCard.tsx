import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  COLUNAS_IMPORTACAO,
  colunasFaltando,
  dividirEmLotes,
  EXEMPLO_MODELO,
  lerLinhasPlanilha,
  type LinhaImportacao,
} from '@/lib/importacaoProdutos'
import {
  gravarImportacao,
  ImportacaoProdutosError,
  simularImportacao,
  type ResultadoLinhaImportacao,
} from '@/services/produtosImportar'

/**
 * Importação de produtos por planilha (ETAPA 5, fase 2). Visível para admin e
 * gestor. Fluxo: escolher o arquivo → o servidor valida (simulação) → prévia
 * com SKU e erro por linha → "Importar" só libera sem nenhum erro → grava em
 * lotes de 100 (cada lote é tudo ou nada).
 */
interface LinhaPrevia {
  entrada: LinhaImportacao
  resultado: ResultadoLinhaImportacao
}

export function ImportarProdutosCard() {
  const inputRef = useRef<HTMLInputElement>(null)
  const [arquivo, setArquivo] = useState('')
  const [previa, setPrevia] = useState<LinhaPrevia[]>([])
  const [validando, setValidando] = useState(false)
  const [gravando, setGravando] = useState(false)
  const [feitos, setFeitos] = useState(0)
  const [mensagem, setMensagem] = useState<string | null>(null)

  const comErro = previa.filter((p) => p.resultado.erro)
  const podeImportar = previa.length > 0 && comErro.length === 0 && !validando && !gravando

  async function baixarModelo() {
    const XLSX = await import('xlsx')
    const wb = XLSX.utils.book_new()
    const ws = XLSX.utils.json_to_sheet(EXEMPLO_MODELO, { header: [...COLUNAS_IMPORTACAO] })
    XLSX.utils.book_append_sheet(wb, ws, 'produtos')
    XLSX.writeFile(wb, 'modelo-importacao-produtos.xlsx')
  }

  async function escolherArquivo(ev: React.ChangeEvent<HTMLInputElement>) {
    const file = ev.target.files?.[0]
    if (!file) return
    setArquivo(file.name)
    setPrevia([])
    setMensagem(null)
    setValidando(true)
    try {
      const XLSX = await import('xlsx')
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' })
      const ws = wb.Sheets[wb.SheetNames[0]]
      const cabecalho = (XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1 })[0] || []).map(
        String,
      )
      const faltando = colunasFaltando(cabecalho)
      if (faltando.length > 0) {
        setMensagem(`Colunas faltando na planilha: ${faltando.join(', ')}. Use o modelo.`)
        return
      }
      const linhas = lerLinhasPlanilha(
        XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' }),
      )
      if (linhas.length === 0) {
        setMensagem('A planilha não tem linhas preenchidas.')
        return
      }
      const resultado: LinhaPrevia[] = []
      for (const lote of dividirEmLotes(linhas)) {
        const sim = await simularImportacao(lote)
        lote.forEach((entrada, i) => resultado.push({ entrada, resultado: sim.linhas[i] }))
      }
      setPrevia(resultado)
      const erros = resultado.filter((p) => p.resultado.erro).length
      setMensagem(
        erros > 0
          ? `${erros} de ${resultado.length} linhas com erro. Corrija na planilha e escolha o arquivo de novo.`
          : `${resultado.length} linhas prontas para importar.`,
      )
    } catch (err) {
      setMensagem(err instanceof Error ? err.message : 'Não foi possível ler a planilha.')
    } finally {
      setValidando(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  async function importar() {
    if (!podeImportar) return
    setGravando(true)
    setFeitos(0)
    setMensagem(null)
    let criados = 0
    try {
      for (const lote of dividirEmLotes(previa.map((p) => p.entrada))) {
        const r = await gravarImportacao(lote)
        criados += r.criados
        setFeitos((f) => f + lote.length)
      }
      setMensagem(`Importação concluída: ${criados} produtos criados.`)
      setPrevia([])
      setArquivo('')
    } catch (err) {
      if (err instanceof ImportacaoProdutosError && err.linhas.length > 0) {
        const porLinha = new Map(err.linhas.map((l) => [l.linha, l]))
        setPrevia((atual) =>
          atual.map((p) => ({ ...p, resultado: porLinha.get(p.entrada.linha) ?? p.resultado })),
        )
      }
      setMensagem(
        `${criados > 0 ? `${criados} produtos já foram criados nos lotes anteriores. ` : ''}${
          err instanceof Error ? err.message : 'Falha na importação.'
        }`,
      )
    } finally {
      setGravando(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Importar produtos</CardTitle>
        <p className="text-xs text-muted-foreground">
          Cadastro em massa por planilha. O SKU é montado pelo sistema; nada é gravado enquanto
          houver erro.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={baixarModelo} disabled={gravando}>
            Baixar modelo
          </Button>
          <Button
            variant="outline"
            onClick={() => inputRef.current?.click()}
            disabled={validando || gravando}
          >
            {validando ? 'Validando…' : 'Escolher planilha'}
          </Button>
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            onChange={escolherArquivo}
          />
          <Button onClick={importar} disabled={!podeImportar}>
            {gravando ? `Importando ${feitos} de ${previa.length}…` : 'Importar'}
          </Button>
        </div>

        {arquivo && <p className="text-xs text-muted-foreground">Arquivo: {arquivo}</p>}
        {mensagem && (
          <p className={`text-sm ${comErro.length > 0 ? 'text-destructive' : ''}`} role="status">
            {mensagem}
          </p>
        )}

        {previa.length > 0 && (
          <div className="max-h-96 overflow-auto rounded-lg border">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-muted text-left">
                <tr>
                  <th className="px-2 py-1">Linha</th>
                  <th className="px-2 py-1">SKU</th>
                  <th className="px-2 py-1">Nome</th>
                  <th className="px-2 py-1">Forma</th>
                  <th className="px-2 py-1">Situação</th>
                </tr>
              </thead>
              <tbody>
                {previa.map((p) => (
                  <tr key={p.entrada.linha} className="border-t">
                    <td className="px-2 py-1">{p.entrada.linha}</td>
                    <td className="px-2 py-1 font-mono">{p.resultado.sku || '—'}</td>
                    <td className="px-2 py-1">{p.entrada.nome}</td>
                    <td className="px-2 py-1">{p.resultado.forma || '—'}</td>
                    <td className={`px-2 py-1 ${p.resultado.erro ? 'text-destructive' : ''}`}>
                      {p.resultado.erro || 'ok'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
