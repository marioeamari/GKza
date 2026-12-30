import pb from '@/lib/pocketbase/client'
import type { PrecProdutoRecord } from '@/types/precificacao'
import type {
  TriagemCenarioInput,
  TriagemFontes,
  TriagemKitItem,
  TriagemMatrizInput,
  TriagemOrcamentoInput,
  TriagemOrcamentoItemInput,
  TriagemProdutoInput,
} from '@/lib/triagemModelo'

/**
 * Carrega (somente leitura) todas as fontes do painel de Triagem de Produtos.
 * Cálculo de status é feito no cliente a cada carregamento.
 *
 * ETAPA 2 — VELOCIDADE (v0.0.336+): cada getFullList pede só os campos que
 * avaliarProdutoTriagem e os cards realmente usam (fields mínimos); canais não
 * vêm mais por expand dos cenários (uma lista enxuta de prec_canais alimenta o
 * mapa canalNome); cenários/matriz/itens só paginam o necessário; e o resultado
 * fica em cache em memória por 60 segundos — invalidado por invalidarCacheTriagem()
 * sempre que produto, cenário, matriz, legenda ou kit for salvo (services/
 * precificacao.ts e services/produtos.ts).
 *
 * Regra da foto (protocolo acordado): para cada espelho prec_produtos injeta
 * imagem_produtos / fornecedor_produto_id / fornecedor_produto_imagem com o
 * nome REAL do arquivo no registro dono dele — o `imagem` do espelho de
 * revenda é um nome fabricado que não corresponde a arquivo físico nenhum.
 */

const DURACAO_CACHE_MS = 60_000

/**
 * Executa uma consulta de leitura da carga da Triagem com retry curto quando o
 * servidor responde 429 (Too Many Requests). A carga inicial dispara ~8
 * consultas em Promise.all; se sobrepuserem outra carga (remount/navegação
 * rápida), algumas podem cair no rate limit — a consulta é refeita 2 vezes
 * (espera de 300ms e 900ms) antes de propagar o erro.
 */
async function comRetry429<T>(consulta: () => Promise<T>): Promise<T> {
  const esperasMs = [300, 900]
  for (let tentativa = 0; ; tentativa++) {
    try {
      return await consulta()
    } catch (err) {
      const status =
        (err as { status?: number; response?: { status?: number } })?.status ??
        (err as { response?: { status?: number } })?.response?.status
      const podeTentar = tentativa < esperasMs.length && (status === 429 || status === undefined)
      if (!podeTentar) throw err
      console.warn(
        `[Triagem] Consulta recebeu ${status === 429 ? 'HTTP 429' : 'erro de rede'}; tentando novamente em ${esperasMs[tentativa]}ms...`,
      )
      await new Promise((r) => setTimeout(r, esperasMs[tentativa]))
    }
  }
}

type FontesTriagem = {
  produtos: TriagemProdutoInput[]
  fontes: TriagemFontes
}

let cacheTriagem: { dados: FontesTriagem; expiraEm: number } | null = null
// Promessa da carga EM ANDAMENTO: chamadas simultâneas (remount, navegação
// rápida, StrictMode) compartilham a MESMA promessa em vez de disparar outra
// carga completa (~8 consultas) — proteção extra contra 429 junto ao comRetry429.
let cargaEmAndamento: Promise<FontesTriagem> | null = null

/** Descarta o cache da Triagem (chamar após salvar produto/cenário/matriz/kit). */
export function invalidarCacheTriagem(): void {
  cacheTriagem = null
  // Nova chamada após invalidar deve reler o banco, não receber a promessa
  // da carga antiga (que pode trazer dados já alterados).
  cargaEmAndamento = null
}

export async function carregarFontesTriagem(): Promise<FontesTriagem> {
  if (cacheTriagem && Date.now() < cacheTriagem.expiraEm) {
    return cacheTriagem.dados
  }
  // Segunda chamada enquanto a primeira carrega: devolve a MESMA promessa.
  if (cargaEmAndamento) {
    return cargaEmAndamento
  }
  const carga = carregarFontesTriagemDoBanco()
  cargaEmAndamento = carga
  try {
    const dados = await carga
    // Só guarda se ninguém invalidou o cache no meio: senão a carga antiga
    // voltaria a aparecer por 60 s depois de salvar um produto.
    if (cargaEmAndamento === carga) {
      cacheTriagem = { dados, expiraEm: Date.now() + DURACAO_CACHE_MS }
    }
    return dados
  } finally {
    // Terminou (com sucesso ou erro): a próxima chamada decide sozinha.
    if (cargaEmAndamento === carga) cargaEmAndamento = null
  }
}

async function carregarFontesTriagemDoBanco(): Promise<FontesTriagem> {
  const [produtos, produtosBase, canais, cenarios, matriz, orcamentoItens, orcamentos, kits] =
    await Promise.all([
      comRetry429(() =>
        pb
          .collection('prec_produtos')
          .getFullList<
            Pick<
              PrecProdutoRecord,
              | 'id'
              | 'nome'
              | 'sku'
              | 'tipo'
              | 'categoria'
              | 'status'
              | 'imagem'
              | 'origem_id'
              | 'base_origem'
              | 'fornecedor_produto'
              | 'composicao'
              | 'custo_aquisicao_unitario'
              | 'qtd_por_kit'
              | 'created'
              | 'updated'
              | 'tema'
              | 'tipo_produto'
              | 'curva'
              | 'fora_padrao'
            > & { expand?: { fornecedor_produto?: { imagem?: string } } }
          >({
            sort: 'nome',
            // Espelhos inativos não aparecem na Triagem (filtro no servidor).
            filter: pb.filter('status != {:v}', { v: 'inativo' }),
            expand: 'fornecedor_produto',
            fields:
              'id,nome,sku,tipo,categoria,status,imagem,origem_id,base_origem,fornecedor_produto,composicao,custo_aquisicao_unitario,qtd_por_kit,created,updated,tema,tipo_produto,curva,fora_padrao,expand.fornecedor_produto.imagem',
          }),
      ),
      comRetry429(() =>
        pb
          .collection('produtos_base')
          .getFullList<{ id: string; nome?: string }>({ fields: 'id,nome' }),
      ),
      // Nomes de canal para os rótulos — substitui o expand 'canal' dos cenários.
      comRetry429(() =>
        pb.collection('prec_canais').getFullList<{ id: string; nome?: string }>({
          fields: 'id,nome',
        }),
      ),
      comRetry429(() =>
        pb.collection('prec_precificacoes').getFullList<TriagemCenarioInput>({
          fields: 'id,produto,canal,status,preco_aprovado,aprovado_em,updated,created,modalidade',
        }),
      ),
      comRetry429(() =>
        pb.collection('prec_matriz_classificacoes').getFullList<TriagemMatrizInput>({
          fields: 'id,produto,canal,legenda,expand.legenda.nome,expand.legenda.ativo',
          expand: 'legenda',
        }),
      ),
      comRetry429(() =>
        pb.collection('orcamento_itens').getFullList<
          Pick<TriagemOrcamentoItemInput, 'id' | 'orcamento' | 'quantidade'> & {
            produtos_canais?: Record<string, { produto_id?: string } | undefined>
          }
        >({ fields: 'id,orcamento,produtos_canais,quantidade' }),
      ),
      comRetry429(() =>
        pb
          .collection('orcamentos')
          .getFullList<
            Pick<TriagemOrcamentoInput, 'id' | 'codigo' | 'cliente_nome' | 'created' | 'status'>
          >({ fields: 'id,codigo,cliente_nome,created,status' }),
      ),
      comRetry429(() =>
        pb.collection('prec_kits').getFullList<{
          id: string
          produto_pai?: string
          itens?: TriagemKitItem[]
        }>({ fields: 'id,produto_pai,itens' }),
      ),
    ])

  const basePorOrigem = new Map<string, { id: string; nome?: string }>()
  for (const b of produtosBase) basePorOrigem.set(b.id, { id: b.id, nome: b.nome })

  const canalNome = new Map<string, string>()
  for (const c of canais) {
    if (c.id) canalNome.set(c.id, c.nome || '')
  }

  const cenariosPorProduto = new Map<string, TriagemCenarioInput[]>()
  for (const c of cenarios) {
    const arr = cenariosPorProduto.get(c.produto) || []
    arr.push({
      id: c.id,
      produto: c.produto,
      canal: c.canal,
      status: c.status,
      preco_aprovado: c.preco_aprovado,
      aprovado_em: c.aprovado_em,
      updated: c.updated,
      created: c.created,
      modalidade: c.modalidade,
    })
    cenariosPorProduto.set(c.produto, arr)
  }

  const matrizPorProduto = new Map<string, TriagemMatrizInput[]>()
  for (const m of matriz) {
    const arr = matrizPorProduto.get(m.produto) || []
    arr.push({
      id: m.id,
      produto: m.produto,
      canal: m.canal,
      legenda: m.legenda,
      expand: m.expand?.legenda
        ? { legenda: { ativo: m.expand.legenda?.ativo, nome: m.expand.legenda?.nome } }
        : undefined,
    })
    matrizPorProduto.set(m.produto, arr)
  }

  // orcamento_itens liga o PRODUTO VINCULADO ao produto comercial: o mapa
  // produtos_canais (JSON por canal) traz produto_id por canal de cada item —
  // produto recém-cadastrado sem pedido fica cinza (regra do usuário).
  const orcamentoItensPorProduto = new Map<string, TriagemOrcamentoItemInput[]>()
  const seenItem = new Set<string>()
  for (const it of orcamentoItens) {
    const vinculados = Object.values(it.produtos_canais || {})
    for (const vinc of vinculados) {
      const pid = vinc?.produto_id
      if (!pid) continue
      const key = `${it.id}:${pid}`
      if (seenItem.has(key)) continue
      seenItem.add(key)
      const arr = orcamentoItensPorProduto.get(pid) || []
      arr.push({ id: it.id, orcamento: it.orcamento, quantidade: it.quantidade })
      orcamentoItensPorProduto.set(pid, arr)
    }
  }

  const orcamentosPorId = new Map<string, TriagemOrcamentoInput>()
  for (const o of orcamentos) {
    orcamentosPorId.set(o.id, {
      id: o.id,
      codigo: o.codigo,
      cliente_nome: o.cliente_nome,
      created: o.created,
      status: o.status,
    })
  }

  const kitPorProdutoPai = new Map<string, { itens?: TriagemKitItem[] }>()
  for (const k of kits) {
    if (k.produto_pai) kitPorProdutoPai.set(k.produto_pai, { itens: k.itens })
  }

  const nomeProdutoPorId = new Map<string, string>()
  for (const p of produtos) nomeProdutoPorId.set(p.id, p.nome)

  // Foto real por origem: espelhos com origem_id herdam o arquivo do cadastro
  // de Produto Composto (coleção `produtos`).
  const imagemProdutosPorOrigem = new Map<string, string>()
  const origens = [...new Set(produtos.map((p) => p.origem_id).filter(Boolean))] as string[]
  if (origens.length > 0) {
    const registrosOrigem = await comRetry429(() =>
      pb.collection('produtos').getFullList<{
        id: string
        imagem?: string
      }>({
        fields: 'id,imagem',
      }),
    )
    for (const ro of registrosOrigem) imagemProdutosPorOrigem.set(ro.id, ro.imagem || '')
  }

  // Foto real do catálogo de fornecedor: expand 'fornecedor_produto' na query
  // de prec_produtos traz o registro com o nome REAL do arquivo.
  const produtosComImagem: TriagemProdutoInput[] = produtos.map((p) => ({
    ...p,
    imagem_produtos: p.origem_id
      ? imagemProdutosPorOrigem.get(p.origem_id) || undefined
      : undefined,
    fornecedor_produto_id: p.fornecedor_produto || undefined,
    fornecedor_produto_imagem: p.expand?.fornecedor_produto?.imagem || undefined,
  }))

  return {
    produtos: produtosComImagem,
    fontes: {
      basePorOrigem,
      canalNome,
      nomeProdutoPorId,
      cenariosPorProduto,
      matrizPorProduto,
      orcamentoItensPorProduto,
      orcamentosPorId,
      kitPorProdutoPai,
    },
  }
}
