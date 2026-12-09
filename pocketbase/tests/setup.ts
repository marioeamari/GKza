// Helper dos testes de servidor (hooks PocketBase).
// Baixa o binário do PocketBase na versão fixada (v0.36.0 — mesma linha da
// versão real do Skip Cloud, ver AGENTS.md), sobe um servidor real com os
// hooks do repositório e um diretório de migrations VAZIO (migrations do
// projeto usam $ai, exclusivo do Skip Cloud, e não rodam em PocketBase puro),
// importa o retrato do esquema (pocketbase/tests/pb_schema.json) via
// PUT /api/collections/import e cria um superusuário de teste com credenciais
// FALSAS vindas de variáveis de ambiente.
//
// O servidor é subido UMA vez pelo globalSetup (pocketbase/tests/globalSetup.ts),
// que publica PB_TEST_BASE_URL e PB_TEST_SUPER_TOKEN para os arquivos de teste.

import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const PB_VERSION = '0.36.0'

const RAIZ = fileURLToPath(new URL('../../', import.meta.url))
const HOOKS_DIR = join(RAIZ, 'pocketbase', 'hooks')
const PB_SCHEMA = join(RAIZ, 'pocketbase', 'tests', 'pb_schema.json')

export interface ServidorTeste {
  baseUrl: string
  superToken: string
  parar: () => void
}

function plataforma(): { so: string; arq: string } {
  const so = process.platform === 'darwin' ? 'darwin' : process.platform === 'win32' ? 'windows' : 'linux'
  const arq = process.arch === 'arm64' ? 'arm64' : 'amd64'
  return { so, arq }
}

async function garantirBinario(): Promise<string> {
  const { so, arq } = plataforma()
  const dir = join(tmpdir(), 'gkza-pocketbase-teste', PB_VERSION)
  const bin = join(dir, so === 'windows' ? 'pocketbase.exe' : 'pocketbase')
  if (existsSync(bin)) return bin
  mkdirSync(dir, { recursive: true })
  const url = `https://github.com/pocketbase/pocketbase/releases/download/v${PB_VERSION}/pocketbase_${PB_VERSION}_${so}_${arq}.zip`
  const resp = await fetch(url)
  if (!resp.ok) throw new Error(`Falha ao baixar o PocketBase ${PB_VERSION}: HTTP ${resp.status}`)
  const zip = join(dir, 'pocketbase.zip')
  writeFileSync(zip, Buffer.from(await resp.arrayBuffer()))
  execFileSync('unzip', ['-o', zip, '-d', dir])
  rmSync(zip, { force: true })
  chmodSync(bin, 0o755)
  return bin
}

async function esperarSaude(baseUrl: string, limiteMs = 30000): Promise<void> {
  const fim = Date.now() + limiteMs
  while (Date.now() < fim) {
    try {
      const r = await fetch(`${baseUrl}/api/health`)
      if (r.ok) return
    } catch {
      // servidor ainda subindo
    }
    await new Promise((r) => setTimeout(r, 300))
  }
  throw new Error('PocketBase de teste não respondeu a tempo.')
}

async function importarRetrato(baseUrl: string, token: string): Promise<void> {
  const { collections } = JSON.parse(readFileSync(PB_SCHEMA, 'utf8')) as { collections: unknown[] }
  const r = await fetch(`${baseUrl}/api/collections/import`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: token },
    body: JSON.stringify({ collections, deleteMissing: false }),
  })
  if (!r.ok) throw new Error(`Importação do retrato do esquema falhou: HTTP ${r.status}`)
}

// Sobe um servidor próprio (usado pelo globalSetup). Qualquer falha é erro:
// nunca há skip silencioso.
export async function iniciarServidor(): Promise<ServidorTeste> {
  const porta = Number(process.env.PB_TEST_PORT || 8090)
  const email = process.env.PB_TEST_ADMIN_EMAIL || 'teste@example.invalid'
  const senha = process.env.PB_TEST_ADMIN_SENHA || 'senha-falsa-de-teste-123'
  const bin = await garantirBinario()
  const dados = mkdtempSync(join(tmpdir(), 'gkza-pb-dados-'))
  // Diretório de migrations vazio: o esquema vem só do retrato.
  const migracoesVazias = mkdtempSync(join(tmpdir(), 'gkza-pb-migracoes-vazias-'))
  const flags = ['--dir', dados, '--migrationsDir', migracoesVazias, '--hooksDir', HOOKS_DIR]

  execFileSync(bin, ['superuser', 'upsert', email, senha, ...flags], { stdio: 'ignore' })
  const proc: ChildProcess = spawn(bin, ['serve', `--http=127.0.0.1:${porta}`, ...flags], {
    stdio: 'ignore',
  })

  const baseUrl = `http://127.0.0.1:${porta}`
  const parar = () => {
    proc.kill()
    rmSync(dados, { recursive: true, force: true })
    rmSync(migracoesVazias, { recursive: true, force: true })
  }

  try {
    await esperarSaude(baseUrl)
    const auth = await fetch(`${baseUrl}/api/collections/_superusers/auth-with-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identity: email, password: senha }),
    })
    if (!auth.ok) throw new Error(`Login do superusuário de teste falhou: HTTP ${auth.status}`)
    const { token } = (await auth.json()) as { token: string }
    await importarRetrato(baseUrl, token)
    return { baseUrl, superToken: token, parar }
  } catch (err) {
    parar()
    throw err
  }
}

// Usado pelos arquivos de teste. Com o servidor compartilhado (globalSetup),
// apenas devolve os dados dele; sem ele, sobe um servidor próprio.
export async function subirServidorTeste(): Promise<ServidorTeste> {
  const baseUrl = process.env.PB_TEST_BASE_URL
  const superToken = process.env.PB_TEST_SUPER_TOKEN
  if (baseUrl && superToken) return { baseUrl, superToken, parar: () => {} }
  return iniciarServidor()
}
