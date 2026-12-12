// Testes de servidor — lucro por venda e integração com a rotina do Bling
// (ETAPA 6, fase 1: migration 0161, hook pocketbase/hooks/lucro_vendas.js).
// PocketBase real; credenciais e chaves FALSAS — nenhum segredo.
//
// Nomes próprios deste arquivo (prefixo LV) para não colidir com os outros
// testes que rodam no mesmo servidor.

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { subirServidorTeste, type ServidorTeste } from './setup'

let servidor: ServidorTeste
let tokenAdmin: string
let tokenGestor: string
let tokenFinanceiro: string
let chaveIntegracao: string

async function api(
  caminho: string,
  opcoes: { metodo?: string; corpo?: unknown; headers?: Record<string, string> } = {},
): Promise<{ status: number; json: any }> {
  const r = await fetch(`${servidor.baseUrl}${caminho}`, {
    method: opcoes.metodo || 'GET',
    headers: { 'Content-Type': 'application/json', ...(opcoes.headers || {}) },
    body: opcoes.corpo === undefined ? undefined : JSON.stringify(opcoes.corpo),
  })
  let json: any = null
  try {
    json = await r.json()
  } catch {
    json = null
  }
  return { status: r.status, json }
}

async function criarAuthUser(email: string, senha: string, role: string): Promise<string> {
  const r = await api('/api/collections/users/records', {
    metodo: 'POST',
    headers: { Authorization: servidor.superToken },
    corpo: { email, password: senha, passwordConfirm: senha, role },
  })
  expect(r.status).toBe(200)
  const login = await api('/api/collections/users/auth-with-password', {
    metodo: 'POST',
    corpo: { identity: email, password: senha },
  })
  expect(login.status).toBe(200)
  return login.json.token as string
}

async function criarOk(colecao: string, corpo: Record<string, unknown>): Promise<any> {
  const r = await api(`/api/collections/${colecao}/records`, {
    metodo: 'POST',
    headers: { Authorization: servidor.superToken },
    corpo,
  })
  expect(r.status, JSON.stringify(r.json)).toBe(200)
  return r.json
}

async function editarOk(colecao: string, id: string, corpo: Record<string, unknown>): Promise<any> {
  const r = await api(`/api/collections/${colecao}/records/${id}`, {
    metodo: 'PATCH',
    headers: { Authorization: servidor.superToken },
    corpo,
  })
  expect(r.status, JSON.stringify(r.json)).toBe(200)
  return r.json
}

async function vendaPorPedido(pedido: string, sku: string): Promise<any> {
  const r = await api(
    `/api/collections/lucro_vendas/records?filter=${encodeURIComponent(`pedido='${pedido}' && sku_canal='${sku}'`)}`,
    { headers: { Authorization: servidor.superToken } },
  )
  expect(r.status).toBe(200)
  return r.json.items[0]
}

function enviar(vendas: unknown[], chave = chaveIntegracao) {
  return api('/backend/v1/integracao/vendas', {
    metodo: 'POST',
    headers: { 'X-Integracao-Chave': chave },
    corpo: { vendas },
  })
}

function aprovar(produto: string, canal: string, modalidade: string, preco: number, lucro: number) {
  return criarOk('prec_precificacoes', {
    produto,
    canal,
    modalidade,
    versao: 1,
    premissas: { origem: 'teste' },
    resultado: { lucro_liquido: lucro },
    status: 'aprovada',
    preco_aprovado: preco,
    aprovado_em: new Date().toISOString(),
  })
}

let shopee: any
let tiktok: any
let modShopeeA: any
let modShopeeB: any
let modTiktok: any
let produtoBts: any
let produtoSemPreco: any

beforeAll(async () => {
  servidor = await subirServidorTeste()
  tokenAdmin = await criarAuthUser('admin-lv@teste.invalid', 'senha-falsa-admin-lv-123', 'admin')
  tokenGestor = await criarAuthUser('gestor-lv@teste.invalid', 'senha-falsa-gestor-lv-123', 'gestor')
  tokenFinanceiro = await criarAuthUser('fin-lv@teste.invalid', 'senha-falsa-fin-lv-123', 'financeiro')
  shopee = await criarOk('prec_canais', { nome: 'LV Shopee', tipo: 'marketplace', ativo: true })
  tiktok = await criarOk('prec_canais', { nome: 'LV TikTok Shop', tipo: 'marketplace', ativo: true })
  modShopeeA = await criarOk('prec_canal_modalidades', { canal: shopee.id, nome: 'Frete grátis', ativo: true })
  modShopeeB = await criarOk('prec_canal_modalidades', { canal: shopee.id, nome: 'Clássico', ativo: true })
  modTiktok = await criarOk('prec_canal_modalidades', { canal: tiktok.id, nome: 'Padrão', ativo: true })
  produtoBts = await criarOk('prec_produtos', {
    nome: 'BTS leve 1',
    sku: 'LVBTS-BLEVE-M01',
    tipo: 'revenda',
    status: 'ativo',
  })
  produtoSemPreco = await criarOk('prec_produtos', {
    nome: 'Sem preço',
    sku: 'LVSEM-PRECO',
    tipo: 'revenda',
    status: 'ativo',
    sku_por_canal: [{ canal: 'todos', sku_externo: 'LV-SP1' }],
  })
  await aprovar(produtoBts.id, shopee.id, modShopeeA.id, 29.9, 4)
  await aprovar(produtoBts.id, tiktok.id, modTiktok.id, 29.9, 5)

  const chave = await api('/backend/v1/integracao/chaves', {
    metodo: 'POST',
    headers: { Authorization: tokenAdmin },
    corpo: { nome: 'Rotina Bling (teste)' },
  })
  expect(chave.status).toBe(200)
  chaveIntegracao = chave.json.chave
}, 120000)

afterAll(() => {
  servidor?.parar()
})

describe('integração — chave de acesso (ETAPA 6)', () => {
  it('só admin gera chave; o banco guarda só o hash e a chave não aparece na listagem', async () => {
    const gestor = await api('/backend/v1/integracao/chaves', {
      metodo: 'POST',
      headers: { Authorization: tokenGestor },
      corpo: { nome: 'x' },
    })
    expect(gestor.status).toBe(403)
    expect(chaveIntegracao).toMatch(/^gkz_/)
    const lista = await api('/api/collections/integracao_chaves/records', { headers: { Authorization: tokenAdmin } })
    expect(lista.status).toBe(200)
    expect(JSON.stringify(lista.json)).not.toContain(chaveIntegracao)
    expect(lista.json.items[0].chave_hash).toBeUndefined()
    const fin = await api('/api/collections/integracao_chaves/records', { headers: { Authorization: tokenFinanceiro } })
    expect(fin.json?.items ?? []).toEqual([])
  })

  it('sem chave ou com chave errada: 401; chave desativada: 401', async () => {
    expect((await enviar([{}], '')).status).toBe(401)
    expect((await enviar([{}], 'gkz_errada')).status).toBe(401)
    const outra = await api('/backend/v1/integracao/chaves', {
      metodo: 'POST',
      headers: { Authorization: tokenAdmin },
      corpo: { nome: 'a desativar' },
    })
    await editarOk('integracao_chaves', outra.json.id, { ativo: false })
    expect((await enviar([{ data_venda: '2026-12-10', canal: 'LV Shopee', pedido: 'X', sku: 'Y', quantidade: 1 }], outra.json.chave)).status).toBe(401)
  })

  it('ninguém grava lucro_vendas direto pela API (só pelas rotas)', async () => {
    const r = await api('/api/collections/lucro_vendas/records', {
      metodo: 'POST',
      headers: { Authorization: tokenAdmin },
      corpo: { chave: 'x', data_venda: '2026-12-10', canal_nome: 'x', pedido: 'x', sku_canal: 'x', quantidade: 1, situacao: 'ok', origem: 'planilha' },
    })
    expect(r.status).toBe(403)
  })
})

describe('integração — cálculo do lucro por canal (ETAPA 6)', () => {
  it('mesmo produto, lucro diferente por canal; congela preço e lucro', async () => {
    const r = await enviar([
      { data_venda: '2026-12-10', canal: 'LV Shopee', pedido: 'P1', sku: 'LVBTS-BLEVE-M01', quantidade: 2 },
      { data_venda: '2026-12-10', canal: 'lv tiktok shop', pedido: 'P2', sku: 'lvbts-bleve-m01', quantidade: 3 },
    ])
    expect(r.status, JSON.stringify(r.json)).toBe(200)
    expect(r.json).toMatchObject({ recebidas: 2, novas: 2, repetidas: 0, pendentes: 0 })
    const v1 = await vendaPorPedido('P1', 'LVBTS-BLEVE-M01')
    expect(v1).toMatchObject({ situacao: 'ok', canal: shopee.id, produto: produtoBts.id, lucro_unitario: 4, lucro_total: 8, preco_unitario: 29.9, modalidade: modShopeeA.id, origem: 'integracao' })
    const v2 = await vendaPorPedido('P2', 'lvbts-bleve-m01')
    expect(v2).toMatchObject({ situacao: 'ok', canal: tiktok.id, lucro_unitario: 5, lucro_total: 15 })
  })

  it('a mesma venda enviada de novo é ignorada (mesmo canal + pedido + sku)', async () => {
    const r = await enviar([
      { data_venda: '2026-12-10', canal: 'LV Shopee', pedido: 'P1', sku: 'lvbts-bleve-m01', quantidade: 2 },
      { data_venda: '2026-12-11', canal: 'LV Shopee', pedido: 'P3', sku: 'LVBTS-BLEVE-M01', quantidade: 1 },
      { data_venda: '2026-12-11', canal: 'LV Shopee', pedido: 'P3', sku: 'LVBTS-BLEVE-M01', quantidade: 1 },
    ])
    expect(r.json).toMatchObject({ recebidas: 3, novas: 1, repetidas: 2 })
  })

  it('linha inválida é apontada e as outras entram', async () => {
    const r = await enviar([
      { data_venda: '10/12/2026', canal: 'LV Shopee', pedido: 'P9', sku: 'A', quantidade: 1 },
      { data_venda: '2026-12-11', canal: 'LV Shopee', pedido: 'P10', sku: 'LVBTS-BLEVE-M01', quantidade: 0 },
      { data_venda: '2026-12-11', canal: 'LV Shopee', pedido: 'P11', sku: 'LVBTS-BLEVE-M01', quantidade: 1 },
    ])
    expect(r.json.novas).toBe(1)
    expect(r.json.invalidas.map((i: any) => i.indice)).toEqual([0, 1])
  })

  it('preço aprovado mudou depois: venda já calculada não muda', async () => {
    const antes = await vendaPorPedido('P1', 'LVBTS-BLEVE-M01')
    const novo = await aprovar(produtoBts.id, tiktok.id, modTiktok.id, 31.9, 6)
    expect(novo.id).toBeTruthy()
    const depois = await vendaPorPedido('P1', 'LVBTS-BLEVE-M01')
    expect(depois.lucro_total).toBe(antes.lucro_total)
    expect(depois.calculado_em).toBe(antes.calculado_em)
  })
})

describe('pendências e recálculo automático (ETAPA 6)', () => {
  it('canal desconhecido fica pendente', async () => {
    await enviar([{ data_venda: '2026-12-11', canal: 'LV Kwai', pedido: 'K1', sku: 'LVBTS-BLEVE-M01', quantidade: 1 }])
    expect((await vendaPorPedido('K1', 'LVBTS-BLEVE-M01')).situacao).toBe('canal_desconhecido')
  })

  it('SKU sem vínculo entra pendente; ao vincular, as vendas passadas são recalculadas', async () => {
    const r = await enviar([
      { data_venda: '2026-12-09', canal: 'LV Shopee', pedido: 'S1', sku: 'B122', quantidade: 2 },
      { data_venda: '2026-12-10', canal: 'LV TikTok Shop', pedido: 'S2', sku: 'B122', quantidade: 1 },
    ])
    expect(r.json.pendentes).toBe(2)
    expect((await vendaPorPedido('S1', 'B122')).situacao).toBe('sem_vinculo')

    expect(
      (await api('/backend/v1/lucro/vincular', {
        metodo: 'POST',
        headers: { Authorization: tokenFinanceiro },
        corpo: { sku_canal: 'B122', produto: produtoBts.id, todos_canais: true },
      })).status,
    ).toBe(403)

    const v = await api('/backend/v1/lucro/vincular', {
      metodo: 'POST',
      headers: { Authorization: tokenGestor },
      corpo: { sku_canal: 'B122', produto: produtoBts.id, todos_canais: true },
    })
    expect(v.status, JSON.stringify(v.json)).toBe(200)
    // S1 (Shopee) fica ok; S2 (TikTok) sai de "sem vínculo" mas cai em "escolher modalidade".
    expect(v.json).toMatchObject({ revisadas: 2, resolvidas: 1 })
    const s1 = await vendaPorPedido('S1', 'B122')
    expect(s1).toMatchObject({ situacao: 'ok', produto: produtoBts.id, lucro_unitario: 4, lucro_total: 8 })
    // TikTok tem duas aprovadas agora (5 e 6) e nenhuma em uso → escolher modalidade.
    expect((await vendaPorPedido('S2', 'B122')).situacao).toBe('escolher_modalidade')
  })

  it('o mesmo código não pode ser vinculado a dois produtos', async () => {
    const r = await api('/backend/v1/lucro/vincular', {
      metodo: 'POST',
      headers: { Authorization: tokenGestor },
      corpo: { sku_canal: 'b122', canal: shopee.id, produto: produtoSemPreco.id },
    })
    expect(r.status).toBe(400)
    expect(r.json.error).toMatch(/já está vinculado ao produto LVBTS-BLEVE-M01/)
  })

  it('vínculo por canal: vale só no canal escolhido', async () => {
    await enviar([
      { data_venda: '2026-12-11', canal: 'LV Shopee', pedido: 'C1', sku: 'SO-SHOPEE', quantidade: 1 },
      { data_venda: '2026-12-11', canal: 'LV TikTok Shop', pedido: 'C2', sku: 'SO-SHOPEE', quantidade: 1 },
    ])
    const v = await api('/backend/v1/lucro/vincular', {
      metodo: 'POST',
      headers: { Authorization: tokenGestor },
      corpo: { sku_canal: 'SO-SHOPEE', canal: shopee.id, produto: produtoBts.id },
    })
    expect(v.status).toBe(200)
    expect((await vendaPorPedido('C1', 'SO-SHOPEE')).situacao).toBe('ok')
    expect((await vendaPorPedido('C2', 'SO-SHOPEE')).situacao).toBe('sem_vinculo')
  })

  it('escolher modalidade em uso recalcula as pendentes daquele produto e canal', async () => {
    const lista = await api(
      `/api/collections/prec_precificacoes/records?filter=${encodeURIComponent(`produto='${produtoBts.id}' && canal='${tiktok.id}'`)}&sort=-preco_aprovado`,
      { headers: { Authorization: servidor.superToken } },
    )
    const maisNova = lista.json.items[0]
    expect(maisNova.preco_aprovado).toBe(31.9)
    const r = await api('/backend/v1/lucro/modalidade', {
      metodo: 'POST',
      headers: { Authorization: tokenGestor },
      corpo: { precificacao: maisNova.id },
    })
    expect(r.status, JSON.stringify(r.json)).toBe(200)
    // regressão: a contagem vinha 0 porque o hook da precificação já recalculava antes (v0.0.418)
    expect(r.json).toMatchObject({ revisadas: 1, resolvidas: 1 })
    const s2 = await vendaPorPedido('S2', 'B122')
    expect(s2).toMatchObject({ situacao: 'ok', lucro_unitario: 6, precificacao: maisNova.id })
    // Só uma em uso por produto+canal.
    const outra = lista.json.items[1]
    await api('/backend/v1/lucro/modalidade', { metodo: 'POST', headers: { Authorization: tokenGestor }, corpo: { precificacao: outra.id } })
    const depois = await api(
      `/api/collections/prec_precificacoes/records?filter=${encodeURIComponent(`produto='${produtoBts.id}' && canal='${tiktok.id}' && em_uso=true`)}`,
      { headers: { Authorization: servidor.superToken } },
    )
    expect(depois.json.items.map((p: any) => p.id)).toEqual([outra.id])
  })

  it('sem preço: ao aprovar a precificação, as vendas pendentes são recalculadas sozinhas', async () => {
    await enviar([{ data_venda: '2026-12-11', canal: 'LV Shopee', pedido: 'SP1', sku: 'LV-SP1', quantidade: 4 }])
    expect((await vendaPorPedido('SP1', 'LV-SP1')).situacao).toBe('sem_preco')
    await aprovar(produtoSemPreco.id, shopee.id, modShopeeB.id, 19.9, 2.5)
    expect(await vendaPorPedido('SP1', 'LV-SP1')).toMatchObject({ situacao: 'ok', lucro_total: 10 })
  })

  it('apelido adicionado direto no produto também resolve as vendas sem vínculo', async () => {
    await enviar([{ data_venda: '2026-12-11', canal: 'LV Shopee', pedido: 'AP1', sku: 'LV-NOVO-AP', quantidade: 1 }])
    expect((await vendaPorPedido('AP1', 'LV-NOVO-AP')).situacao).toBe('sem_vinculo')
    await editarOk('prec_produtos', produtoBts.id, {
      sku_por_canal: [...((await api(`/api/collections/prec_produtos/records/${produtoBts.id}`, { headers: { Authorization: servidor.superToken } })).json.sku_por_canal || []), { canal: shopee.id, sku_externo: 'LV-NOVO-AP' }],
    })
    expect((await vendaPorPedido('AP1', 'LV-NOVO-AP')).situacao).toBe('ok')
  })
})

describe('importação por planilha e recálculo manual (ETAPA 6)', () => {
  it('importar: só admin/gestor; origem planilha', async () => {
    const venda = { data_venda: '2026-12-12', canal: 'LV Shopee', pedido: 'PL1', sku: 'LVBTS-BLEVE-M01', quantidade: 1 }
    expect((await api('/backend/v1/lucro/importar', { metodo: 'POST', headers: { Authorization: tokenFinanceiro }, corpo: { vendas: [venda] } })).status).toBe(403)
    const r = await api('/backend/v1/lucro/importar', { metodo: 'POST', headers: { Authorization: tokenGestor }, corpo: { vendas: [venda] } })
    expect(r.status).toBe(200)
    expect((await vendaPorPedido('PL1', 'LVBTS-BLEVE-M01')).origem).toBe('planilha')
  })

  it('recalcular: só admin/gestor', async () => {
    expect((await api('/backend/v1/lucro/recalcular', { metodo: 'POST', headers: { Authorization: tokenFinanceiro }, corpo: {} })).status).toBe(403)
    const r = await api('/backend/v1/lucro/recalcular', { metodo: 'POST', headers: { Authorization: tokenGestor }, corpo: {} })
    expect(r.status).toBe(200)
    expect(r.json.revisadas).toBeGreaterThan(0)
  })
})
