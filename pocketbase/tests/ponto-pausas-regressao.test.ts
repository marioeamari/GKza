// Regressão: campos JSON lidos nos hooks com record.get() voltam como uma
// lista de BYTES (ex.: [91,123,...]) no JSVM do PocketBase, não como os dados.
// O padrão JSON.parse(JSON.stringify(record.get('pausas'))) transformava as
// pausas em números: pausar/retomar gravava dados corrompidos e a consulta do
// dia devolvia lixo. Correção: ler com record.getString(campo) + JSON.parse.
//
// Também cobre: tela de ponto devolve as pausas como objetos { inicio, fim }.

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { subirServidorTeste, type ServidorTeste } from './setup'

let servidor: ServidorTeste
let chaveEstacao = ''
let tokenPonto = ''
const PIN = '4321'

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

function cabecalhos(): Record<string, string> {
  return { 'X-Estacao-Chave': chaveEstacao, 'X-Ponto-Token': tokenPonto }
}

beforeAll(async () => {
  servidor = await subirServidorTeste()

  const email = 'admin-pausas@teste.invalid'
  const senha = 'senha-falsa-admin-pausas-123'
  const usuario = await api('/api/collections/users/records', {
    metodo: 'POST',
    headers: { Authorization: servidor.superToken },
    corpo: { email, password: senha, passwordConfirm: senha, role: 'admin' },
  })
  expect(usuario.status).toBe(200)
  const login = await api('/api/collections/users/auth-with-password', {
    metodo: 'POST',
    corpo: { identity: email, password: senha },
  })
  expect(login.status).toBe(200)
  const tokenAdmin = login.json.token as string

  const estacao = await api('/api/collections/funcionarios_estacoes/records', {
    metodo: 'POST',
    headers: { Authorization: servidor.superToken },
    corpo: { nome: 'Estação pausas', ativa: false },
  })
  expect(estacao.status).toBe(200)

  const autorizar = await api('/backend/v1/ponto/aparelho-autorizar', {
    metodo: 'POST',
    headers: { Authorization: tokenAdmin },
    corpo: { estacao_id: estacao.json.id, descricao: 'aparelho pausas' },
  })
  expect(autorizar.status).toBe(200)
  chaveEstacao = autorizar.json.chave as string

  const funcionario = await api('/api/collections/funcionarios/records', {
    metodo: 'POST',
    headers: { Authorization: servidor.superToken },
    corpo: { nome: 'Colaborador Pausas', valor_hora: 10, ciclo_pagamento: 'mensal', ativo: true, pin: PIN },
  })
  expect(funcionario.status).toBe(200)

  const entrar = await api('/backend/v1/ponto/login', {
    metodo: 'POST',
    headers: { 'X-Estacao-Chave': chaveEstacao },
    corpo: { funcionario_id: funcionario.json.id, pin: PIN },
  })
  expect(entrar.status).toBe(200)
  tokenPonto = entrar.json.token as string
  expect(tokenPonto).toBeTruthy()
}, 120000)

afterAll(() => {
  servidor?.parar()
})

describe('ponto — estações sem token legado', () => {
  it('regressão: duas estações novas sem token podem ser criadas (índice único parcial, migração 0159)', async () => {
    // Antes da 0159, idx_fest_token era UNIQUE na coluna inteira: a segunda
    // estação sem token colidia com a primeira (dois vazios) e falhava.
    for (const nome of ['Estação extra A', 'Estação extra B']) {
      const r = await api('/api/collections/funcionarios_estacoes/records', {
        metodo: 'POST',
        headers: { Authorization: servidor.superToken },
        corpo: { nome, ativa: false },
      })
      expect(r.status).toBe(200)
    }
  })
})

describe('ponto — pausas gravadas como objetos (leitura de campo JSON nos hooks)', () => {
  it('regressão: pausar e retomar duas vezes mantém pausas como { inicio, fim } (v0.0.386)', async () => {
    const entrada = await api('/backend/v1/ponto/ponto/entrada', { metodo: 'POST', headers: cabecalhos(), corpo: {} })
    expect(entrada.status).toBe(200)

    for (let i = 0; i < 2; i++) {
      const pausa = await api('/backend/v1/ponto/ponto/pausa', { metodo: 'POST', headers: cabecalhos(), corpo: {} })
      expect(pausa.status).toBe(200)
      // Com a leitura em bytes, a 2ª pausa era aceita mesmo com outra em
      // andamento ou gravava números no meio da lista.
      const dupla = await api('/backend/v1/ponto/ponto/pausa', { metodo: 'POST', headers: cabecalhos(), corpo: {} })
      expect(dupla.status).toBe(409)
      const retomar = await api('/backend/v1/ponto/ponto/retomar', { metodo: 'POST', headers: cabecalhos(), corpo: {} })
      expect(retomar.status).toBe(200)
    }

    const dia = await api('/backend/v1/ponto/pontos-dia', { metodo: 'POST', headers: cabecalhos(), corpo: {} })
    expect(dia.status).toBe(200)
    const registros = (dia.json.pontos || dia.json.registros || dia.json.items || []) as any[]
    expect(registros.length).toBeGreaterThan(0)
    const pausas = registros[registros.length - 1].pausas as any[]
    expect(Array.isArray(pausas)).toBe(true)
    expect(pausas).toHaveLength(2)
    for (const p of pausas) {
      expect(typeof p).toBe('object')
      expect(p.inicio).toBeTruthy()
      expect(p.fim).toBeTruthy()
    }
  })
})

describe('ponto — checklists devolvem itens como objetos (leitura de campo JSON nos hooks)', () => {
  it('regressão: itens do checklist chegam à tela como objetos, não como bytes (v0.0.386)', async () => {
    const funcao = await api('/api/collections/funcionarios_funcoes/records', {
      metodo: 'POST',
      headers: { Authorization: servidor.superToken },
      corpo: { nome: 'Função checklist teste' },
    })
    expect(funcao.status).toBe(200)

    const pinChecklist = '5678'
    const colaborador = await api('/api/collections/funcionarios/records', {
      metodo: 'POST',
      headers: { Authorization: servidor.superToken },
      corpo: {
        nome: 'Colaborador Checklist',
        valor_hora: 10,
        ciclo_pagamento: 'mensal',
        ativo: true,
        pin: pinChecklist,
        funcoes: [funcao.json.id],
      },
    })
    expect(colaborador.status).toBe(200)

    const checklist = await api('/api/collections/funcionarios_checklists/records', {
      metodo: 'POST',
      headers: { Authorization: servidor.superToken },
      corpo: {
        nome: 'Abertura teste',
        periodo: 'diario',
        funcoes: [funcao.json.id],
        itens: [{ texto: 'Ligar a prensa' }, { texto: 'Conferir tinta' }],
      },
    })
    expect(checklist.status).toBe(200)

    const entrar = await api('/backend/v1/ponto/login', {
      metodo: 'POST',
      headers: { 'X-Estacao-Chave': chaveEstacao },
      corpo: { funcionario_id: colaborador.json.id, pin: pinChecklist },
    })
    expect(entrar.status).toBe(200)

    const lista = await api('/backend/v1/ponto/checklists', {
      metodo: 'POST',
      headers: { 'X-Estacao-Chave': chaveEstacao, 'X-Ponto-Token': entrar.json.token },
      corpo: {},
    })
    expect(lista.status).toBe(200)
    const doTeste = (lista.json.items as any[]).find((c) => c.nome === 'Abertura teste')
    expect(doTeste).toBeTruthy()
    expect(doTeste.itens).toHaveLength(2)
    expect(doTeste.itens[0]).toEqual({ texto: 'Ligar a prensa' })
  })
})
