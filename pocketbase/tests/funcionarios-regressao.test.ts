// Testes de regressão da área de funcionários (regras de acesso + campos ocultos).
// Fonte da verdade: migração 0154 (regras fechadas) e migração 0157 (pin/token).
// O retrato do esquema vem de src/lib/pocketbase/schema.json via
// scripts/gerar-pb-schema.mjs — regenerado pelo setup antes de subir o servidor.

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { subirServidorTeste, type ServidorTeste } from './setup'

let servidor: ServidorTeste

beforeAll(async () => {
  servidor = await subirServidorTeste()
}, 120000)

afterAll(() => {
  servidor?.parar()
})

// Cria um usuário autenticado da coleção users (role passado por parâmetro) e
// devolve o token dele. Usuário comum (não superusuário) é o único que prova
// que campos hidden ficam fora da resposta — o superusuário sempre os vê.
async function criarAuthUser(email: string, senha: string, role: string): Promise<string> {
  const criar = await fetch(`${servidor.baseUrl}/api/collections/users/records`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: servidor.superToken,
    },
    body: JSON.stringify({ email, password: senha, passwordConfirm: senha, role }),
  })
  expect(criar.ok).toBe(true)
  const login = await fetch(`${servidor.baseUrl}/api/collections/users/auth-with-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identity: email, password: senha }),
  })
  expect(login.ok).toBe(true)
  return ((await login.json()) as { token: string }).token
}

describe('funcionarios — acesso e campos ocultos', () => {
  it('regressão: visitante sem login vê list de funcionarios vazio (v0.0.354/0.0.382)', async () => {
    // PocketBase v0.36: com regra "@request.auth.id != ''" o visitante recebe
    // 200 com items vazio (a regra filtra); 401/403 só ocorre com regra null.
    const r = await fetch(`${servidor.baseUrl}/api/collections/funcionarios/records`)
    expect(r.status).toBe(200)
    const corpo = (await r.json()) as { items: unknown[] }
    expect(corpo.items.length).toBe(0)
    // Mesmo vazia, a resposta não pode conter dados sensíveis.
    expect(JSON.stringify(corpo)).not.toContain('"pin"')
    expect(JSON.stringify(corpo)).not.toContain('"token_sessao"')
  })

  it('regressão: visitante sem login é recusado no list de telegram_sessions (v0.0.354/0.0.382)', async () => {
    // Migração 0154: telegram_sessions ficou com TODAS as regras null (só
    // superusuário) — sem login o list é recusado com 403.
    const r = await fetch(`${servidor.baseUrl}/api/collections/telegram_sessions/records`)
    expect(r.status).toBe(403)
    const texto = await r.text()
    expect(texto).not.toContain('"token"')
    expect(texto).not.toContain('"chat_id"')
  })

  it('regressão: visitante sem login é recusado no view de funcionarios (v0.0.354/0.0.382)', async () => {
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

  it('regressão: campos ocultos pin e token_sessao nunca aparecem para usuário role admin (v0.0.358/0.0.382)', async () => {
    // O superusuário SEMPRE vê campos hidden — o teste antigo com superToken
    // não provava nada. Aqui: token de usuário da coleção users com role admin.
    const token = await criarAuthUser('admin-teste@exemplo.invalid', 'senha-admin-123456', 'admin')

    const lista = await fetch(`${servidor.baseUrl}/api/collections/funcionarios/records`, {
      headers: { Authorization: token },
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
