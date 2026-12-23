// Acesso temporário de superusuário (hook acesso_superusuario.js).
// Sobe servidores próprios, em outra porta, porque os segredos são lidos do
// ambiente em que o PocketBase foi iniciado. Credenciais FALSAS.
import { afterEach, describe, expect, it } from 'vitest'
import { iniciarServidor, type ServidorTeste } from './setup'

const EMAIL = 'dono@example.invalid'
const SENHA = 'senha-falsa-do-dono-123'
const portaOriginal = process.env.PB_TEST_PORT
let servidor: ServidorTeste | undefined

async function subir(porta: number, email?: string, senha?: string): Promise<ServidorTeste> {
  process.env.PB_TEST_PORT = String(porta)
  if (email) process.env.GKZA_ADMIN_EMAIL = email
  if (senha) process.env.GKZA_ADMIN_SENHA = senha
  servidor = await iniciarServidor()
  return servidor
}

async function rodarCron(s: ServidorTeste): Promise<void> {
  const r = await fetch(`${s.baseUrl}/api/crons/acesso_superusuario`, {
    method: 'POST',
    headers: { Authorization: s.superToken },
  })
  expect(r.status).toBe(204)
  await new Promise((ok) => setTimeout(ok, 1000))
}

function entrar(s: ServidorTeste, senha: string): Promise<Response> {
  return fetch(`${s.baseUrl}/api/collections/_superusers/auth-with-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identity: EMAIL, password: senha }),
  })
}

async function total(s: ServidorTeste): Promise<number> {
  const r = await fetch(`${s.baseUrl}/api/collections/_superusers/records`, {
    headers: { Authorization: s.superToken },
  })
  return ((await r.json()) as { totalItems: number }).totalItems
}

afterEach(() => {
  servidor?.parar()
  servidor = undefined
  delete process.env.GKZA_ADMIN_EMAIL
  delete process.env.GKZA_ADMIN_SENHA
  if (portaOriginal === undefined) delete process.env.PB_TEST_PORT
  else process.env.PB_TEST_PORT = portaOriginal
})

describe('acesso temporário de superusuário', () => {
  it('cria o acesso uma única vez, sem derrubar a sessão, e ele baixa o backup', async () => {
    const s = await subir(8097, EMAIL, SENHA)
    await rodarCron(s)
    const login = await entrar(s, SENHA)
    expect(login.status).toBe(200)
    const { token } = (await login.json()) as { token: string }

    await rodarCron(s)
    expect(await total(s)).toBe(2) // o superusuário de teste + o dono

    // O token de antes da segunda rodada continua valendo.
    const criar = await fetch(`${s.baseUrl}/api/backups`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: token },
      body: JSON.stringify({ name: 'copia.zip' }),
    })
    expect(criar.status).toBe(204)
    const chave = await fetch(`${s.baseUrl}/api/files/token`, {
      method: 'POST',
      headers: { Authorization: token },
    })
    const arquivo = (await chave.json()) as { token: string }
    const zip = await fetch(`${s.baseUrl}/api/backups/copia.zip?token=${arquivo.token}`)
    expect(zip.status).toBe(200)
    expect((await zip.arrayBuffer()).byteLength).toBeGreaterThan(1000)
  })

  it('sem os segredos não cria ninguém', async () => {
    const s = await subir(8098)
    await rodarCron(s)
    expect(await total(s)).toBe(1)
  })

  it('recusa senha curta', async () => {
    const s = await subir(8099, EMAIL, 'curta-1234')
    await rodarCron(s)
    expect(await total(s)).toBe(1)
    expect((await entrar(s, 'curta-1234')).status).toBe(400)
  })
})
