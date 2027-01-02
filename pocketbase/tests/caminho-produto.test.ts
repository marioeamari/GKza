// O caminho inteiro de um produto (SKU), com os MESMOS serviços das telas, num
// PocketBase de verdade: cadastro → composição → preço → Triagem → venda →
// lucro → exclusão. Só dados inventados, prefixo CP para não colidir.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import pb from '@/lib/pocketbase/client'
import { avaliarProdutoTriagem } from '@/lib/triagemModelo'
import { calcularCustoBaseProduto } from '@/lib/precificacao/calculo'
import { precificacaoService } from '@/services/precificacao'
import { produtosCompostosService } from '@/services/produtos'
import { carregarFontesTriagem, invalidarCacheTriagem } from '@/services/triagem'

const URL_PB = process.env.PB_TEST_BASE_URL!
let tokenGestor = ''
let gestorId = ''
let base: any
let canal: any
let modA: any
let modB: any

async function rota(caminho: string, corpo: unknown): Promise<any> {
  const r = await fetch(`${URL_PB}${caminho}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: tokenGestor },
    body: JSON.stringify(corpo),
  })
  const json = await r.json()
  expect(r.status, JSON.stringify(json)).toBe(200)
  return json
}

const linha = (dados: Record<string, unknown>) => ({
  linha: 1, tema: '', tipo: '', modelo: '', quantidade: 1, sku_fora_padrao: '', nome: '',
  classificacao: 'revenda', base: 'CP Toalha base', custo: '', curva: '', apelidos: '', ...dados,
})
async function cadastrar(dados: Record<string, unknown>): Promise<any> {
  const r = await rota('/backend/v1/produtos/importar', { linhas: [linha(dados)], simular: false })
  return pb.collection('prec_produtos').getFirstListItem(pb.filter('sku = {:s}', { s: r.skus[0] }))
}
const vender = (pedido: string, sku: string, quantidade = 1) =>
  rota('/backend/v1/lucro/importar', {
    vendas: [{ data_venda: '2026-12-30', canal: 'CP Shopee', pedido, sku, quantidade }],
  })
const venda = (pedido: string) =>
  pb.collection('lucro_vendas').getFirstListItem(pb.filter('pedido = {:p}', { p: pedido }))
const cenario = (produto: string, modalidade: string, lucro: number, preco = 50) =>
  precificacaoService.saveCenarioPrecificacao({
    produto, canal: canal.id, modalidade, premissas: { preco_venda: preco } as any,
    resultado: { lucro_liquido: lucro }, status: 'rascunho',
  })
const aprovar = async (produto: string, modalidade: string, lucro: number, preco = 50) => {
  const c = await cenario(produto, modalidade, lucro, preco)
  return precificacaoService.aprovarPreco(c.id, preco, gestorId)
}
async function triagem(id: string) {
  invalidarCacheTriagem()
  const { produtos, fontes } = await carregarFontesTriagem()
  return avaliarProdutoTriagem(produtos.find((p) => p.id === id)!, fontes)
}
/** O mesmo FormData que a tela Composição envia. */
function formulario(prod: any, extra: Record<string, string | File> = {}): FormData {
  const f = new FormData()
  const v: Record<string, any> = {
    nome: prod.nome, classificacao: prod.classificacao, base_origem: prod.base_origem || '',
    sku: prod.sku, unidade: 'un', status: 'ativo', composicao: JSON.stringify(prod.composicao || []),
    custo_aquisicao: String(prod.custo_aquisicao || 0), custo_embalagem: '0', custo_etiqueta: '0',
    perda_pct: '0', ...extra,
  }
  for (const [k, val] of Object.entries(v)) f.append(k, val as any)
  return f
}
const PNG = new File(
  [Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')],
  'foto.png', { type: 'image/png' },
)

beforeAll(async () => {
  pb.baseURL = URL_PB
  vi.stubEnv('VITE_POCKETBASE_URL', URL_PB)
  pb.autoCancellation(false)
  const sup = process.env.PB_TEST_SUPER_TOKEN!
  pb.authStore.save(sup)
  const u = await pb.collection('users').create({
    email: 'cp-gestor@example.invalid', password: 'senha-falsa-123', passwordConfirm: 'senha-falsa-123',
    role: 'gestor', active: true,
  })
  gestorId = u.id
  const forn = await pb.collection('fornecedores').create({ razao_social: 'CP Fornecedor', nome_fantasia: 'CP Fornecedor' })
  base = await pb.collection('produtos_base').create({ nome: 'CP Toalha base', tipo: 'revenda', fornecedor: forn.id, custo_unitario: 12, ativo: true })
  const tema = await pb.collection('prod_temas').create({ codigo: 'CPGTA', nome: 'CP GTA', ativo: true })
  await pb.collection('prod_tipos').create({ codigo: 'CPB', nome: 'CP banho', peca: 'banho', origem: 'catalogo', tem_modelo: true, ativo: true })
  for (const n of [12, 13, 14, 15, 16, 17]) await pb.collection('prod_modelos').create({ tema: tema.id, numero: n, nome: `CP ${n}`, ativo: true })
  canal = await pb.collection('prec_canais').create({ nome: 'CP Shopee', tipo: 'marketplace', ativo: true })
  modA = await pb.collection('prec_canal_modalidades').create({ canal: canal.id, nome: 'CP A', ativo: true })
  modB = await pb.collection('prec_canal_modalidades').create({ canal: canal.id, nome: 'CP B', ativo: true })
  await pb.collection('users').authWithPassword('cp-gestor@example.invalid', 'senha-falsa-123')
  tokenGestor = pb.authStore.token
}, 60000)
afterAll(() => {
  pb.authStore.clear()
  vi.unstubAllEnvs()
})

describe('caminho do produto: cadastro e custo', () => {
  it('fabricação própria cadastrada com custo digitado mantém esse custo na precificação', async () => {
    const p = await cadastrar({ sku_fora_padrao: 'CP-PET-1', nome: 'CP Comedouro', classificacao: 'fabricacao_propria', base: '', custo: '5' })
    expect(calcularCustoBaseProduto(p).custo_total).toBe(5)
  })

  it('foto e composição salvas na tela Composição chegam à precificação', async () => {
    const p = await cadastrar({ tema: 'CPGTA', tipo: 'CPB', modelo: 12, nome: 'CP GTA 12' })
    const prod = await pb.collection('produtos').getOne(p.origem_id)
    const composicao = JSON.stringify([{ id: 'C0', codigo: 'C0', descricao: 'Estampa', qtd: 1, custo_unitario: 8 }])
    await produtosCompostosService.save(formulario(prod, { composicao, imagem: PNG }), prod.id)
    const depois = await pb.collection('prec_produtos').getOne(p.id)
    expect(depois.composicao).toHaveLength(1)
    expect(calcularCustoBaseProduto(depois as any).custo_total).toBe(20)
    expect((await pb.collection('produtos').getOne(prod.id)).custo_total).toBe(20)
  })

  it('mudar o custo na Composição marca o preço aprovado como desatualizado; mudar só o nome não', async () => {
    const p = await cadastrar({ tema: 'CPGTA', tipo: 'CPB', modelo: 13, nome: 'CP GTA 13' })
    const c = await aprovar(p.id, modA.id, 10)
    const prod = await pb.collection('produtos').getOne(p.origem_id)
    await produtosCompostosService.save(formulario({ ...prod, nome: 'CP GTA 13 novo' }), prod.id)
    expect((await pb.collection('prec_precificacoes').getOne(c.id)).status).toBe('aprovada')
    const composicao = JSON.stringify([{ id: 'C0', codigo: 'C0', descricao: 'Estampa', qtd: 1, custo_unitario: 8 }])
    await produtosCompostosService.save(formulario(prod, { composicao }), prod.id)
    expect((await pb.collection('prec_precificacoes').getOne(c.id)).status).toBe('desatualizada')
  })

  it('falha ao espelhar na precificação aparece como erro, não como sucesso', async () => {
    await cadastrar({ sku_fora_padrao: 'CP-DUP', nome: 'CP Dup' })
    await expect(
      produtosCompostosService.save(formulario({ nome: 'CP outro', classificacao: 'revenda', base_origem: base.id, sku: 'CP-DUP', custo_aquisicao: 3 })),
    ).rejects.toThrow(/CP-DUP/)
    expect(await pb.collection('produtos').getFullList({ filter: "nome = 'CP outro'" })).toHaveLength(0)
  })
})

describe('produto de revenda: compra e venda num cadastro só', () => {
  const nova = (dados: object) => linha({ base: '', base_fornecedor: base.fornecedor, custo: '4,5', ...dados })
  const gravar = (l: object) =>
    fetch(`${URL_PB}/backend/v1/produtos/importar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: tokenGestor },
      body: JSON.stringify({ linhas: [l], simular: false }),
    })
  const compras = (nome: string) =>
    pb.collection('produtos_base').getFullList<any>({ filter: pb.filter('nome = {:n}', { n: nome }) })

  it('cria o item de compra e o produto de venda, que já aparece na Triagem', async () => {
    const r = await (await gravar(nova({ tema: 'CPGTA', tipo: 'CPB', modelo: 16, nome: 'CP Folha' }))).json()
    expect(r.skus).toEqual(['CPGTA-CPB-M16'])
    const [item] = await compras('CP Folha')
    expect(item).toMatchObject({ tipo: 'revenda', fornecedor: base.fornecedor, custo_unitario: 4.5, ativo: true })
    const p = await pb.collection('prec_produtos').getFirstListItem("sku = 'CPGTA-CPB-M16'")
    expect(p).toMatchObject({ base_origem: item.id, custo_aquisicao_unitario: 4.5 })
    const av = await triagem(p.id)
    expect(av.etapas.base.status).toBe('verde')
    expect(av.etapas.composicao.status).toBe('verde')
    // item já comprado ganha outro SKU de venda, pelo id
    const kit = await (await gravar(linha({ base: '', base_id: item.id, sku_fora_padrao: 'CP-FOLHA-Q05', quantidade: 5, nome: 'CP Folha kit 5' }))).json()
    expect(kit.skus).toEqual(['CP-FOLHA-Q05'])
    expect(await compras('CP Folha')).toHaveLength(1)
  })

  it('kit com tema leva a quantidade no fim do SKU e soma o custo das unidades', async () => {
    const [item] = await compras('CP Folha')
    const kit = linha({ base: '', base_id: item.id, tema: 'CPGTA', tipo: 'CPB', modelo: 16, quantidade: 5, nome: 'CP Kit 5 folha', apelidos: '5-cp-folha' })
    if (!(await pb.collection('prod_quantidades').getFullList({ filter: 'numero = 5' })).length) {
      pb.authStore.save(process.env.PB_TEST_SUPER_TOKEN!)
      await pb.collection('prod_quantidades').create({ numero: 5, ativo: true })
      pb.authStore.save(tokenGestor)
    }
    expect((await (await gravar(kit)).json()).skus).toEqual(['CPGTA-CPB-M16-Q05'])
    const p = await pb.collection('prec_produtos').getFirstListItem("sku = 'CPGTA-CPB-M16-Q05'")
    expect(p).toMatchObject({ tipo: 'kit', qtd_por_kit: 5 })
    const k = await pb.collection('prec_kits').getFirstListItem<any>(pb.filter('produto_pai = {:p}', { p: p.id }))
    expect(calcularCustoBaseProduto({ ...p, kit_itens: k.itens } as any).custo_total).toBe(22.5)
    // salvar o kit de novo não muda o SKU
    await pb.collection('prec_produtos').update(p.id, { nome: 'CP Kit 5 folha novo' })
    expect((await pb.collection('prec_produtos').getOne(p.id)).sku).toBe('CPGTA-CPB-M16-Q05')
    // a venda com o código antigo do canal cai no kit
    await vender('CP-KIT', '5-CP-FOLHA')
    expect((await venda('CP-KIT')).produto).toBe(p.id)
    // quantidade em uso não pode ser excluída
    pb.authStore.save(process.env.PB_TEST_SUPER_TOKEN!)
    const q = await pb.collection('prod_quantidades').getFirstListItem('numero = 5')
    await expect(pb.collection('prod_quantidades').delete(q.id)).rejects.toThrow()
    pb.authStore.save(tokenGestor)
  })

  it('recusa nome repetido, falta de custo e SKU repetido, sem deixar item de compra solto', async () => {
    const erro = async (l: object) => (await (await gravar(l)).json()).linhas[0].erro
    expect(await erro(nova({ sku_fora_padrao: 'CP-X1', nome: 'cp folha' }))).toMatch(/Criar SKU de venda/)
    expect(await erro(nova({ sku_fora_padrao: 'CP-X2', nome: 'CP Sem custo', custo: '' }))).toMatch(/custo/)
    expect(await erro(nova({ tema: 'CPGTA', tipo: 'CPB', modelo: 16, nome: 'CP Outra folha' }))).toMatch(/Já existe/)
    expect(await compras('CP Outra folha')).toHaveLength(0)
  })
})

describe('caminho do produto: Triagem', () => {
  it('revenda com custo de compra e kit com itens não ficam parados na Composição', async () => {
    const un = await cadastrar({ sku_fora_padrao: 'CP-UN', nome: 'CP Unidade' })
    const kit = await cadastrar({ sku_fora_padrao: 'CP-KIT10', nome: 'CP Kit 10', quantidade: 10 })
    expect((await triagem(un.id)).etapas.composicao.status).toBe('verde')
    const av = await triagem(kit.id)
    expect(av.etapas.composicao.status).toBe('verde')
    expect(av.detalheKitComponentes?.[0]).toMatchObject({ nome: 'CP Toalha base', qtd: 10 })
  })
})

describe('caminho do produto: venda e lucro', () => {
  it('reaprovar o preço depois de mudança de custo mantém a modalidade em uso', async () => {
    const p = await cadastrar({ tema: 'CPGTA', tipo: 'CPB', modelo: 14, nome: 'CP GTA 14' })
    const a = await aprovar(p.id, modA.id, 10)
    await aprovar(p.id, modB.id, 3)
    await rota('/backend/v1/lucro/modalidade', { precificacao: a.id })
    await precificacaoService.marcarPrecificacoesComoDesatualizadas({ produtoId: p.id })
    await aprovar(p.id, modA.id, 7)
    await aprovar(p.id, modB.id, 2)
    await vender('CP-P1', p.sku, 2)
    expect(await venda('CP-P1')).toMatchObject({ situacao: 'ok', lucro_unitario: 7, lucro_total: 14 })
  })

  it('modalidade em uso desatualizada não troca sozinha para outra modalidade', async () => {
    const p = await cadastrar({ tema: 'CPGTA', tipo: 'CPB', modelo: 15, nome: 'CP GTA 15' })
    const a = await aprovar(p.id, modA.id, 10)
    await aprovar(p.id, modB.id, 3)
    await rota('/backend/v1/lucro/modalidade', { precificacao: a.id })
    await pb.collection('prec_precificacoes').update(a.id, { status: 'desatualizada' })
    await vender('CP-P2', p.sku)
    expect((await venda('CP-P2')).situacao).toBe('escolher_modalidade')
    await aprovar(p.id, modA.id, 8)
    expect(await venda('CP-P2')).toMatchObject({ situacao: 'ok', lucro_unitario: 8 })
  })

  it('venda que chegou antes do cadastro se resolve ao cadastrar o produto com o apelido', async () => {
    await vender('CP-P3', 'cp-codigo-antigo')
    expect((await venda('CP-P3')).situacao).toBe('sem_vinculo')
    const p = await cadastrar({ sku_fora_padrao: 'CP-NOVO', nome: 'CP Novo', apelidos: 'cp-codigo-antigo' })
    expect(await venda('CP-P3')).toMatchObject({ situacao: 'sem_preco', produto: p.id })
  })

  it('dois produtos não podem ser cadastrados com o mesmo apelido', async () => {
    await cadastrar({ sku_fora_padrao: 'CP-AP1', nome: 'CP Ap1', apelidos: 'CP-REPETIDO' })
    const r = await rota('/backend/v1/produtos/importar', { linhas: [linha({ sku_fora_padrao: 'CP-AP2', nome: 'CP Ap2', apelidos: 'cp-repetido' })], simular: true })
    expect(r.ok).toBe(false)
    expect(r.linhas[0].erro).toMatch(/CP-AP1/)
  })
})

describe('caminho do produto: exclusão', () => {
  it('a tela Composição exclui o produto e o espelho', async () => {
    const p = await cadastrar({ sku_fora_padrao: 'CP-EXC', nome: 'CP Excluir' })
    await produtosCompostosService.delete(p.origem_id)
    expect(await pb.collection('prec_produtos').getFullList({ filter: "sku = 'CP-EXC'" })).toHaveLength(0)
    expect(await pb.collection('produtos').getFullList({ filter: "sku = 'CP-EXC'" })).toHaveLength(0)
  })

  it('composto sem espelho (sobra de cadastro) também pode ser excluído, com backup', async () => {
    const sobra = await pb.collection('produtos').create({ nome: 'CP Sobra', classificacao: 'revenda', sku: 'CP-SOBRA', status: 'ativo' })
    await produtosCompostosService.delete(sobra.id)
    expect(await pb.collection('produtos').getFullList({ filter: "sku = 'CP-SOBRA'" })).toHaveLength(0)
  })

  it('excluir pela Precificação guarda backup e tira o vínculo dos orçamentos', async () => {
    const p = await cadastrar({ sku_fora_padrao: 'CP-KEXC', nome: 'CP Kit excluir', quantidade: 5 })
    const orc = await pb.collection('orcamentos').create({ codigo: 'CP-ORC-1', cliente_nome: 'CP Cliente', data_orcamento: '2026-12-30 12:00:00.000Z', status: 'rascunho' })
    const item = await pb.collection('orcamento_itens').create({
      orcamento: orc.id, modelo_nome: 'CP', quantidade: 1,
      produtos_canais: { [canal.id]: { produto_id: p.id, produto_nome: 'CP Kit excluir' }, outro: { produto_id: 'xyz' } },
    })
    await precificacaoService.deleteProduto(p.id)
    expect((await pb.collection('orcamento_itens').getOne(item.id)).produtos_canais).toEqual({ outro: { produto_id: 'xyz' } })
    pb.authStore.save(process.env.PB_TEST_SUPER_TOKEN!)
    const bkp = await pb.collection('backup_remocoes').getFullList({ filter: pb.filter('registro_id = {:i}', { i: p.id }) })
    expect(bkp).toHaveLength(1)
    await pb.collection('orcamento_itens').delete(item.id)
    await pb.collection('orcamentos').delete(orc.id)
    pb.authStore.save(tokenGestor)
  })
})
