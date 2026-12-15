// Regressão (dez/2026, v0.0.423): PIN digitado em "Editar Funcionário" nunca
// valia na estação de ponto. O campo pin é HIDDEN (mig 0158) e o PocketBase
// descarta o pin do corpo de quem não é superusuário. Correção: a tela salva o
// funcionário SEM pin e chama POST /backend/v1/ponto/funcionario-pin.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { validarPinFuncionario } from '@/lib/funcionarios'
import { definirPinFuncionario, PontoApiError } from './pontoApi'

vi.mock('@/lib/pocketbase/client', () => ({
  default: { authStore: { token: 'token-falso-admin' } },
}))

describe('validarPinFuncionario', () => {
  it('vazio = manter o PIN atual (sem erro)', () => {
    expect(validarPinFuncionario('')).toBeNull()
    expect(validarPinFuncionario('   ')).toBeNull()
    expect(validarPinFuncionario(undefined)).toBeNull()
    expect(validarPinFuncionario(null)).toBeNull()
  })

  it('aceita de 4 a 8 números', () => {
    expect(validarPinFuncionario('1234')).toBeNull()
    expect(validarPinFuncionario('12345678')).toBeNull()
  })

  it('recusa menos de 4, mais de 8 ou letras (a estação só tem teclado numérico)', () => {
    for (const pin of ['123', '123456789', 'abcd', '12a4', '12 34']) {
      expect(validarPinFuncionario(pin)).toBe('O PIN deve ter de 4 a 8 números.')
    }
  })
})

describe('definirPinFuncionario (rota funcionario-pin)', () => {
  const fetchMock = vi.fn()
  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('envia funcionario_id e pin para a rota, com o login do usuário', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ ok: true }) })
    await definirPinFuncionario('func123', '4321')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toMatch(/\/backend\/v1\/ponto\/funcionario-pin$/)
    expect(init.method).toBe('POST')
    expect(init.headers.Authorization).toBe('token-falso-admin')
    expect(JSON.parse(init.body)).toEqual({ funcionario_id: 'func123', pin: '4321' })
  })

  it('mostra a mensagem do servidor quando recusa', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 403,
      json: async () => ({ error: 'Apenas admin ou gestor pode definir o PIN.' }),
    })
    const erro = await definirPinFuncionario('func123', '4321').catch((e) => e)
    expect(erro).toBeInstanceOf(PontoApiError)
    expect(erro.message).toBe('Apenas admin ou gestor pode definir o PIN.')
    expect(erro.status).toBe(403)
  })
})

describe('FuncionariosPage — PIN não vai no corpo da coleção', () => {
  const fonte = readFileSync(resolve(__dirname, '../pages/FuncionariosPage.tsx'), 'utf8')

  it('regressão: o pin é SEMPRE retirado do corpo e gravado pela rota (v0.0.423)', () => {
    expect(fonte).toContain('delete dados.pin')
    expect(fonte).not.toContain("if (!String(dados.pin || '').trim()) delete dados.pin")
    expect(fonte).toContain('definirPinFuncionario(funcionarioId, pinNovo)')
  })
})
