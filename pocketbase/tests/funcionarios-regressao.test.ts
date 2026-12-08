import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { subirServidorTeste, type ServidorTeste } from './setup'

let servidor: ServidorTeste

beforeAll(async () => {
  servidor = await subirServidorTeste()
}, 120000)

afterAll(() => {
  servidor?.parar()
})

describe('funcionarios — acesso e campos ocultos', () => {
  it('regressão: visitante sem login é recusado no list de funcionarios (v0.0.354)', async () => {
    const r = await fetch(`${servidor.baseUrl}/api/collections/funcionarios/records`)
    // A migração 0154 fechou as regras públicas: sem login o list tem que ser
    // recusado (401/403) — nunca 200 com registros.
    expect([401, 403]).toContain(r.status)
    // Mesmo recusada, a resposta não pode conter dados sensíveis.
    const texto = await r.text()
    expect(texto).not.toContain('"pin"')
    expect(texto).not.toContain('"token_sessao"')
  })

  it('regressão: visitante sem login é recusado no list de telegram_sessions (v0.0.354)', async () => {
    const r = await fetch(`${servidor.baseUrl}/api/collections/telegram_sessions/records`)
    // Migração 0154: telegram_sessions ficou com TODAS as regras null (só
    // superusuário) — sem login o list é recusado com 401/403.
    expect([401, 403]).toContain(r.status)
    const texto = await r.text()
    expect(texto).not.toContain('"token"')
    expect(texto).not.toContain('"chat_id"')
  })

  it('regressão: visitante sem login é recusado no view de funcionarios (v0.0.354)', async () => {
    // Cria um registro como superusuário e tenta lê-lo como visitante.
    const criar = await fetch(`${servidor.baseUrl}/api/collections/funcionarios/records`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: servidor.superToken,
      },
      body: JSON.stringify({
        nome: 'Funcionário de teste',
        valor_hora: 10,
        ciclo_pagamento: 'mensal',
      }),
    })
    expect(criar.ok).toBe(true)
    const id = ((await criar.json()) as { id: string }).id

    const view = await fetch(`${servidor.baseUrl}/api/collections/funcionarios/records/${id}`)
    expect([401, 403, 404]).toContain(view.status)
    const texto = await view.text()
    expect(texto).not.toContain('"pin"')
    expect(texto).not.toContain('"token_sessao"')
  })

  it('regressão: campos ocultos pin e token_sessao nunca aparecem na resposta (v0.0.358)', async () => {
    // O funcionário de teste já existe (criado no teste anterior, mesma suíte).
    const lista = await fetch(`${servidor.baseUrl}/api/collections/funcionarios/records`, {
      headers: { Authorization: servidor.superToken },
    })
    expect(lista.ok).toBe(true)
    const corpo = (await lista.json()) as { items: Record<string, unknown>[] }
    expect(corpo.items.length).toBeGreaterThan(0)
    for (const item of corpo.items) {
      expect(item).not.toHaveProperty('pin')
      expect(item).not.toHaveProperty('token_sessao')
      expect(item).not.toHaveProperty('pin_tentativas')
      expect(item).not.toHaveProperty('pin_bloqueio_ate')
    }
  })

  it('regressão: campos ocultos não vazam mesmo com auth de usuário comum (v0.0.358)', async () => {
    // Um usuário autenticado (não superusuário) também não pode ver os campos.
    const login = await fetch(`${servidor.baseUrl}/api/collections/users/auth-with-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identity: 'visitante@teste.invalid',
        password: 'senha-falsa-visitante-123',
      }),
    })
    // O usuário de teste pode não existir (criado aqui via superusuário).
    let token: string | undefined
    if (login.ok) {
      token = ((await login.json()) as { token: string }).token
    } else {
      const criar = await fetch(`${servidor.baseUrl}/api/collections/users/records`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: servidor.superToken,
        },
        body: JSON.stringify({
          email: 'visitante@teste.invalid',
          password: 'senha-falsa-visitante-123',
          passwordConfirm: 'senha-falsa-visitante-123',
          role: 'visualizador',
        }),
      })
      expect(criar.ok).toBe(true)
      const login2 = await fetch(`${servidor.baseUrl}/api/collections/users/auth-with-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identity: 'visitante@teste.invalid',
          password: 'senha-falsa-visitante-123',
        }),
      })
      expect(login2.ok).toBe(true)
      token = ((await login2.json()) as { token: string }).token
    }
    expect(token).toBeTruthy()

    const lista = await fetch(`${servidor.baseUrl}/api/collections/funcionarios/records`, {
      headers: { Authorization: token as string },
    })
    expect(lista.ok).toBe(true)
    const corpo = (await lista.json()) as { items: Record<string, unknown>[] }
    for (const item of corpo.items) {
      expect(item).not.toHaveProperty('pin')
      expect(item).not.toHaveProperty('token_sessao')
    }
  })
})
