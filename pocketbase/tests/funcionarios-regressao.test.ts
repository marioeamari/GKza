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
  it('regressão: visitante sem login não lista funcionários', async () => {
    const r = await fetch(`${servidor.baseUrl}/api/collections/funcionarios/records`)
    expect([200, 401, 403]).toContain(r.status)
    if (r.status === 200) {
      const corpo = (await r.json()) as { items: unknown[] }
      expect(corpo.items.length).toBe(0)
    }
  })

  it('regressão: campos ocultos pin e token_sessao nunca aparecem na resposta', async () => {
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

    const lista = await fetch(`${servidor.baseUrl}/api/collections/funcionarios/records`, {
      headers: { Authorization: servidor.superToken },
    })
    expect(lista.ok).toBe(true)
    const corpo = (await lista.json()) as { items: Record<string, unknown>[] }
    expect(corpo.items.length).toBeGreaterThan(0)
    for (const item of corpo.items) {
      expect(item).not.toHaveProperty('pin')
      expect(item).not.toHaveProperty('token_sessao')
    }
  })
})
