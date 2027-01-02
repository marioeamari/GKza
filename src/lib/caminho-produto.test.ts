// Regressões do caminho do produto nas telas (30/12/2026). A parte do servidor
// está em pocketbase/tests/caminho-produto.test.ts.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { destinoEtapa, destinoRetomar } from '@/components/triagem/TriagemCards'
import {
  casarSkuComTemaEModelo,
  deduzirQuantidadeKit,
  encontrarProdutoCatalogo,
} from '@/lib/expedicaoShopeeParser'
import pb from '@/lib/pocketbase/client'
import { calcularCustoBaseProduto } from '@/lib/precificacao/calculo'
import { avaliarProdutoTriagem, ETAPAS_TRIAGEM, type TriagemFontes } from '@/lib/triagemModelo'
import { carregarFontesTriagem, invalidarCacheTriagem } from '@/services/triagem'

afterEach(() => {
  vi.restoreAllMocks()
  invalidarCacheTriagem()
})

describe('Retomar daqui leva à tela que resolve a etapa', () => {
  const vazias: TriagemFontes = {
    basePorOrigem: new Map([['b1', { id: 'b1' }]]),
    cenariosPorProduto: new Map(),
    matrizPorProduto: new Map(),
    orcamentoItensPorProduto: new Map(),
    orcamentosPorId: new Map(),
    kitPorProdutoPai: new Map(),
  }
  const cenario = (status: string) =>
    new Map([['p1', [{ id: 'c1', produto: 'p1', canal: 'x', status, preco_aprovado: 10 }]]])
  const destino = (p: object, f: Partial<TriagemFontes> = {}) =>
    destinoRetomar(
      avaliarProdutoTriagem(
        { id: 'p1', nome: 'A', sku: 'GTA-BPESA-M07', tipo: 'revenda', created: '', ...p },
        { ...vazias, ...f },
      ),
    )
  const pronto = { base_origem: 'b1', custo_aquisicao_unitario: 5 }

  it('regressão: cada pendência abre a tela certa, já filtrada pelo SKU', () => {
    expect(destino({})).toBe('/composicao-produtos?sku=GTA-BPESA-M07')
    expect(destino({ tipo: 'kit' })).toBe('/precificacao/produtos?sku=GTA-BPESA-M07')
    expect(destino(pronto)).toBe('/precificacao/comparar?sku=GTA-BPESA-M07')
    expect(destino(pronto, { cenariosPorProduto: cenario('rascunho') })).toBe(
      '/precificacao/aprovados?sku=GTA-BPESA-M07',
    )
    expect(destino(pronto, { cenariosPorProduto: cenario('desatualizada') })).toBe(
      '/precificacao/comparar?sku=GTA-BPESA-M07',
    )
    expect(destino(pronto, { cenariosPorProduto: cenario('aprovada') })).toBe(
      '/precificacao/canais?sku=GTA-BPESA-M07',
    )
  })

  it('cada etapa do Ver detalhe tem a sua tela, esteja pendente ou pronta', () => {
    const rotas = (p: object, f: Partial<TriagemFontes> = {}) => {
      const av = avaliarProdutoTriagem(
        { id: 'p1', nome: 'A', sku: 'A&B 1', tipo: 'revenda', created: '', ...p },
        { ...vazias, ...f },
      )
      return ETAPAS_TRIAGEM.map((e) => destinoEtapa(av, e).rota)
    }
    const s = '?sku=A%26B%201'
    expect(
      rotas(pronto, {
        basePorOrigem: new Map([['b1', { id: 'b1', nome: 'Toalha Leve' }]]),
        cenariosPorProduto: cenario('aprovada'),
      }),
    ).toEqual([
      '/composicao-produtos?aba=base&busca=Toalha%20Leve',
      `/composicao-produtos${s}`,
      `/precificacao/aprovados${s}`,
      `/precificacao/aprovados${s}`,
      `/precificacao/canais${s}`,
      '/precificacao/orcamentos',
      `/lucro${s}`,
    ])
    // nada feito: base e composição na ficha, preço no Comparador
    expect(rotas({}).slice(0, 4)).toEqual([
      `/composicao-produtos${s}`,
      `/composicao-produtos${s}`,
      `/precificacao/comparar${s}`,
      `/precificacao/comparar${s}`,
    ])
    expect(rotas({ tipo: 'kit' })[1]).toBe(`/precificacao/produtos${s}`)
  })
})

describe('expedição com o SKU do sistema', () => {
  it('regressão: -M12 é o modelo 12, não 12 unidades; -Q10 é pacote de 10', () => {
    expect(deduzirQuantidadeKit('GTA-BPESA-M12', '', null).quantidade).toBe(0)
    expect(deduzirQuantidadeKit('LIVRE-RPERS-Q10', '', null).quantidade).toBe(10)
    expect(deduzirQuantidadeKit('LIVRE-RPERS-Q05', '', null).quantidade).toBe(5)
    expect(deduzirQuantidadeKit('FOLHA-ROSTO-M01-Q05', '', null).quantidade).toBe(5)
    // códigos antigos continuam iguais
    expect(deduzirQuantidadeKit('RMickeyMinnie-20', '', null).quantidade).toBe(20)
    expect(deduzirQuantidadeKit('Rosto20', '', null).quantidade).toBe(20)
  })

  it('regressão: o -M01 do SKU não puxa o tema do modelo M01 da expedição', () => {
    const temas = [
      { id: 't1', nome: 'Turma da Mônica', ativo: true },
      { id: 't2', nome: 'GTA', ativo: true },
    ] as any
    const modelos = [{ id: 'm1', codigo: 'M01', nome: 'Mônica', tema: 't1' }]
    expect(casarSkuComTemaEModelo('GTA-BPESA-M01', 'Toalha', temas, modelos).temaId).toBe('t2')
    expect(casarSkuComTemaEModelo('M01-20', 'Toalha', temas, modelos).temaId).toBe('t1')
  })

  it('regressão: apelido com vários códigos encontra o produto', () => {
    const p = {
      id: 'p',
      sku: 'X',
      nome: 'X',
      sku_por_canal: [{ canal: 'todos', sku_externo: 'B197; B198' }],
    }
    expect(encontrarProdutoCatalogo('b198', '', [p as any])?.id).toBe('p')
  })
})

describe('custo e cache', () => {
  it('regressão: fabricação própria só com custo informado não sai com custo zero', () => {
    const p = {
      sku: 'PET',
      nome: 'Pet',
      tipo: 'fabricacao_propria' as const,
      custo_aquisicao_unitario: 5,
    }
    expect(calcularCustoBaseProduto({ ...p, composicao: [] }).custo_total).toBe(5)
    const composicao = [{ codigo: 'C0', descricao: 'Tecido', qtd: 2, custo_unitario: 4 }] as any
    expect(calcularCustoBaseProduto({ ...p, composicao }).custo_total).toBe(8)
  })

  it('regressão: carga antiga da Triagem não volta ao cache depois de salvar um produto', async () => {
    let liberar!: () => void
    const espera = new Promise<void>((r) => (liberar = r))
    let nome = 'antigo'
    vi.spyOn(pb, 'collection').mockImplementation(
      (c: string) =>
        ({
          getFullList: async () => {
            const lista = c === 'prec_produtos' ? [{ id: 'p1', nome }] : []
            if (nome === 'antigo') await espera
            return lista
          },
        }) as any,
    )
    const antiga = carregarFontesTriagem()
    nome = 'novo'
    invalidarCacheTriagem()
    liberar()
    await antiga
    expect((await carregarFontesTriagem()).produtos[0].nome).toBe('novo')
  })
})
