// Testes de servidor — vínculo de códigos em lista
// (hook pocketbase/hooks/lucro_vinculos.js).
// PocketBase real; credenciais e chaves FALSAS — nenhum segredo.
//
// Nomes próprios deste arquivo (prefixo LL) para não colidir com os outros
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
let leve: any
let pesada: any

const post = (caminho: string, corpo: unknown, token = tokenGestor) =>
  api(`/backend/v1/lucro/${caminho}`, { metodo: 'POST', headers: { Authorization: token }, corpo })
const apelidos = async (id: string) =>
  (await api(`/api/collections/prec_produtos/records/${id}`, { headers: { Authorization: servidor.superToken } })).json
    .sku_por_canal || []
const venda = (pedido: string, sku: string, canal = 'LL Shopee') => ({
  data_venda: '2027-01-02',
  canal,
  pedido,
  sku,
  quantidade: 1,
})

beforeAll(async () => {
  servidor = await subirServidorTeste()
  tokenAdmin = await criarAuthUser('admin-ll@teste.invalid', 'senha-falsa-admin-ll-123', 'admin')
  tokenGestor = await criarAuthUser('gestor-ll@teste.invalid', 'senha-falsa-gestor-ll-123', 'gestor')
  tokenFinanceiro = await criarAuthUser('fin-ll@teste.invalid', 'senha-falsa-fin-ll-123', 'financeiro')
  shopee = await criarOk('prec_canais', { nome: 'LL Shopee', tipo: 'marketplace', ativo: true })
  tiktok = await criarOk('prec_canais', { nome: 'LL TikTok', tipo: 'marketplace', ativo: true })
  const mod = await criarOk('prec_canal_modalidades', { canal: shopee.id, nome: 'S/N', ativo: true })
  leve = await criarOk('prec_produtos', { nome: 'Leve', sku: 'LL-LEVE', tipo: 'revenda', status: 'ativo' })
  pesada = await criarOk('prec_produtos', { nome: 'Pesada', sku: 'LL-PESADA', tipo: 'revenda', status: 'ativo' })
  await aprovar(leve.id, shopee.id, mod.id, 28.9, 5)
  const chave = await api('/backend/v1/integracao/chaves', {
    metodo: 'POST',
    headers: { Authorization: tokenAdmin },
    corpo: { nome: 'LL' },
  })
  chaveIntegracao = chave.json.chave
}, 120000)

afterAll(() => {
  servidor?.parar()
})

describe('vincular códigos em lista', () => {
  it('só admin/gestor vincula e desvincula', async () => {
    const corpo = { todos_canais: true, itens: [{ sku_canal: 'LLB1', produto: leve.id }] }
    expect((await post('vincular-lista', corpo, tokenFinanceiro)).status).toBe(403)
    expect((await post('desvincular', { produto: leve.id, sku_canal: 'LLB1', canal: 'todos' }, tokenFinanceiro)).status).toBe(403)
    expect(await apelidos(leve.id)).toEqual([])
  })

  it('grava só os enviados, calcula as vendas que esperavam e não repete vínculo', async () => {
    await enviar([venda('1', 'LLB122'), venda('2', 'LLB197'), venda('3', 'LLB999')])
    const corpo = {
      todos_canais: true,
      itens: [
        { sku_canal: 'LLB122', produto: leve.id },
        { sku_canal: 'LLB197', produto: leve.id },
      ],
    }
    const r = await post('vincular-lista', corpo)
    expect(r.status, JSON.stringify(r.json)).toBe(200)
    expect(r.json).toMatchObject({ novos: 2, ja_existiam: 0, vendas_reconhecidas: 2, vendas_com_lucro: 2 })
    expect(await vendaPorPedido('1', 'LLB122')).toMatchObject({ situacao: 'ok', lucro_total: 5 })
    expect((await vendaPorPedido('3', 'LLB999')).situacao).toBe('sem_vinculo')
    expect((await post('vincular-lista', corpo)).json).toMatchObject({ novos: 0, ja_existiam: 2 })
    expect(await apelidos(leve.id)).toHaveLength(2)
  })

  it('um código recusado: nada da lista é gravado e o motivo volta', async () => {
    const r = await post('vincular-lista', {
      todos_canais: true,
      itens: [
        { sku_canal: 'LLB300', produto: pesada.id },
        { sku_canal: 'llb122', produto: pesada.id },
        { sku_canal: 'LL-LEVE', produto: pesada.id },
        { sku_canal: 'A,B', produto: pesada.id },
      ],
    })
    expect(r.status).toBe(400)
    expect(r.json.recusados.map((x: any) => x.sku_canal)).toEqual(['llb122', 'LL-LEVE', 'A,B'])
    expect(r.json.recusados[0].motivo).toContain('LL-LEVE')
    expect(await apelidos(pesada.id)).toEqual([])
  })

  it('o mesmo código duas vezes com destinos diferentes é recusado', async () => {
    const r = await post('vincular-lista', {
      todos_canais: true,
      itens: [
        { sku_canal: 'LLB400', produto: pesada.id },
        { sku_canal: 'LLB400', produto: leve.id },
      ],
    })
    expect(r.status).toBe(400)
  })

  it('por canal: o mesmo código pode ter outro produto em outro canal', async () => {
    const em = (canal: string, produto: string) =>
      post('vincular-lista', { canal, itens: [{ sku_canal: 'LLB50', produto }] })
    expect((await em(shopee.id, leve.id)).status).toBe(200)
    expect((await em(tiktok.id, pesada.id)).status).toBe(200)
    expect((await em('naoexiste', pesada.id)).status).toBe(400)
  })

  it('desfazer tira só aquele código; venda calculada fica, venda nova volta a pendente', async () => {
    const r = await post('desvincular', { produto: leve.id, sku_canal: 'llb122', canal: 'todos' })
    expect(r.status).toBe(200)
    expect((await apelidos(leve.id)).map((a: any) => a.sku_externo)).toEqual(['LLB197', 'LLB50'])
    expect((await vendaPorPedido('1', 'LLB122')).situacao).toBe('ok')
    await enviar([venda('9', 'LLB122')])
    expect((await vendaPorPedido('9', 'LLB122')).situacao).toBe('sem_vinculo')
    expect((await post('desvincular', { produto: leve.id, sku_canal: 'LLB122', canal: 'todos' })).status).toBe(400)
  })
})
