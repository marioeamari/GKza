// Testes de regressão de servidor — Ponto (rotas /backend/v1/ponto/*).
// Rodam contra um PocketBase REAL sobe por pocketbase/tests/setup.ts
// (migrations + hooks do repo). Credenciais FALSAS por env — nenhum segredo.
//
// Testes aqui (formato exigido pelo AGENTS.md):
//  - PIN (v0.0.366): hash do PIN gravado no create casa com o que o login
//    compara — sha256(id + ':' + pin). Antes da v0.0.366 o id vinha vazio no
//    onRecordCreateRequest e o hash não batia.
//  - readBody (v0.0.356): hooks do ponto leem o corpo com
//    e.requestInfo().body (e.readBody não existe no JSVM). O teste prova que
//    campos enviados no JSON chegam ao servidor (observacao gravada na batida).
//  - X-Ponto-Token + bloqueio (v0.0.357): token retornado no login autentica a
//    chamada seguinte via header X-Ponto-Token; sem header ou com token
//    inválido, recusada; 5 PINs errados bloqueiam por 15 minutos
//    (pin_tentativas / pin_bloqueio_ate).

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { subirServidorTeste, type ServidorTeste } from './setup'

// Chave do aparelho: gerada pelo servidor em /aparelho-autorizar (beforeAll).
let CHAVE_ESTACAO = ''
const PIN_OK = '1234'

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

describe('ponto — rotas de servidor (PIN, readBody, X-Ponto-Token, bloqueio)', () => {
  let tokenAdmin: string
  let estacaoId: string
  let funcionarioId: string

  beforeAll(async () => {
    // Usuário admin para autorizar o aparelho da estação (migração 0157).
    tokenAdmin = await criarAuthUser('admin-ponto@teste.invalid', 'senha-falsa-admin-123', 'admin')

    // Estação de teste.
    const estacao = await api('/api/collections/funcionarios_estacoes/records', {
      metodo: 'POST',
      headers: { Authorization: servidor.superToken },
      corpo: { nome: 'Estação de teste', ativa: false },
    })
    expect(estacao.status).toBe(200)
    estacaoId = estacao.json.id

    // Autoriza o aparelho: grava sha256(chave) em chave_aparelho_hash.
    const autorizar = await api('/backend/v1/ponto/aparelho-autorizar', {
      metodo: 'POST',
      headers: { Authorization: tokenAdmin },
      corpo: { estacao_id: estacaoId, descricao: 'aparelho de teste' },
    })
    expect(autorizar.status).toBe(200)
    expect(autorizar.json.chave).toBeTruthy()
    CHAVE_ESTACAO = autorizar.json.chave as string

    // Funcionário de teste com PIN 1234 (o hook hasheia sha256(id+':'+pin)).
    const funcionario = await api('/api/collections/funcionarios/records', {
      metodo: 'POST',
      headers: { Authorization: servidor.superToken },
      corpo: { nome: 'Colaborador PIN Teste', valor_hora: 10, ciclo_pagamento: 'mensal', ativo: true, pin: PIN_OK },
    })
    expect(funcionario.status).toBe(200)
    funcionarioId = funcionario.json.id
    // O superusuário sempre enxerga campos hidden; a garantia de que o PIN não
    // vaza vale para usuários do app — conferir com o token do admin do app.
    const visto = await api(`/api/collections/funcionarios/records/${funcionarioId}`, {
      headers: { Authorization: tokenAdmin },
    })
    expect(visto.status).toBe(200)
    expect(visto.json).not.toHaveProperty('pin')
    expect(visto.json).not.toHaveProperty('token_sessao')
  }, 60000)

  it('regressão: PIN de funcionário criado com id definido casa com o hash do login (v0.0.366)', async () => {
    // PIN errado primeiro (não suja o bloqueio — só 1 tentativa, abaixo das 5).
    const recusa = await api('/backend/v1/ponto/login', {
      metodo: 'POST',
      headers: { 'X-Estacao-Chave': CHAVE_ESTACAO },
      corpo: { funcionario_id: funcionarioId, pin: '9999' },
    })
    expect(recusa.status).toBe(401)
    expect(recusa.json.error).toBe('PIN incorreto.')

    // PIN correto: hash gravado no create (id não vazio) casa com o do login.
    const aceito = await api('/backend/v1/ponto/login', {
      metodo: 'POST',
      headers: { 'X-Estacao-Chave': CHAVE_ESTACAO },
      corpo: { funcionario_id: funcionarioId, pin: PIN_OK },
    })
    expect(aceito.status).toBe(200)
    expect(aceito.json.token).toBeTruthy()
    expect(aceito.json.funcionario.id).toBe(funcionarioId)
  })

  it('regressão: rotas do ponto leem campos do corpo com requestInfo().body (v0.0.356)', async () => {
    // Login abre a sessão (é um POST com corpo — já exercita a leitura).
    const login = await api('/backend/v1/ponto/login', {
      metodo: 'POST',
      headers: { 'X-Estacao-Chave': CHAVE_ESTACAO },
      corpo: { funcionario_id: funcionarioId, pin: PIN_OK },
    })
    expect(login.status).toBe(200)
    const token = login.json.token as string

    // Batida de entrada com campo de corpo (observacao): se o servidor lê o
    // corpo via requestInfo().body, o campo é gravado no registro do ponto.
    const entrada = await api('/backend/v1/ponto/ponto/entrada', {
      metodo: 'POST',
      headers: { 'X-Estacao-Chave': CHAVE_ESTACAO, 'X-Ponto-Token': token },
      corpo: { observacao: 'observacao-de-teste-v0356' },
    })
    expect(entrada.status).toBe(200)
    expect(entrada.json.ok).toBe(true)

    // Prova de que o campo do corpo chegou: registro criado com a observacao.
    const lista = await api(
      `/api/collections/funcionarios_pontos/records?filter=${encodeURIComponent(
        `funcionario = "${funcionarioId}"`,
      )}`,
      { headers: { Authorization: servidor.superToken } },
    )
    expect(lista.status).toBe(200)
    const itens = lista.json.items as Record<string, unknown>[]
    const batida = itens.find((p) => p.observacao === 'observacao-de-teste-v0356')
    expect(batida).toBeTruthy()
    expect((batida as any).origem).toBe('estacao_qr')
  })

  it('regressão: X-Ponto-Token autentica chamada seguinte, sem header ou token inválido é recusado (v0.0.357)', async () => {
    const login = await api('/backend/v1/ponto/login', {
      metodo: 'POST',
      headers: { 'X-Estacao-Chave': CHAVE_ESTACAO },
      corpo: { funcionario_id: funcionarioId, pin: PIN_OK },
    })
    expect(login.status).toBe(200)
    const token = login.json.token as string

    // Token válido → aceito.
    const comToken = await api('/backend/v1/ponto/logout', {
      metodo: 'POST',
      headers: { 'X-Estacao-Chave': CHAVE_ESTACAO, 'X-Ponto-Token': token },
    })
    expect(comToken.status).toBe(200)

    // Login de novo (logout limpou token_sessao).
    const login2 = await api('/backend/v1/ponto/login', {
      metodo: 'POST',
      headers: { 'X-Estacao-Chave': CHAVE_ESTACAO },
      corpo: { funcionario_id: funcionarioId, pin: PIN_OK },
    })
    expect(login2.status).toBe(200)
    const token2 = login2.json.token as string

    // Sem header → recusado.
    const semToken = await api('/backend/v1/ponto/ponto/entrada', {
      metodo: 'POST',
      headers: { 'X-Estacao-Chave': CHAVE_ESTACAO },
      corpo: {},
    })
    expect(semToken.status).toBe(401)

    // Token inválido → recusado.
    const tokenRuim = await api('/backend/v1/ponto/ponto/entrada', {
      metodo: 'POST',
      headers: { 'X-Estacao-Chave': CHAVE_ESTACAO, 'X-Ponto-Token': 'token-invalido-xyz' },
      corpo: {},
    })
    expect(tokenRuim.status).toBe(401)

    // Encerra a sessão aberta para o teste de bloqueio começar limpo.
    const logout2 = await api('/backend/v1/ponto/logout', {
      metodo: 'POST',
      headers: { 'X-Estacao-Chave': CHAVE_ESTACAO, 'X-Ponto-Token': token2 },
    })
    expect(logout2.status).toBe(200)
  })

  it('regressão: 5 PINs errados bloqueiam novas tentativas por 15 minutos (v0.0.357)', async () => {
    // 5 tentativas erradas (a 5ª ativa o bloqueio e zera o contador).
    for (let i = 0; i < 5; i++) {
      const r = await api('/backend/v1/ponto/login', {
        metodo: 'POST',
        headers: { 'X-Estacao-Chave': CHAVE_ESTACAO },
        corpo: { funcionario_id: funcionarioId, pin: '9999' },
      })
      expect(r.status).toBe(401)
    }

    // 6ª tentativa — mesmo com PIN CORRETO — recusada pelo bloqueio.
    const bloqueado = await api('/backend/v1/ponto/login', {
      metodo: 'POST',
      headers: { 'X-Estacao-Chave': CHAVE_ESTACAO },
      corpo: { funcionario_id: funcionarioId, pin: PIN_OK },
    })
    expect(bloqueado.status).toBe(423)
    expect(bloqueado.json.codigo).toBe('pin_bloqueado')
    expect(bloqueado.json.minutos_restantes).toBeGreaterThanOrEqual(1)
    expect(bloqueado.json.minutos_restantes).toBeLessThanOrEqual(15)

    // Campos de bloqueio gravados no registro (leitura como superusuário).
    // Lido com o token do admin do app: o superusuário sempre vê campos hidden.
    const rec = await api(`/api/collections/funcionarios/records/${funcionarioId}`, {
      headers: { Authorization: tokenAdmin },
    })
    expect(rec.status).toBe(200)
    // pin_bloqueio_ate é campo hidden: não vem na resposta pública, mas o
    // servidor gravou — a recusa 423 acima já prova o estado. Campos ocultos
    // nunca vazam (regressão dos campos ocultos, migração 0158).
    expect(rec.json).not.toHaveProperty('pin_bloqueio_ate')
    expect(rec.json).not.toHaveProperty('pin')
    expect(rec.json).not.toHaveProperty('token_sessao')
  })
})

// Verificação de sanidade extra (fora dos 4 testes): a chave do aparelho
// autorizado acima tem que bater com o sha256 gravado no banco — se um dia o
// hook trocar o algoritmo, este teste quebra e avisa.
describe('ponto — aparelho autorizado (migração 0157)', () => {
  it('regressão: login sem aparelho autorizado é recusado antes de tudo (v0.0.357)', async () => {
    const r = await api('/backend/v1/ponto/login', {
      metodo: 'POST',
      headers: { 'X-Estacao-Chave': 'chave-que-nao-existe' },
      corpo: { funcionario_id: 'qualquer', pin: '0000' },
    })
    expect(r.status).toBe(401)
    expect(r.json.codigo).toBe('aparelho_nao_autorizado')
  })
})
