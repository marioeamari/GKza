// Testes de servidor — regra do SKU em prec_produtos (ETAPA 5, migration 0160,
// hook pocketbase/hooks/sku_produtos.js). Rodam contra um PocketBase real
// (pocketbase/tests/setup.ts). Credenciais FALSAS por env — nenhum segredo.
//
// O servidor de teste importa só o esquema (as migrations não rodam), então os
// temas, tipos, modelos e quantidades são criados aqui, com códigos próprios
// deste arquivo para não colidir com sku-cadastros.test.ts.

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { subirServidorTeste, type ServidorTeste } from './setup'

let servidor: ServidorTeste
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

async function criar(colecao: string, corpo: Record<string, unknown>, token?: string) {
  return api(`/api/collections/${colecao}/records`, {
    metodo: 'POST',
    headers: { Authorization: token || servidor.superToken },
    corpo,
  })
}

async function criarOk(colecao: string, corpo: Record<string, unknown>): Promise<any> {
  const r = await criar(colecao, corpo)
  expect(r.status, JSON.stringify(r.json)).toBe(200)
  return r.json
}

async function ler(colecao: string, id: string): Promise<any> {
  const r = await api(`/api/collections/${colecao}/records/${id}`, {
    headers: { Authorization: servidor.superToken },
  })
  expect(r.status).toBe(200)
  return r.json
}

async function garantirLivre(): Promise<string> {
  const r = await api(`/api/collections/prod_temas/records?filter=${encodeURIComponent("codigo='LIVRE'")}`, {
    headers: { Authorization: servidor.superToken },
  })
  if (r.json?.items?.length) return r.json.items[0].id
  return (await criarOk('prod_temas', { codigo: 'LIVRE', nome: 'Genérico sem tema', ativo: true })).id
}

async function garantirQuantidade(numero: number): Promise<void> {
  const r = await api(`/api/collections/prod_quantidades/records?filter=${encodeURIComponent(`numero=${numero}`)}`, {
    headers: { Authorization: servidor.superToken },
  })
  if (r.json?.items?.length) return
  await criarOk('prod_quantidades', { numero, ativo: true })
}

const base = { nome: 'Produto SKU', tipo: 'revenda', status: 'ativo' }
let livre = ''
let temaGta = ''
let tipoComModelo = ''
let tipoSemModelo = ''
let tipoDesativado = ''

beforeAll(async () => {
  servidor = await subirServidorTeste()
  tokenGestor = await criarAuthUser('gestor-sku@teste.invalid', 'senha-falsa-gestor-sku-123', 'gestor')
  tokenFinanceiro = await criarAuthUser('fin-sku@teste.invalid', 'senha-falsa-fin-sku-123', 'financeiro')
  livre = await garantirLivre()
  for (const n of [1, 5, 10, 12]) await garantirQuantidade(n)
  temaGta = (await criarOk('prod_temas', { codigo: 'SKUGTA', nome: 'GTA (teste SKU)', ativo: true })).id
  tipoComModelo = (
    await criarOk('prod_tipos', {
      codigo: 'SKBPE',
      nome: 'Banho catálogo (teste)',
      peca: 'banho',
      origem: 'catalogo',
      tem_modelo: true,
      ativo: true,
    })
  ).id
  tipoSemModelo = (
    await criarOk('prod_tipos', {
      codigo: 'SKBPS',
      nome: 'Banho personalizado (teste)',
      peca: 'banho',
      origem: 'personalizado',
      tem_modelo: false,
      exige_arte_cliente: true,
      ativo: true,
    })
  ).id
  tipoDesativado = (
    await criarOk('prod_tipos', {
      codigo: 'SKOFF',
      nome: 'Tipo desativado (teste)',
      peca: 'rosto',
      origem: 'fornecedor',
      ativo: false,
    })
  ).id
  await criarOk('prod_modelos', { tema: temaGta, numero: 7, nome: 'Arte 7', ativo: true })
  await criarOk('prod_modelos', { tema: temaGta, numero: 8, nome: 'Arte 8 (desativada)', ativo: false })
}, 120000)

afterAll(() => {
  servidor?.parar()
})

describe('prec_produtos — SKU montado no servidor (ETAPA 5)', () => {
  it('ignora o sku do navegador e grava TEMA-TIPO-Mnn', async () => {
    const p = await criarOk('prec_produtos', {
      ...base,
      sku: 'QUALQUER',
      tema: temaGta,
      tipo_produto: tipoComModelo,
      modelo_num: 7,
    })
    expect(p.sku).toBe('SKUGTA-SKBPE-M07')
  })

  it('tipo sem modelo: TEMA-TIPO', async () => {
    const p = await criarOk('prec_produtos', { ...base, sku: 'x', tema: temaGta, tipo_produto: tipoSemModelo })
    expect(p.sku).toBe('SKUGTA-SKBPS')
  })

  it('tema LIVRE: quantidade com 2 dígitos; vazia vira Q01', async () => {
    const q10 = await criarOk('prec_produtos', {
      ...base,
      sku: 'x',
      tema: livre,
      tipo_produto: tipoSemModelo,
      qtd_por_kit: 10,
    })
    expect(q10.sku).toBe('LIVRE-SKBPS-Q10')
    const q1 = await criarOk('prec_produtos', { ...base, sku: 'x', tema: livre, tipo_produto: tipoComModelo })
    expect(q1.sku).toBe('LIVRE-SKBPE-Q01')
    expect(q1.qtd_por_kit).toBe(1)
  })

  it('tipo com modelo sem modelo_num → 400; LIVRE com modelo → 400; modelo não cadastrado → 400', async () => {
    const semModelo = await criar('prec_produtos', { ...base, sku: 'x', tema: temaGta, tipo_produto: tipoComModelo })
    expect(semModelo.status).toBe(400)
    expect(semModelo.json.message).toMatch(/exige o número do modelo/)

    const livreComModelo = await criar('prec_produtos', {
      ...base,
      sku: 'x',
      tema: livre,
      tipo_produto: tipoComModelo,
      modelo_num: 3,
      qtd_por_kit: 5,
    })
    expect(livreComModelo.status).toBe(400)
    expect(livreComModelo.json.message).toMatch(/LIVRE não tem modelo/)

    const modeloInexistente = await criar('prec_produtos', {
      ...base,
      sku: 'x',
      tema: temaGta,
      tipo_produto: tipoComModelo,
      modelo_num: 55,
    })
    expect(modeloInexistente.status).toBe(400)
    expect(modeloInexistente.json.message).toMatch(/não está cadastrado no tema SKUGTA/)
  })

  it('quantidade não cadastrada no LIVRE → 400', async () => {
    const r = await criar('prec_produtos', { ...base, sku: 'x', tema: livre, tipo_produto: tipoSemModelo, qtd_por_kit: 7 })
    expect(r.status).toBe(400)
    expect(r.json.message).toMatch(/quantidade 7 não está cadastrada/)
  })

  it('dois produtos com o mesmo sku calculado → o segundo é recusado', async () => {
    await criarOk('prec_produtos', { ...base, sku: 'x', tema: livre, tipo_produto: tipoSemModelo, qtd_por_kit: 12 })
    const r = await criar('prec_produtos', { ...base, sku: 'x', tema: livre, tipo_produto: tipoSemModelo, qtd_por_kit: 12 })
    expect(r.status).toBe(400)
    expect(r.json.message).toMatch(/Já existe um produto com o SKU LIVRE-SKBPS-Q12/)
  })

  it('tipo ou modelo desativado não pode ser escolhido em produto novo', async () => {
    const tipo = await criar('prec_produtos', { ...base, sku: 'x', tema: temaGta, tipo_produto: tipoDesativado })
    expect(tipo.status).toBe(400)
    expect(tipo.json.message).toMatch(/desativado/)
    const modelo = await criar('prec_produtos', {
      ...base,
      sku: 'x',
      tema: temaGta,
      tipo_produto: tipoComModelo,
      modelo_num: 8,
    })
    expect(modelo.status).toBe(400)
    expect(modelo.json.message).toMatch(/modelo 08 está desativado/)
  })

  it('produto existente continua editável depois que o tema é desativado', async () => {
    const tema = (await criarOk('prod_temas', { codigo: 'SKUDES', nome: 'Tema a desativar', ativo: true })).id
    const p = await criarOk('prec_produtos', { ...base, sku: 'x', tema, tipo_produto: tipoSemModelo })
    const desativa = await api(`/api/collections/prod_temas/records/${tema}`, {
      metodo: 'PATCH',
      headers: { Authorization: servidor.superToken },
      corpo: { ativo: false },
    })
    expect(desativa.status).toBe(200)
    const edita = await api(`/api/collections/prec_produtos/records/${p.id}`, {
      metodo: 'PATCH',
      headers: { Authorization: servidor.superToken },
      corpo: { nome: 'Nome novo' },
    })
    expect(edita.status).toBe(200)
    expect(edita.json.sku).toBe('SKUDES-SKBPS')
  })

  it('mudar o modelo na edição recalcula o sku', async () => {
    await criarOk('prod_modelos', { tema: temaGta, numero: 9, nome: 'Arte 9', ativo: true })
    const p = await criarOk('prec_produtos', {
      ...base,
      sku: 'x',
      tema: temaGta,
      tipo_produto: tipoComModelo,
      modelo_num: 9,
    })
    expect(p.sku).toBe('SKUGTA-SKBPE-M09')
    await api(`/api/collections/prec_produtos/records/${p.id}`, {
      metodo: 'DELETE',
      headers: { Authorization: servidor.superToken },
    })
    const p2 = await criarOk('prec_produtos', { ...base, sku: 'x', tema: livre, tipo_produto: tipoSemModelo, qtd_por_kit: 5 })
    const r = await api(`/api/collections/prec_produtos/records/${p2.id}`, {
      metodo: 'PATCH',
      headers: { Authorization: servidor.superToken },
      corpo: { tema: temaGta, tipo_produto: tipoComModelo, modelo_num: 9, sku: 'ignorado' },
    })
    expect(r.status, JSON.stringify(r.json)).toBe(200)
    expect(r.json.sku).toBe('SKUGTA-SKBPE-M09')
  })
})

describe('prec_produtos — fora do padrão (ETAPA 5)', () => {
  it('gestor cria com o sku normalizado', async () => {
    const r = await criar('prec_produtos', { ...base, sku: 'panoat-q03', fora_padrao: true }, tokenGestor)
    expect(r.status, JSON.stringify(r.json)).toBe(200)
    expect(r.json.sku).toBe('PANOAT-Q03')
  })

  it('financeiro não pode marcar fora do padrão (403)', async () => {
    const r = await criar('prec_produtos', { ...base, sku: 'pet-teste', fora_padrao: true }, tokenFinanceiro)
    expect(r.status).toBe(403)
  })

  it('sku com espaço → 400; com tema → 400', async () => {
    const espaco = await criar('prec_produtos', { ...base, sku: 'pano atoalhado q03', fora_padrao: true })
    expect(espaco.status).toBe(400)
    expect(espaco.json.message).toMatch(/sem espaço/)
    const comTema = await criar('prec_produtos', { ...base, sku: 'ABC-1', fora_padrao: true, tema: temaGta })
    expect(comTema.status).toBe(400)
  })

  it('produto antigo (sem tema, sem tipo, fora_padrao false) mantém o sku', async () => {
    const p = await criarOk('prec_produtos', { ...base, sku: 'Sku-Antigo 1' })
    expect(p.sku).toBe('Sku-Antigo 1')
  })
})

describe('prec_produtos — espelho em produtos (ETAPA 5)', () => {
  it('o registro de produtos recebe o mesmo sku', async () => {
    const origem = await criarOk('produtos', { nome: 'Origem SKU', sku: 'velho', classificacao: 'revenda' })
    const p = await criarOk('prec_produtos', {
      ...base,
      sku: 'x',
      tema: livre,
      tipo_produto: tipoSemModelo,
      qtd_por_kit: 1,
      origem_id: origem.id,
    })
    expect(p.sku).toBe('LIVRE-SKBPS-Q01')
    const prod = await ler('produtos', origem.id)
    expect(prod.sku).toBe('LIVRE-SKBPS-Q01')
  })
})
