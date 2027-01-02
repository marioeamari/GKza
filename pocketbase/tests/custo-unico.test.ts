// Custo único (hook custo_unico.js) num PocketBase de verdade: mudar o custo do
// item de base muda produto, kit, combo e a próxima produção; o passado fica.
// Só dados inventados, prefixo CU.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import pb from '@/lib/pocketbase/client'
import { calcularCustoBaseProduto } from '@/lib/precificacao/calculo'
import { fornecedoresService } from '@/services/fornecedores'
import { producaoService } from '@/services/producao'

const URL_PB = process.env.PB_TEST_BASE_URL!
let token = ''
let forn: any
let canal: any

const criar = (c: string, d: object) => pb.collection(c).create<any>(d)
const ler = (c: string, id: string) => pb.collection(c).getOne<any>(id)
const base = (nome: string, custo: number, tipo = 'revenda') =>
  criar('produtos_base', { nome, tipo, fornecedor: forn.id, custo_unitario: custo, ativo: true })
const linha = (b: any, qtd = 1, extra = {}) => ({
  codigo: 'C0', descricao: b.nome, qtd, custo_unitario: b.custo_unitario, insumo_id: b.id, ...extra,
})
async function produto(sku: string, dados: Record<string, any>) {
  const prod = await criar('produtos', {
    nome: sku, sku, classificacao: dados.tipo || 'revenda', status: 'ativo',
    base_origem: dados.base_origem, custo_aquisicao: dados.custo_aquisicao_unitario, composicao: dados.composicao || [],
  })
  return criar('prec_produtos', { nome: sku, sku, tipo: 'revenda', status: 'ativo', origem_id: prod.id, composicao: [], ...dados })
}
async function kit(sku: string, tipo: string, itens: object[], dados = {}) {
  const pai = await criar('prec_produtos', { nome: sku, sku, tipo, status: 'ativo', composicao: [], ...dados })
  const k = await criar('prec_kits', { produto_pai: pai.id, itens, custos_adicionais: [] })
  return { pai, k }
}
const aprovado = (p: string, lucro = 5) =>
  criar('prec_precificacoes', {
    produto: p, canal: canal.id, versao: 1, premissas: { t: 1 }, resultado: { lucro_liquido: lucro },
    status: 'aprovada', preco_aprovado: 50, aprovado_em: new Date().toISOString(),
  })
const situacao = async (id: string) => (await ler('prec_precificacoes', id)).status
/** O custo que as telas mostram, calculado com o código das telas. */
async function custoNaTela(id: string): Promise<number> {
  const p = await ler('prec_produtos', id)
  const k = (await pb.collection('prec_kits').getFullList<any>({ filter: pb.filter('produto_pai = {:p}', { p: id }) }))[0]
  return calcularCustoBaseProduto({ ...p, kit_itens: k?.itens, kit_custos_adicionais: k?.custos_adicionais }).custo_total
}
async function sincronizar(simular: boolean, t = token) {
  const r = await fetch(`${URL_PB}/backend/v1/custos/sincronizar`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: t }, body: JSON.stringify({ simular }),
  })
  return { status: r.status, json: await r.json() }
}
async function entrar(role: string) {
  const email = `cu-${role}@example.invalid`
  await criar('users', { email, password: 'senha-falsa-123', passwordConfirm: 'senha-falsa-123', role, active: true })
  const r = await fetch(`${URL_PB}/api/collections/users/auth-with-password`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identity: email, password: 'senha-falsa-123' }),
  })
  return (await r.json()).token as string
}

beforeAll(async () => {
  pb.baseURL = URL_PB
  pb.autoCancellation(false)
  pb.authStore.save(process.env.PB_TEST_SUPER_TOKEN!)
  token = await entrar('gestor')
  forn = await criar('fornecedores', { razao_social: 'CU Eduardo', nome_fantasia: 'CU Eduardo' })
  canal = await criar('prec_canais', { nome: 'CU Canal', tipo: 'marketplace', ativo: true })
}, 60000)
afterAll(() => pb.authStore.clear())

describe('mudar o custo do item de base', () => {
  it('chega ao produto, ao kit e ao combo, e os preços aprovados pedem nova aprovação', async () => {
    const leve = await base('CU Toalha leve', 10)
    const saco = await base('CU Saco', 1, 'embalagem')
    const p = await produto('CU-LEVE', { base_origem: leve.id, custo_aquisicao_unitario: 10, composicao: [linha(saco)] })
    const outro = await produto('CU-OUTRO', { custo_aquisicao_unitario: 7 })
    const k1 = await kit('CU-KIT5', 'kit', [{ produto_id: leve.id, nome: 'leve', qtd_efetiva: 5, custo_unitario: 10 }], { composicao: [linha(saco)] })
    const k2 = await kit('CU-KIT2', 'kit', [{ produto_id: p.id, nome: 'p', qtd_efetiva: 2, custo_unitario: 11 }])
    const combo = await kit('CU-COMBO', 'combo', [
      { produto_id: k2.pai.id, nome: 'k2', qtd_efetiva: 1, custo_unitario: 22 },
      { produto_id: outro.id, nome: 'o', qtd_efetiva: 1, custo_unitario: 7 },
    ])
    const ids = [p.id, k1.pai.id, k2.pai.id, combo.pai.id]
    expect(await Promise.all(ids.map(custoNaTela))).toEqual([11, 51, 22, 29])
    const precos = await Promise.all(ids.map((i) => aprovado(i)))
    const precoOutro = await aprovado(outro.id)

    await pb.collection('produtos_base').update(leve.id, { custo_unitario: 12 })

    expect(await Promise.all(ids.map(custoNaTela))).toEqual([13, 61, 26, 33])
    expect(await Promise.all(precos.map((x) => situacao(x.id)))).toEqual(Array(4).fill('desatualizada'))
    expect(await situacao(precoOutro.id)).toBe('aprovada')
    expect(await ler('produtos', p.origem_id)).toMatchObject({ custo_aquisicao: 12, custo_composicao: 1, custo_total: 13 })
  })

  it('mudar só o nome do item de base não mexe em preço', async () => {
    const b = await base('CU Nome', 4)
    const p = await produto('CU-NOME', { base_origem: b.id, custo_aquisicao_unitario: 4 })
    const c = await aprovado(p.id)
    await pb.collection('produtos_base').update(b.id, { nome: 'CU Nome novo' })
    expect(await situacao(c.id)).toBe('aprovada')
  })

  it('o custo do servidor é igual ao das telas em todos os formatos de produto', async () => {
    const b = await base('CU Insumo', 3, 'insumo')
    const formatos: Record<string, any>[] = [
      { custo_aquisicao_unitario: 10, perda_pct: 10, custo_etiqueta: 0.5, custo_adicional_embalagem: 0.7, composicao: [linha(b, 2)] },
      { custo_aquisicao_unitario: 10, perda_pct: 10, composicao: [linha(b, 2, { perda_pct: 5 })] },
      { custo_aquisicao_unitario: 10, composicao: [linha(b, 1, { categoria_custo: 'embalagem' })], custo_adicional_embalagem: 2 },
      { custo_aquisicao_unitario: 9, composicao: [{ codigo: 'A', descricao: 'Aquisição', qtd: 1, custo_unitario: 9 }, linha(b)] },
      { tipo: 'fabricacao_propria', perda_pct: 20, composicao: [linha(b, 3)] },
      { custo_aquisicao_unitario: 5, despesas_compra: [{ descricao: 'frete', valor: 1.3 }], composicao: [linha(b)] },
    ]
    for (const [i, f] of formatos.entries()) {
      const p = await produto(`CU-F${i}`, f)
      const k = await kit(`CU-FK${i}`, 'kit', [{ produto_id: p.id, nome: 'x', qtd_efetiva: 2, custo_unitario: 0 }])
      await pb.collection('produtos_base').update(b.id, { custo_unitario: 4 + i })
      expect((await ler('prec_kits', k.k.id)).itens[0].custo_unitario, `formato ${i}`).toBe(await custoNaTela(p.id))
    }
  })
})

describe('produção semanal', () => {
  it('regressão: o lançamento novo usa o custo atual do cadastro; o antigo fica com o que foi pago', async () => {
    const b = await base('CU Leve Eduardo', 10)
    // cadastro antigo do fornecedor, congelado em 10: era ele que a tela lia
    await criar('fornecedores_produtos', { fornecedor: forn.id, descricao: 'CU Leve Eduardo', preco_custo_unitario: 10, ativo: true })
    const novo = () =>
      producaoService.criarRegistro({
        fornecedorId: forn.id, fornecedorNome: 'CU Eduardo', dataInicioCompra: '2026-12-21', dataFimCompra: '2026-12-26',
        dataInicioSaques: '2026-12-28', dataFimSaques: '2026-12-31',
      })
    const lancar = async (registro: string) => {
      const item = (await producaoService.listarProdutosDoFornecedor(forn.id)).filter((x) => x.descricao === 'CU Leve Eduardo')
      expect(item).toHaveLength(1)
      return producaoService.adicionarProdutosDoCatalogo(registro, [{ nome: item[0].descricao, custo_unitario: item[0].preco_custo_unitario }])
    }
    const antigo = (await novo()).registro.id
    expect((await lancar(antigo))[0].custo_unitario).toBe(10)
    await pb.collection('produtos_base').update(b.id, { custo_unitario: 11.5 })
    expect((await lancar((await novo()).registro.id))[0].custo_unitario).toBe(11.5)
    expect((await producaoService.carregarRegistroCompleto(antigo)).produtos[0].custo_unitario).toBe(10)
  })
})

describe('cartão do fornecedor em Produtos & Kits', () => {
  it('regressão: os itens do fornecedor vêm com o nome', async () => {
    const b = await base('CU Nome no cartao', 3)
    expect(await fornecedoresService.listTodosProdutos()).toContainEqual({
      id: b.id,
      fornecedor: forn.id,
      descricao: 'CU Nome no cartao',
    })
  })
})

describe('o passado não muda', () => {
  it('venda já registrada guarda o lucro do dia', async () => {
    const b = await base('CU Venda', 10)
    const p = await produto('CU-VENDA', { base_origem: b.id, custo_aquisicao_unitario: 10 })
    await aprovado(p.id, 8)
    await fetch(`${URL_PB}/backend/v1/lucro/importar`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: token },
      body: JSON.stringify({ vendas: [{ data_venda: '2026-12-30', canal: 'CU Canal', pedido: 'CU-1', sku: 'CU-VENDA', quantidade: 2 }] }),
    })
    await pb.collection('produtos_base').update(b.id, { custo_unitario: 14 })
    expect(await pb.collection('lucro_vendas').getFirstListItem("pedido = 'CU-1'")).toMatchObject({ situacao: 'ok', lucro_total: 16 })
  })
})

describe('acertar o que já estava defasado', () => {
  it('simular só mostra; aplicar corrige; de novo não acha nada; só admin ou gestor', async () => {
    const b = await base('CU Defasada', 15)
    const p = await produto('CU-DEF', { base_origem: b.id, custo_aquisicao_unitario: 10 })
    const k = await kit('CU-DEFKIT', 'kit', [{ produto_id: p.id, nome: 'p', qtd_efetiva: 3, custo_unitario: 10 }])
    const c = await aprovado(p.id)
    const nossos = (r: any) => r.json.produtos.filter((x: any) => x.sku.startsWith('CU-DEF'))
    const sim = await sincronizar(true)
    expect(nossos(sim)).toEqual([
      { sku: 'CU-DEF', nome: 'CU-DEF', antes: 10, depois: 15, precos: 1 },
      { sku: 'CU-DEFKIT', nome: 'CU-DEFKIT', antes: 30, depois: 45, precos: 0 },
    ])
    expect(await custoNaTela(p.id)).toBe(10)
    expect(await situacao(c.id)).toBe('aprovada')
    expect((await sincronizar(true, await entrar('visualizador'))).status).toBe(403)
    expect(nossos(await sincronizar(false))).toHaveLength(2)
    expect(await custoNaTela(p.id)).toBe(15)
    expect(await custoNaTela(k.pai.id)).toBe(45)
    expect(await situacao(c.id)).toBe('desatualizada')
    expect((await sincronizar(true)).json.produtos).toEqual([])
  })
})
