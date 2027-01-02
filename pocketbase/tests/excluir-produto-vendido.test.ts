// Exclusão de um produto com preço aprovado, venda registrada e kits que usam o
// mesmo item de compra (caso LIVRE-BLEVE-Q01, 02/01/2027).
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PB_VERSION, subirServidorTeste, type ServidorTeste } from './setup'

let servidor: ServidorTeste
let token = ''

async function api(caminho: string, metodo = 'GET', corpo?: unknown, auth = servidor.superToken) {
  const r = await fetch(servidor.baseUrl + caminho, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', Authorization: auth },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  })
  return { status: r.status, json: (await r.json().catch(() => null)) as any }
}
async function criar(colecao: string, corpo: unknown) {
  const r = await api(`/api/collections/${colecao}/records`, 'POST', corpo)
  expect(r.status, JSON.stringify(r.json)).toBe(200)
  return r.json
}
const ler = (colecao: string, id: string) => api(`/api/collections/${colecao}/records/${id}`)

beforeAll(async () => {
  servidor = await subirServidorTeste()
  const senha = 'senha-falsa-admin-123'
  const email = 'admin-exc-vendido@teste.invalid'
  await criar('users', {
    email,
    password: senha,
    passwordConfirm: senha,
    role: 'admin',
  })
  const login = await api('/api/collections/users/auth-with-password', 'POST', {
    identity: email,
    password: senha,
  })
  token = login.json.token
}, 120000)

afterAll(() => servidor?.parar())

describe('excluir produto vendido, com preço aprovado e kits', () => {
  it('regressão: conta de preço grande não impede a exclusão, a venda fica e o item do kit também', async () => {
    const forn = await criar('fornecedores', { nome_fantasia: 'Fornecedor Exc Vendido', razao_social: 'Fornecedor Exc Vendido' })
    const base = await criar('produtos_base', {
      nome: 'Toalha Exc Vendido',
      custo_unitario: 8,
      tipo: 'revenda',
      fornecedor: forn.id,
    })
    const origem = await criar('produtos', {
      nome: 'Toalha Exc Vendido',
      sku: 'EXC-VEND-1',
      classificacao: 'revenda',
      base_origem: base.id,
    })
    const produto = await criar('prec_produtos', {
      nome: 'Toalha Exc Vendido',
      sku: 'EXC-VEND-1',
      tipo: 'revenda',
      status: 'ativo',
      base_origem: base.id,
      origem_id: origem.id,
    })
    // Kit feito à mão: aponta o item de compra só dentro da lista.
    const pai = await criar('prec_produtos', {
      nome: 'Kit Exc Vendido',
      sku: 'EXC-VEND-5',
      tipo: 'kit',
      status: 'ativo',
    })
    const kit = await criar('prec_kits', {
      produto_pai: pai.id,
      itens: [
        {
          produto_id: base.id,
          nome: 'Toalha',
          quantidade: 5,
          custo_unitario: 8,
        },
      ],
    })
    const canal = await criar('prec_canais', {
      nome: 'Canal Exc Vendido',
      tipo: 'marketplace',
    })
    const linhas = Array.from({ length: 300 }, (_, i) => ({
      nome: `Taxa de envio faixa ${i}`,
      condicao_resumo: 'preço de 19,00 a 48,99 e peso de 0,3 a 0,5 kg',
      aplicada: false,
      motivo_nao_aplicada: 'fora da faixa de preço',
      valor_calculado: 0,
    }))
    expect(JSON.stringify(linhas).length).toBeGreaterThan(50000)
    const preco = await criar('prec_precificacoes', {
      produto: produto.id,
      canal: canal.id,
      versao: 1,
      premissas: { preco_venda: 30 },
      resultado: { lucro_liquido: 7, linhas_taxas: linhas },
      status: 'aprovada',
      preco_aprovado: 30,
    })
    const venda = await criar('lucro_vendas', {
      chave: 'exc-vendido-1',
      data_venda: '2026-12-20 12:00:00.000Z',
      canal_nome: 'Canal Exc Vendido',
      pedido: 'EXC1',
      sku_canal: 'EXC-VEND-1',
      quantidade: 2,
      situacao: 'sem_vinculo',
      origem: 'integracao',
    })
    expect(venda.situacao).toBe('ok')
    expect(venda.lucro_total).toBe(14)

    const r = await api('/backend/v1/produtos/excluir', 'POST', { ids: [produto.id] }, token)
    expect(r.json.erros).toEqual([])
    expect(r.json.excluidos).toBe(1)
    expect((await ler('prec_produtos', produto.id)).status).toBe(404)
    expect((await ler('produtos', origem.id)).status).toBe(404)

    const copia = await api(
      `/api/collections/backup_remocoes/records?filter=${encodeURIComponent(`registro_id='${preco.id}'`)}`,
    )
    expect(JSON.parse(copia.json.items[0].dados_json).id).toBe(preco.id)

    const depois = (await ler('lucro_vendas', venda.id)).json
    expect(depois.situacao).toBe('ok')
    expect(depois.lucro_total).toBe(14)

    expect((await ler('produtos_base', base.id)).status).toBe(200)
    expect((await ler('prec_kits', kit.id)).json.itens[0].produto_id).toBe(base.id)
  })
})

it('migration 0165 aumenta o limite e preserva as cópias que já existem', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gkza-0165-'))
  try {
    const migs = join(dir, 'migs')
    mkdirSync(migs)
    writeFileSync(
      join(migs, '0001_base.js'),
      `migrate((app) => {
        const c = new Collection({ type: 'base', name: 'backup_remocoes', fields: [
          { name: 'dados_json', type: 'text' } ] })
        app.save(c)
        const r = new Record(c)
        r.set('dados_json', 'antiga')
        app.save(r)
      })`,
    )
    const nome = '0165_backup_remocoes_tamanho.js'
    cpSync(join(process.cwd(), 'pocketbase/migrations', nome), join(migs, nome))
    // Depois da 0165, uma cópia grande tem de caber.
    writeFileSync(
      join(migs, '0166_prova.js'),
      `migrate((app) => {
        const r = new Record(app.findCollectionByNameOrId('backup_remocoes'))
        r.set('dados_json', 'a'.repeat(60000))
        app.save(r)
      })`,
    )
    const bin = join(tmpdir(), 'gkza-pocketbase-teste', PB_VERSION, 'pocketbase')
    const dados = join(dir, 'dados')
    execFileSync(bin, [
      'migrate',
      'up',
      '--dir',
      dados,
      '--migrationsDir',
      migs,
      '--automigrate=false',
    ])
    const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
    const db = new DatabaseSync(join(dados, 'data.db'))
    const linhas = db
      .prepare('SELECT length(dados_json) AS n FROM backup_remocoes ORDER BY n')
      .all() as Array<{ n: number }>
    db.close()
    expect(linhas.map((l) => l.n)).toEqual([6, 60000])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
