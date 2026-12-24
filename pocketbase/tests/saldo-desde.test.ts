// Migration 0162 num PocketBase de verdade: acrescenta o campo e preserva as contas
// existentes; depois, a tela grava e limpa a data. Só dados inventados.
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, it } from 'vitest'
import pb from '@/lib/pocketbase/client'
import { saldoDaConta } from '@/lib/faturas'
import { financeService } from '@/services/finance'
import { receitasService } from '@/services/receitas'
import { receitaVazia } from '@/lib/receitas'
import type { Conta, Lancamento } from '@/types/domain'
import { PB_VERSION } from './setup'

const dir = mkdtempSync(join(tmpdir(), 'gkza-0162-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

it('migration 0162 preserva as contas que já existem', () => {
  const migs = join(dir, 'migs')
  mkdirSync(migs)
  writeFileSync(
    join(migs, '0001_base.js'),
    `migrate((app) => {
      const c = new Collection({ type: 'base', name: 'contas', fields: [
        { name: 'nome', type: 'text' }, { name: 'saldo_inicial', type: 'number' } ] })
      app.save(c)
      const r = new Record(c)
      r.set('nome', 'Antiga'); r.set('saldo_inicial', 123.45)
      app.save(r)
    })`,
  )
  const nome = '0162_contas_saldo_desde.js'
  cpSync(join(process.cwd(), 'pocketbase/migrations', nome), join(migs, nome))
  const bin = join(tmpdir(), 'gkza-pocketbase-teste', PB_VERSION, 'pocketbase')
  const dados = join(dir, 'dados')
  execFileSync(bin, ['migrate', 'up', '--dir', dados, '--migrationsDir', migs, '--automigrate=false'])
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
  const db = new DatabaseSync(join(dados, 'data.db'))
  const linhas = db.prepare('SELECT nome, saldo_inicial, saldo_desde FROM contas').all()
  db.close()
  expect(linhas.map((x) => ({ ...x }))).toEqual([
    { nome: 'Antiga', saldo_inicial: 123.45, saldo_desde: '' },
  ])
})

it('a data grava, corta o que é anterior e pode ser retirada', async () => {
  pb.baseURL = process.env.PB_TEST_BASE_URL!
  pb.authStore.save(process.env.PB_TEST_SUPER_TOKEN!)
  const cat = await pb.collection('categorias').create({ nome: 'Entrada 0162', tipo: 'receita' })
  let conta = await financeService.saveConta({
    nome: 'Conta 0162',
    tipo: 'bancaria',
    ativa: true,
    saldo_inicial: 1000,
    saldo_desde: '2027-01-01 12:00:00.000Z',
  } as Partial<Conta>)
  const base = { ...receitaVazia('2026-12-31', conta.id), origem: 'Shopee', categoria: cat.id }
  await receitasService.salvar({ ...base, valor: 400 })
  await receitasService.salvar({ ...base, valor: 70, data: '2027-01-01' })
  const ls = await pb
    .collection<Lancamento>('lancamentos')
    .getFullList({ filter: `conta = '${conta.id}'` })
  expect(saldoDaConta(conta, ls)).toBe(1070)
  conta = await financeService.saveConta({ saldo_desde: '' }, conta.id)
  expect(saldoDaConta(conta, ls)).toBe(1470)
  for (const l of ls) await pb.collection('lancamentos').delete(l.id)
  await pb.collection('contas').delete(conta.id)
  await pb.collection('categorias').delete(cat.id)
  pb.authStore.clear()
})
