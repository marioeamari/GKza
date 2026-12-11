// Testes de regressão de servidor — exportação, exclusão com manter_base e
// limpeza de sobras de produtos (ETAPA 4). Rodam contra um PocketBase real
// (pocketbase/tests/setup.ts). Credenciais FALSAS por env — nenhum segredo.
//
// Contrato testado:
//  - GET  /backend/v1/produtos/exportar — 401 visitante, 403 gestor, 200 admin.
//  - POST /backend/v1/produtos/excluir com manter_base: true preserva produtos_base;
//    sem a opção, o produtos_base órfão é apagado; 101 ids → 400.
//  - POST /backend/v1/produtos/limpar-sobras — só admin; apaga composto sem
//    espelho e grupo com 1 membro; mantém produtos_base; backup "limpeza_total".

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { subirServidorTeste, type ServidorTeste } from './setup'

let servidor: ServidorTeste
let tokenAdmin: string
let tokenGestor: string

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

async function criarRegistro(colecao: string, corpo: Record<string, unknown>): Promise<string> {
  const r = await api(`/api/collections/${colecao}/records`, {
    metodo: 'POST',
    headers: { Authorization: servidor.superToken },
    corpo,
  })
  expect(r.status).toBe(200)
  return r.json.id as string
}

// produtos_base exige tipo e fornecedor; produtos exige classificacao
// (campos obrigatórios do retrato pocketbase/tests/pb_schema.json).
let fornecedorTesteId = ''
async function criarBase(nome: string, sku: string): Promise<string> {
  if (!fornecedorTesteId) {
    fornecedorTesteId = await criarRegistro('fornecedores', {
      razao_social: 'Fornecedor Teste Limpeza',
      nome_fantasia: 'Fornecedor Teste',
    })
  }
  return criarRegistro('produtos_base', { nome, sku, tipo: 'revenda', fornecedor: fornecedorTesteId })
}

async function registroExiste(colecao: string, id: string): Promise<boolean> {
  const r = await api(`/api/collections/${colecao}/records/${id}`, {
    headers: { Authorization: servidor.superToken },
  })
  return r.status === 200
}

beforeAll(async () => {
  servidor = await subirServidorTeste()
  tokenAdmin = await criarAuthUser('admin-limpeza@teste.invalid', 'senha-falsa-admin-limpeza-123', 'admin')
  tokenGestor = await criarAuthUser('gestor-limpeza@teste.invalid', 'senha-falsa-gestor-limpeza-123', 'gestor')
}, 120000)

afterAll(() => {
  servidor?.parar()
})

describe('produtos/exportar — exportação para backup (ETAPA 4)', () => {
  it('visitante 401, gestor 403, admin 200 com sku_por_canal como objeto', async () => {
    await criarRegistro('prec_produtos', {
      nome: 'Produto Limpeza Export',
      sku: 'TST-LIMP-EXP-1',
      tipo: 'revenda',
      status: 'ativo',
      sku_por_canal: { ml: 3 },
    })

    const anonimo = await api('/backend/v1/produtos/exportar')
    expect(anonimo.status).toBe(401)

    const gestor = await api('/backend/v1/produtos/exportar', { headers: { Authorization: tokenGestor } })
    expect(gestor.status).toBe(403)

    const admin = await api('/backend/v1/produtos/exportar', { headers: { Authorization: tokenAdmin } })
    expect(admin.status).toBe(200)
    expect(Array.isArray(admin.json.produtos)).toBe(true)
    expect(Array.isArray(admin.json.compostos)).toBe(true)
    expect(Array.isArray(admin.json.cenarios)).toBe(true)
    expect(Array.isArray(admin.json.kits)).toBe(true)
    const produto = (admin.json.produtos as Record<string, unknown>[]).find(
      (p) => p.sku === 'TST-LIMP-EXP-1',
    )
    expect(produto).toBeTruthy()
    expect(produto?.sku_por_canal).toEqual({ ml: 3 })
  })
})

describe('produtos/excluir — manter_base (ETAPA 4)', () => {
  it('com manter_base: true apaga o produto e o produtos_base continua existindo', async () => {
    const base = await criarBase('Base MB', 'TST-MB-BASE')
    const origem = await criarRegistro('produtos', { nome: 'Origem MB', sku: 'TST-MB-ORI', classificacao: 'revenda', base_origem: base })
    const produto = await criarRegistro('prec_produtos', {
      nome: 'Produto MB',
      sku: 'TST-MB-1',
      tipo: 'revenda',
      status: 'ativo',
      origem_id: origem,
      base_origem: base,
    })

    const r = await api('/backend/v1/produtos/excluir', {
      metodo: 'POST',
      headers: { Authorization: tokenAdmin },
      corpo: { ids: [produto], manter_base: true },
    })
    expect(r.status).toBe(200)
    expect(r.json.excluidos).toBe(1)
    expect(await registroExiste('prec_produtos', produto)).toBe(false)
    expect(await registroExiste('produtos_base', base)).toBe(true)
  })

  it('sem manter_base: o produtos_base órfão é apagado (comportamento atual)', async () => {
    const base = await criarBase('Base Órfã', 'TST-ORF-BASE')
    const origem = await criarRegistro('produtos', { nome: 'Origem Órfã', sku: 'TST-ORF-ORI', classificacao: 'revenda', base_origem: base })
    const produto = await criarRegistro('prec_produtos', {
      nome: 'Produto Órfão',
      sku: 'TST-ORF-1',
      tipo: 'revenda',
      status: 'ativo',
      origem_id: origem,
      base_origem: base,
    })

    const r = await api('/backend/v1/produtos/excluir', {
      metodo: 'POST',
      headers: { Authorization: tokenAdmin },
      corpo: { ids: [produto] },
    })
    expect(r.status).toBe(200)
    expect(r.json.excluidos).toBe(1)
    expect(await registroExiste('produtos_base', base)).toBe(false)
  })

  it('com 101 ids: 400', async () => {
    const ids = Array.from({ length: 101 }, (_, i) => `id-falso-${i}`)
    const r = await api('/backend/v1/produtos/excluir', {
      metodo: 'POST',
      headers: { Authorization: tokenAdmin },
      corpo: { ids, manter_base: true },
    })
    expect(r.status).toBe(400)
  })
})

describe('produtos/limpar-sobras (ETAPA 4)', () => {
  it('só admin; apaga composto sem espelho e grupo com 1 membro; mantém produtos_base; grava backup', async () => {
    const base = await criarBase('Base Limpeza Teste', 'TST-LIMP-BASE')
    const composto = await criarRegistro('produtos', {
      nome: 'Composto Sobra Teste',
      sku: 'TST-LIMP-COMP-1',
      classificacao: 'revenda',
      base_origem: base,
    })
    const grupo = await criarRegistro('prec_triagem_grupos', {
      titulo: 'Grupo Sobra Teste',
      membros: ['membro-unico'],
    })

    const gestor = await api('/backend/v1/produtos/limpar-sobras', {
      metodo: 'POST',
      headers: { Authorization: tokenGestor },
    })
    expect(gestor.status).toBe(403)
    expect(await registroExiste('produtos', composto)).toBe(true)

    const admin = await api('/backend/v1/produtos/limpar-sobras', {
      metodo: 'POST',
      headers: { Authorization: tokenAdmin },
    })
    expect(admin.status).toBe(200)
    expect(admin.json.produtos_removidos).toBeGreaterThanOrEqual(1)
    expect(admin.json.grupos_removidos).toBeGreaterThanOrEqual(1)

    expect(await registroExiste('produtos', composto)).toBe(false)
    expect(await registroExiste('prec_triagem_grupos', grupo)).toBe(false)
    expect(await registroExiste('produtos_base', base)).toBe(true)

    const backups = await api(
      `/api/collections/backup_remocoes/records?filter=${encodeURIComponent(
        `registro_id = "${composto}" && motivo = "limpeza_total"`,
      )}`,
      { headers: { Authorization: servidor.superToken } },
    )
    expect(backups.status).toBe(200)
    expect((backups.json.items as unknown[]).length).toBeGreaterThanOrEqual(1)
  })
})
