// Testes de regressão de servidor — exclusão de produto com backup (v0.0.359).
// Rodam contra um PocketBase REAL sobe por pocketbase/tests/setup.ts
// (migrations + hooks do repo). Credenciais FALSAS por env — nenhum segredo.
//
// Contrato testado (pocketbase/hooks/produtos_excluir.js):
//  - POST /backend/v1/produtos/excluir — só role admin ou gestor (403 para os
//    demais); corpo { ids: [...] } de prec_produtos.
//  - Grava em backup_remocoes (motivo "exclusao_produto", dados_json completo)
//    ANTES de qualquer exclusão.
//  - Remove o produto de kits (prec_kits.itens) e de
//    prec_triagem_grupos.membros.
//  - Apaga prec_precificacoes do produto; NUNCA toca em producao_produtos,
//    producao_dias_itens nem vendas.
//  - GET /backend/v1/produtos/excluir/previa?id=... devolve contagens
//    (cenários/kits/orçamentos).

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { subirServidorTeste, type ServidorTeste } from './setup'

let servidor: ServidorTeste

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

beforeAll(async () => {
  servidor = await subirServidorTeste()
}, 120000)

afterAll(() => {
  servidor?.parar()
})

describe('produtos/excluir — exclusão com backup (v0.0.359)', () => {
  let tokenAdmin: string
  let tokenGestor: string
  let tokenOperador: string
  let produtoId: string
  let cenarioId: string
  let kitId: string
  let grupoId: string
  let producaoId: string

  beforeAll(async () => {
    tokenAdmin = await criarAuthUser('admin-exclusao@teste.invalid', 'senha-falsa-admin-123', 'admin')
    tokenGestor = await criarAuthUser('gestor-exclusao@teste.invalid', 'senha-falsa-gestor-123', 'gestor')
    tokenOperador = await criarAuthUser('operador-exclusao@teste.invalid', 'senha-falsa-operador-123', 'financeiro')

    // Produto comercial de teste.
    const produto = await api('/api/collections/prec_produtos/records', {
      metodo: 'POST',
      headers: { Authorization: servidor.superToken },
      corpo: { nome: 'Produto Teste Exclusao', sku: 'TST-EXC-1', tipo: 'revenda', status: 'ativo' },
    })
    expect(produto.status).toBe(200)
    produtoId = produto.json.id

    // Canal de venda (exigido pelo cenário).
    const canal = await api('/api/collections/prec_canais/records', {
      metodo: 'POST',
      headers: { Authorization: servidor.superToken },
      corpo: { nome: 'Canal Teste Exclusao', tipo: 'marketplace' },
    })
    expect(canal.status).toBe(200)

    // Cenário de precificação ligado ao produto.
    const cenario = await api('/api/collections/prec_precificacoes/records', {
      metodo: 'POST',
      headers: { Authorization: servidor.superToken },
      corpo: {
        produto: produtoId,
        canal: canal.json.id,
        versao: 1,
        premissas: { origem: 'teste' },
        resultado: { preco: 10 },
        status: 'aprovada',
        preco_aprovado: 10,
      },
    })
    expect(cenario.status).toBe(200)
    cenarioId = cenario.json.id

    // Kit que contém o produto como item (produto_pai diferente).
    const pai = await api('/api/collections/prec_produtos/records', {
      metodo: 'POST',
      headers: { Authorization: servidor.superToken },
      corpo: { nome: 'Kit Pai Teste', sku: 'TST-EXC-KIT', tipo: 'kit', status: 'ativo' },
    })
    expect(pai.status).toBe(200)
    const kit = await api('/api/collections/prec_kits/records', {
      metodo: 'POST',
      headers: { Authorization: servidor.superToken },
      corpo: {
        produto_pai: pai.json.id,
        itens: [{ produto: produtoId, quantidade: 2 }],
      },
    })
    expect(kit.status).toBe(200)
    kitId = kit.json.id

    // Grupo de triagem com o produto em membros.
    const grupo = await api('/api/collections/prec_triagem_grupos/records', {
      metodo: 'POST',
      headers: { Authorization: servidor.superToken },
      corpo: { titulo: 'Grupo Teste Exclusao', membros: [produtoId] },
    })
    expect(grupo.status).toBe(200)
    grupoId = grupo.json.id

    // Produção que usa o produto — deve SOBREVIVER à exclusão.
    const producao = await api('/api/collections/producao_produtos/records', {
      metodo: 'POST',
      headers: { Authorization: servidor.superToken },
      corpo: { nome: 'Produto Teste Exclusao', codigo_referencia: 'TST-EXC-1', custo_unitario: 5 },
    })
    expect(producao.status).toBe(200)
    producaoId = producao.json.id
  }, 60000)

  it('regressão: prévia de exclusão devolve contagens de cenários e kits (v0.0.359)', async () => {
    const r = await api(`/backend/v1/produtos/excluir/previa?id=${produtoId}`, {
      headers: { Authorization: tokenAdmin },
    })
    expect(r.status).toBe(200)
    expect(r.json.produto.id).toBe(produtoId)
    expect(r.json.cenarios).toBe(1)
    expect(r.json.kits_como_item).toBe(1)
  })

  it('regressão: exclusão de produto é recusada para quem não é admin nem gestor (v0.0.359)', async () => {
    const operador = await api('/backend/v1/produtos/excluir', {
      metodo: 'POST',
      headers: { Authorization: tokenOperador },
      corpo: { ids: [produtoId] },
    })
    expect(operador.status).toBe(403)

    // Anônimo também é recusado (rota exige auth).
    const anonimo = await api('/backend/v1/produtos/excluir', {
      metodo: 'POST',
      corpo: { ids: [produtoId] },
    })
    expect([401, 403]).toContain(anonimo.status)

    // Gestor pode (o produto continua lá — a exclusão real é outro teste).
    const gestor = await api('/backend/v1/produtos/excluir/previa', {
      headers: { Authorization: tokenGestor },
    })
    // Sem id → 400, mas passou do 403: role gestor aceito.
    expect(gestor.status).toBe(400)
  })

  it('regressão: exclusão de produto grava backup, limpa kits/grupos e preserva produção (v0.0.359)', async () => {
    const r = await api('/backend/v1/produtos/excluir', {
      metodo: 'POST',
      headers: { Authorization: tokenAdmin },
      corpo: { ids: [produtoId] },
    })
    expect(r.status).toBe(200)
    expect(r.json.excluidos).toBe(1)
    expect(r.json.erros).toHaveLength(0)

    // Produto apagado.
    const produtoDepois = await api(`/api/collections/prec_produtos/records/${produtoId}`, {
      headers: { Authorization: servidor.superToken },
    })
    expect(produtoDepois.status).toBe(404)

    // Cenário de precificação apagado (com backup).
    const cenarioDepois = await api(`/api/collections/prec_precificacoes/records/${cenarioId}`, {
      headers: { Authorization: servidor.superToken },
    })
    expect(cenarioDepois.status).toBe(404)

    // Kit perdeu o item (mas o kit continua).
    const kitDepois = await api(`/api/collections/prec_kits/records/${kitId}`, {
      headers: { Authorization: servidor.superToken },
    })
    expect(kitDepois.status).toBe(200)
    const itensBrutos = kitDepois.json.itens
    const itens = typeof itensBrutos === 'string' ? JSON.parse(itensBrutos || '[]') : itensBrutos
    expect(itens).toHaveLength(0)

    // Grupo de triagem perdeu o membro (mas o grupo continua).
    const grupoDepois = await api(`/api/collections/prec_triagem_grupos/records/${grupoId}`, {
      headers: { Authorization: servidor.superToken },
    })
    expect(grupoDepois.status).toBe(200)
    const membrosBrutos = grupoDepois.json.membros
    const membros = typeof membrosBrutos === 'string' ? JSON.parse(membrosBrutos || '[]') : membrosBrutos
    expect(membros).toHaveLength(0)

    // PRODUÇÃO SOBREVIVE (regra 7 do hook).
    const producaoDepois = await api(`/api/collections/producao_produtos/records/${producaoId}`, {
      headers: { Authorization: servidor.superToken },
    })
    expect(producaoDepois.status).toBe(200)
    expect(producaoDepois.json.id).toBe(producaoId)

    // Backups gravados: prec_produtos, prec_precificacoes e prec_kits (estado
    // anterior do kit antes da limpeza do item).
    const backups = await api(
      `/api/collections/backup_remocoes/records?filter=${encodeURIComponent(
        `registro_id = "${produtoId}" && motivo = "exclusao_produto"`,
      )}`,
      { headers: { Authorization: servidor.superToken } },
    )
    expect(backups.status).toBe(200)
    const itensBackup = backups.json.items as Record<string, unknown>[]
    const backupProduto = itensBackup.find((b) => b.origem_colecao === 'prec_produtos')
    expect(backupProduto).toBeTruthy()
    const dados = JSON.parse(String(backupProduto?.dados_json || '{}'))
    expect(dados.id).toBe(produtoId)
    expect(dados.nome).toBe('Produto Teste Exclusao')

    const backupsKit = await api(
      `/api/collections/backup_remocoes/records?filter=${encodeURIComponent(
        `origem_colecao = "prec_kits" && motivo = "exclusao_produto"`,
      )}`,
      { headers: { Authorization: servidor.superToken } },
    )
    expect(backupsKit.status).toBe(200)
    expect((backupsKit.json.items as unknown[]).length).toBeGreaterThanOrEqual(1)

    const backupsCenario = await api(
      `/api/collections/backup_remocoes/records?filter=${encodeURIComponent(
        `origem_colecao = "prec_precificacoes" && motivo = "exclusao_produto"`,
      )}`,
      { headers: { Authorization: servidor.superToken } },
    )
    expect(backupsCenario.status).toBe(200)
    expect((backupsCenario.json.items as unknown[]).length).toBeGreaterThanOrEqual(1)
  })
})
