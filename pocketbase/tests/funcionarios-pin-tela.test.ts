// Testes de regressão — PIN cadastrado pela TELA de Funcionários (usuário do
// app, NÃO superusuário) precisa valer no login da estação de ponto.
//
// Bug (dez/2026, v0.0.423): o admin digitava o PIN em "Editar Funcionário",
// salvava sem erro, mas na estação o PIN sempre dava "PIN incorreto" e, após 5
// tentativas, o colaborador era bloqueado por 15 minutos.
// Causa: desde a migration 0158 o campo pin é HIDDEN e o PocketBase apaga
// campos hidden do corpo de quem não é superusuário — o hook funcionarios_pin
// nunca recebia o PIN. Correção: a tela salva o funcionário SEM pin e define o
// PIN pela rota POST /backend/v1/ponto/funcionario-pin.

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { subirServidorTeste, type ServidorTeste } from './setup'

let servidor: ServidorTeste
let chaveEstacao = ''
let tokenAdmin = ''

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

// Corpo idêntico ao que FuncionariosPage envia (funcForm).
function corpoTela(nome: string, extra: Record<string, unknown> = {}) {
  return {
    nome,
    cargo: '',
    salario_base: 1760,
    dias_mes: 22,
    horas_dia: 8,
    valor_hora: 10,
    hora_almoco_conta: true,
    ciclo_pagamento: 'semanal',
    pix: '49844823897',
    telefone: '',
    ativo: true,
    funcoes: [],
    ...extra,
  }
}

// O que a tela faz depois de salvar o funcionário quando um PIN foi digitado.
function definirPin(funcionarioId: string, pin: string, token = tokenAdmin) {
  return api('/backend/v1/ponto/funcionario-pin', {
    metodo: 'POST',
    headers: token ? { Authorization: token } : {},
    corpo: { funcionario_id: funcionarioId, pin },
  })
}

async function criarPelaTela(nome: string, pin?: string): Promise<string> {
  const criado = await api('/api/collections/funcionarios/records', {
    metodo: 'POST',
    headers: { Authorization: tokenAdmin },
    corpo: corpoTela(nome),
  })
  expect(criado.status).toBe(200)
  const id = criado.json.id as string
  if (pin) {
    const r = await definirPin(id, pin)
    expect(r.status).toBe(200)
    expect(JSON.stringify(r.json)).not.toContain(pin)
  }
  return id
}

function login(funcionarioId: string, pin: string) {
  return api('/backend/v1/ponto/login', {
    metodo: 'POST',
    headers: { 'X-Estacao-Chave': chaveEstacao },
    corpo: { funcionario_id: funcionarioId, pin },
  })
}

beforeAll(async () => {
  servidor = await subirServidorTeste()
  tokenAdmin = await criarAuthUser('admin-pin-tela@teste.invalid', 'senha-falsa-admin-456', 'admin')
  const estacao = await api('/api/collections/funcionarios_estacoes/records', {
    metodo: 'POST',
    headers: { Authorization: servidor.superToken },
    corpo: { nome: 'Estação PIN tela', ativa: false },
  })
  expect(estacao.status).toBe(200)
  const autorizar = await api('/backend/v1/ponto/aparelho-autorizar', {
    metodo: 'POST',
    headers: { Authorization: tokenAdmin },
    corpo: { estacao_id: estacao.json.id, descricao: 'aparelho PIN tela' },
  })
  expect(autorizar.status).toBe(200)
  chaveEstacao = autorizar.json.chave as string
}, 120000)

afterAll(() => {
  servidor?.parar()
})

describe('PIN definido pela tela (usuário admin do app)', () => {
  it('causa do bug: PocketBase descarta o pin enviado no PATCH por quem não é superusuário', async () => {
    const id = await criarPelaTela('PIN Tela Causa')
    const editado = await api(`/api/collections/funcionarios/records/${id}`, {
      metodo: 'PATCH',
      headers: { Authorization: tokenAdmin },
      corpo: corpoTela('PIN Tela Causa', { pin: '4321' }),
    })
    expect(editado.status).toBe(200)
    expect(editado.json).not.toHaveProperty('pin')
    // O PIN não foi gravado por esse caminho — por isso a tela usa a rota.
    expect((await login(id, '4321')).status).toBe(401)
  })

  it('regressão: PIN incluído ao EDITAR funcionário vale no login da estação (v0.0.423)', async () => {
    const id = await criarPelaTela('PIN Tela Editar')
    expect((await definirPin(id, '4321')).status).toBe(200)
    const r = await login(id, '4321')
    expect(r.status).toBe(200)
    expect(r.json.token).toBeTruthy()
  })

  it('regressão: PIN informado ao CRIAR funcionário pela tela vale no login (v0.0.423)', async () => {
    const id = await criarPelaTela('PIN Tela Criar', '5678')
    expect((await login(id, '5678')).status).toBe(200)
  })

  it('editar SEM PIN mantém o PIN atual; trocar o PIN invalida o antigo', async () => {
    const id = await criarPelaTela('PIN Tela Manter', '1111')
    const semPin = await api(`/api/collections/funcionarios/records/${id}`, {
      metodo: 'PATCH',
      headers: { Authorization: tokenAdmin },
      corpo: corpoTela('PIN Tela Manter', { cargo: 'Costureira' }),
    })
    expect(semPin.status).toBe(200)
    expect((await login(id, '1111')).status).toBe(200)

    expect((await definirPin(id, '2222')).status).toBe(200)
    expect((await login(id, '1111')).status).toBe(401)
    expect((await login(id, '2222')).status).toBe(200)
  })

  it('trocar o PIN libera o colaborador bloqueado por 5 erros', async () => {
    const id = await criarPelaTela('PIN Tela Desbloquear', '3333')
    for (let i = 0; i < 5; i++) expect((await login(id, '0000')).status).toBe(401)
    expect((await login(id, '3333')).status).toBe(423)
    expect((await definirPin(id, '4444')).status).toBe(200)
    expect((await login(id, '4444')).status).toBe(200)
  })

  it('segurança: rota do PIN recusa visitante, papel financeiro e PIN fora do formato', async () => {
    const id = await criarPelaTela('PIN Tela Seguranca', '6666')
    expect((await definirPin(id, '9999', '')).status).toBe(403)
    const tokenComum = await criarAuthUser('financeiro-pin@teste.invalid', 'senha-falsa-fin-789', 'financeiro')
    expect((await definirPin(id, '9999', tokenComum)).status).toBe(403)
    for (const invalido of ['123', '123456789', 'abcd', '12 34', '']) {
      const r = await definirPin(id, invalido)
      expect(r.status).toBe(400)
    }
    expect((await definirPin('inexistente12345', '1234')).status).toBe(404)
    // Nada disso trocou o PIN.
    expect((await login(id, '6666')).status).toBe(200)
  })

  it('segurança: superusuário também pode definir o PIN pela rota', async () => {
    const id = await criarPelaTela('PIN Tela Super')
    expect((await definirPin(id, '7777', servidor.superToken)).status).toBe(200)
    expect((await login(id, '7777')).status).toBe(200)
  })
})
