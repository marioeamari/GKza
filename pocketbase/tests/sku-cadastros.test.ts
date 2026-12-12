// Testes de servidor — "Códigos do SKU": permissões e travas de prod_temas,
// prod_tipos, prod_modelos e prod_quantidades (ETAPA 5, migration 0160, hook
// pocketbase/hooks/sku_produtos.js). PocketBase real; credenciais FALSAS.
//
// Códigos próprios deste arquivo (prefixo CAD) para não colidir com
// produtos-sku.test.ts, que roda no mesmo servidor.

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { subirServidorTeste, type ServidorTeste } from './setup'

let servidor: ServidorTeste
let tokenAdmin: string
let tokenGestor: string
let tokenFinanceiro: string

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

function criar(colecao: string, corpo: Record<string, unknown>, token: string) {
  return api(`/api/collections/${colecao}/records`, { metodo: 'POST', headers: { Authorization: token }, corpo })
}

function editar(colecao: string, id: string, corpo: Record<string, unknown>, token: string) {
  return api(`/api/collections/${colecao}/records/${id}`, {
    metodo: 'PATCH',
    headers: { Authorization: token },
    corpo,
  })
}

function excluir(colecao: string, id: string, token: string) {
  return api(`/api/collections/${colecao}/records/${id}`, { metodo: 'DELETE', headers: { Authorization: token } })
}

async function criarOk(colecao: string, corpo: Record<string, unknown>, token?: string): Promise<any> {
  const r = await criar(colecao, corpo, token || servidor.superToken)
  expect(r.status, JSON.stringify(r.json)).toBe(200)
  return r.json
}

async function garantirLivre(): Promise<any> {
  const r = await api(`/api/collections/prod_temas/records?filter=${encodeURIComponent("codigo='LIVRE'")}`, {
    headers: { Authorization: servidor.superToken },
  })
  if (r.json?.items?.length) return r.json.items[0]
  return criarOk('prod_temas', { codigo: 'LIVRE', nome: 'Genérico sem tema', ativo: true })
}

async function garantirQuantidade(numero: number): Promise<any> {
  const r = await api(`/api/collections/prod_quantidades/records?filter=${encodeURIComponent(`numero=${numero}`)}`, {
    headers: { Authorization: servidor.superToken },
  })
  if (r.json?.items?.length) return r.json.items[0]
  return criarOk('prod_quantidades', { numero, ativo: true })
}

const produto = { nome: 'Produto Cadastros', tipo: 'revenda', status: 'ativo', sku: 'x' }
const tipoBase = { peca: 'rosto', origem: 'fornecedor', ativo: true }

beforeAll(async () => {
  servidor = await subirServidorTeste()
  tokenAdmin = await criarAuthUser('admin-cad@teste.invalid', 'senha-falsa-admin-cad-123', 'admin')
  tokenGestor = await criarAuthUser('gestor-cad@teste.invalid', 'senha-falsa-gestor-cad-123', 'gestor')
  tokenFinanceiro = await criarAuthUser('fin-cad@teste.invalid', 'senha-falsa-fin-cad-123', 'financeiro')
}, 120000)

afterAll(() => {
  servidor?.parar()
})

describe('Códigos do SKU — permissões (ETAPA 5)', () => {
  it('financeiro não cria tema, tipo, modelo nem quantidade; gestor cria; só admin exclui', async () => {
    expect((await criar('prod_temas', { codigo: 'CADFIN', nome: 'x', ativo: true }, tokenFinanceiro)).status).toBe(400)
    expect((await criar('prod_tipos', { codigo: 'CADFN', nome: 'x', ...tipoBase }, tokenFinanceiro)).status).toBe(400)
    expect((await criar('prod_quantidades', { numero: 97, ativo: true }, tokenFinanceiro)).status).toBe(400)

    const tema = await criarOk('prod_temas', { codigo: 'cadges', nome: 'Tema do gestor', ativo: true }, tokenGestor)
    expect(tema.codigo).toBe('CADGES')
    expect((await criar('prod_modelos', { tema: tema.id, numero: 1, nome: 'x' }, tokenFinanceiro)).status).toBe(400)
    await criarOk('prod_modelos', { tema: tema.id, numero: 1, nome: 'Arte 1', ativo: true }, tokenGestor)

    expect((await excluir('prod_temas', tema.id, tokenGestor)).status).toBe(404)
    // o modelo do tema ainda existe (relação obrigatória): apaga o modelo antes
    const modelos = await api(
      `/api/collections/prod_modelos/records?filter=${encodeURIComponent(`tema='${tema.id}'`)}`,
      { headers: { Authorization: tokenAdmin } },
    )
    for (const m of modelos.json.items) expect((await excluir('prod_modelos', m.id, tokenAdmin)).status).toBe(204)
    expect((await excluir('prod_temas', tema.id, tokenAdmin)).status).toBe(204)
  })

  it('visitante não lê os cadastros', async () => {
    const r = await api('/api/collections/prod_tipos/records')
    expect(r.json?.items ?? []).toEqual([])
  })
})

describe('Códigos do SKU — tipo novo criado pelo usuário (ETAPA 5)', () => {
  it('gestor cria o tipo RQUAD e o produto sai GTA-RQUAD-M02', async () => {
    const tipo = await criarOk(
      'prod_tipos',
      { codigo: 'rquad', nome: 'Rosto Quadriculada', peca: 'rosto', origem: 'fornecedor', tem_modelo: true, ativo: true },
      tokenGestor,
    )
    expect(tipo.codigo).toBe('RQUAD')
    const tema = await criarOk('prod_temas', { codigo: 'CADGTA', nome: 'GTA', ativo: true }, tokenGestor)
    await criarOk('prod_modelos', { tema: tema.id, numero: 2, nome: 'Arte 2', ativo: true }, tokenGestor)
    const p = await criarOk('prec_produtos', { ...produto, tema: tema.id, tipo_produto: tipo.id, modelo_num: 2 }, tokenGestor)
    expect(p.sku).toBe('CADGTA-RQUAD-M02')
  })
})

describe('Códigos do SKU — travas com produto usando (ETAPA 5)', () => {
  it('tema: código travado e exclusão recusada; nome e ativo podem mudar', async () => {
    const tema = await criarOk('prod_temas', { codigo: 'CADTR', nome: 'Tema travado', ativo: true })
    const tipo = await criarOk('prod_tipos', { codigo: 'CADTA', nome: 'Tipo', ...tipoBase, tem_modelo: false })
    await criarOk('prec_produtos', { ...produto, tema: tema.id, tipo_produto: tipo.id })

    const troca = await editar('prod_temas', tema.id, { codigo: 'CADTX' }, tokenAdmin)
    expect(troca.status).toBe(400)
    expect(troca.json.message).toMatch(/O tema CADTR já está em 1 produto e não pode ser alterado/)
    expect((await excluir('prod_temas', tema.id, tokenAdmin)).status).toBe(400)
    expect((await editar('prod_temas', tema.id, { nome: 'Nome novo', ativo: false }, tokenGestor)).status).toBe(200)
  })

  it('tipo: código e tem_modelo travados; nome pode mudar', async () => {
    const tema = await criarOk('prod_temas', { codigo: 'CADTB', nome: 'Tema B', ativo: true })
    const tipo = await criarOk('prod_tipos', { codigo: 'CADTB', nome: 'Tipo B', ...tipoBase, tem_modelo: false })
    await criarOk('prec_produtos', { ...produto, tema: tema.id, tipo_produto: tipo.id })

    expect((await editar('prod_tipos', tipo.id, { codigo: 'CADTZ' }, tokenAdmin)).status).toBe(400)
    expect((await editar('prod_tipos', tipo.id, { tem_modelo: true }, tokenAdmin)).status).toBe(400)
    expect((await excluir('prod_tipos', tipo.id, tokenAdmin)).status).toBe(400)
    expect((await editar('prod_tipos', tipo.id, { nome: 'Tipo B renomeado', gramatura_gm2: 300 }, tokenGestor)).status).toBe(200)
  })

  it('modelo: número travado e exclusão recusada; nome pode mudar', async () => {
    const tema = await criarOk('prod_temas', { codigo: 'CADTM', nome: 'Tema M', ativo: true })
    const tipo = await criarOk('prod_tipos', { codigo: 'CADTM', nome: 'Tipo M', ...tipoBase, tem_modelo: true })
    const modelo = await criarOk('prod_modelos', { tema: tema.id, numero: 4, nome: 'Arte 4', ativo: true })
    await criarOk('prec_produtos', { ...produto, tema: tema.id, tipo_produto: tipo.id, modelo_num: 4 })

    expect((await editar('prod_modelos', modelo.id, { numero: 5 }, tokenAdmin)).status).toBe(400)
    expect((await excluir('prod_modelos', modelo.id, tokenAdmin)).status).toBe(400)
    expect((await editar('prod_modelos', modelo.id, { nome: 'Arte 4 nova' }, tokenGestor)).status).toBe(200)
  })

  it('quantidade usada por produto LIVRE não pode ser excluída nem trocada', async () => {
    const livre = await garantirLivre()
    const q = await garantirQuantidade(35)
    const tipo = await criarOk('prod_tipos', { codigo: 'CADTQ', nome: 'Tipo Q', ...tipoBase, tem_modelo: false })
    await criarOk('prec_produtos', { ...produto, tema: livre.id, tipo_produto: tipo.id, qtd_por_kit: 35 })

    expect((await excluir('prod_quantidades', q.id, tokenAdmin)).status).toBe(400)
    expect((await editar('prod_quantidades', q.id, { numero: 36 }, tokenAdmin)).status).toBe(400)
  })

  it('sem produto usando: trocar código e excluir são permitidos', async () => {
    const tema = await criarOk('prod_temas', { codigo: 'CADLV', nome: 'Tema livre de uso', ativo: true })
    expect((await editar('prod_temas', tema.id, { codigo: 'CADLW' }, tokenAdmin)).status).toBe(200)
    expect((await excluir('prod_temas', tema.id, tokenAdmin)).status).toBe(204)
    const tipo = await criarOk('prod_tipos', { codigo: 'CADLV', nome: 'Tipo sem uso', ...tipoBase })
    expect((await editar('prod_tipos', tipo.id, { codigo: 'CADLW', tem_modelo: true }, tokenAdmin)).status).toBe(200)
    expect((await excluir('prod_tipos', tipo.id, tokenAdmin)).status).toBe(204)
    const q = await garantirQuantidade(98)
    expect((await excluir('prod_quantidades', q.id, tokenAdmin)).status).toBe(204)
  })

  it('tema LIVRE: não pode ser excluído, desativado nem ter o código trocado', async () => {
    const livre = await garantirLivre()
    expect((await excluir('prod_temas', livre.id, tokenAdmin)).status).toBe(400)
    expect((await editar('prod_temas', livre.id, { ativo: false }, tokenAdmin)).status).toBe(400)
    expect((await editar('prod_temas', livre.id, { codigo: 'GENER' }, tokenAdmin)).status).toBe(400)
    expect((await editar('prod_temas', livre.id, { nome: 'Genérico' }, tokenAdmin)).status).toBe(200)
  })
})
