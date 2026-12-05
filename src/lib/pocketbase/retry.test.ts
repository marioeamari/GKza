/**
 * Testes de regressão para o wrapper de retry das consultas de leitura ao
 * PocketBase (src/lib/pocketbase/retry.ts).
 *
 * Garante o comportamento acordado: tenta de novo em HTTP 429 ou erro de rede
 * (status indefinido) até 2 vezes, e NÃO tenta de novo em erro HTTP real
 * (4xx/5xx != 429), que é definitivo.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { withRetry } from './retry'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('withRetry', () => {
  it('não tenta de novo quando a consulta resolve de primeira', async () => {
    const consulta = vi.fn().mockResolvedValue('ok')
    await expect(withRetry(consulta, { label: 'teste' })).resolves.toBe('ok')
    expect(consulta).toHaveBeenCalledTimes(1)
  })

  it('refaz a consulta em HTTP 429 e retorna o resultado da tentativa seguinte', async () => {
    const consulta = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('rate limit'), { status: 429 }))
      .mockResolvedValueOnce('ok')
    await expect(withRetry(consulta)).resolves.toBe('ok')
    expect(consulta).toHaveBeenCalledTimes(2)
  })

  it('refaz a consulta em erro de rede (sem status) e retorna o resultado', async () => {
    const consulta = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce('ok')
    await expect(withRetry(consulta)).resolves.toBe('ok')
    expect(consulta).toHaveBeenCalledTimes(2)
  })

  it('desiste depois de 2 novas tentativas em 429 (3 tentativas no total)', async () => {
    const consulta = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error('rate limit'), { status: 429 }))
    await expect(withRetry(consulta)).rejects.toThrow('rate limit')
    expect(consulta).toHaveBeenCalledTimes(3)
  })

  it('não refaz erro HTTP real (404) — falha imediatamente em 1 tentativa', async () => {
    const consulta = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error('não achou'), { status: 404 }))
    await expect(withRetry(consulta)).rejects.toThrow('não achou')
    expect(consulta).toHaveBeenCalledTimes(1)
  })
})
