// Perfil "Orçamentos" (migration 0164) num PocketBase de verdade: o admin cria o acesso, a
// pessoa faz orçamento de laser e não alcança mais nada. Só dados inventados.
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import pb from '@/lib/pocketbase/client'
import { aplicarLaserNoItem, configLaserInicial, novosDadosLaser } from '@/lib/laser/calculoLaser'
import { laserService } from '@/services/laser'
import { orcamentosService } from '@/services/orcamentos'
import { usersService } from '@/services/users'
import type { Role } from '@/types/domain'
import { PB_VERSION } from './setup'

const SENHA = 'senha-falsa-0164'
const dir = mkdtempSync(join(tmpdir(), 'gkza-0164-'))
const schema = (() => {
  const d = JSON.parse(readFileSync('pocketbase/tests/pb_schema.json', 'utf8'))
  return (Array.isArray(d) ? d : Object.values(d).find(Array.isArray)) as any[]
})()
const REGRAS = ['listRule', 'viewRule', 'createRule', 'updateRule', 'deleteRule']
const LIBERADAS = ['orcamentos', 'orcamento_itens', 'orcamento_itens_laser', 'prec_canais', 'laser_config', 'users']

const mestre = () => pb.authStore.save(process.env.PB_TEST_SUPER_TOKEN!)
const entrar = async (quem: string) => {
  pb.authStore.clear()
  await pb.collection('users').authWithPassword(`${quem}0164@example.invalid`, SENHA)
}
let canal: any
const doMario: Record<string, string> = {}

const itemLaser = async (nome: string) =>
  aplicarLaserNoItem(
    {
      tipo_item: 'personalizado' as const,
      modelo_nome: nome,
      quantidade: 1,
      precos_canais: {},
      fretes_canais: {},
      laser: {
        ...novosDadosLaser('corte', configLaserInicial()),
        precos_manuais: { [canal.id]: 100 },
      },
    },
    [canal],
  )
const orcamento = async (nome: string) => ({
  cliente_nome: nome,
  data_orcamento: '2026-12-30',
  canais_comparados: [canal.id],
  itens: [await itemLaser(nome)],
})

beforeAll(async () => {
  pb.baseURL = process.env.PB_TEST_BASE_URL!
  mestre()
  canal = await pb.collection('prec_canais').create({ nome: 'Canal 0164', tipo: 'site_proprio' })
  await pb.collection('users').create({
    name: 'Admin 0164', email: 'admin0164@example.invalid', role: 'admin', active: true,
    verified: true, password: SENHA, passwordConfirm: SENHA,
  })
  const conta = await pb.collection('contas').create({ nome: 'Conta 0164', tipo: 'bancaria', ativa: true })
  doMario.contas = conta.id
})
afterAll(async () => {
  mestre()
  for (const c of ['orcamento_itens_laser', 'orcamento_itens', 'orcamentos'])
    for (const r of await pb.collection(c).getFullList()) await pb.collection(c).delete(r.id)
  await pb.collection('contas').delete(doMario.contas)
  await pb.collection('prec_canais').delete(canal.id)
  for (const u of await pb.collection('users').getFullList({ filter: "email ~ '0164@'" }))
    await pb.collection('users').delete(u.id)
  pb.authStore.clear()
  rmSync(dir, { recursive: true, force: true })
})

it('regressão: o admin consegue criar usuário; os outros e quem não entrou, não', async () => {
  await entrar('admin')
  const novo = (quem: string, role: Role) =>
    usersService.create({ name: quem, email: `${quem}0164@example.invalid`, password: SENHA, role })
  await novo('orca', 'orcamentos')
  await novo('gestor', 'gestor')
  await entrar('gestor')
  await expect(novo('x', 'visualizador')).rejects.toMatchObject({ status: 400 })
  await entrar('orca')
  await expect(novo('y', 'admin')).rejects.toMatchObject({ status: 400 })
  pb.authStore.clear()
  await expect(novo('z', 'admin')).rejects.toMatchObject({ status: 400 })
})

it('faz, edita e apaga o próprio orçamento, e não vê o dos outros', async () => {
  await entrar('admin')
  const alheio = await orcamentosService.createOrcamento(await orcamento('Do Mario'))
  const itemAlheio = alheio.expand!.itens![0].id
  await entrar('orca')
  const meu = await orcamentosService.createOrcamento(await orcamento('Dela'))
  expect((await orcamentosService.listOrcamentos()).map((o) => o.cliente_nome)).toEqual(['Dela'])
  const lido = await orcamentosService.getOrcamento(meu.id)
  expect(lido.expand!.itens![0].laser?.precos_manuais[canal.id]).toBe(100)
  const editado = await orcamentosService.updateOrcamento(meu.id, {
    ...(await orcamento('Dela 2')),
    itens: [lido.expand!.itens![0] as any],
  })
  expect(editado.cliente_nome).toBe('Dela 2')

  await expect(orcamentosService.getOrcamento(alheio.id)).rejects.toMatchObject({ status: 404 })
  const col = (n: string) => pb.collection(n)
  await expect(col('orcamentos').update(alheio.id, { titulo: 'x' })).rejects.toMatchObject({ status: 404 })
  await expect(col('orcamentos').delete(alheio.id)).rejects.toMatchObject({ status: 404 })
  await expect(col('orcamento_itens').update(itemAlheio, { modelo_nome: 'x' })).rejects.toMatchObject({ status: 404 })
  expect(await col('orcamento_itens_laser').getFullList({ filter: `item = '${itemAlheio}'` })).toEqual([])
  // nem enfiar item no orçamento alheio, criando ou movendo
  await expect(
    col('orcamento_itens').create({ orcamento: alheio.id, modelo_nome: 'x', quantidade: 1 }),
  ).rejects.toMatchObject({ status: 400 })
  const meuItem = lido.expand!.itens![0].id
  await expect(col('orcamento_itens').update(meuItem, { orcamento: alheio.id })).rejects.toBeTruthy()

  // o dono não vem do pedido
  mestre()
  const admin = await col('users').getFirstListItem("email = 'admin0164@example.invalid'")
  const orca = await col('users').getFirstListItem("email = 'orca0164@example.invalid'")
  await entrar('orca')
  const f = await col('orcamentos').create({
    codigo: 'F0164', cliente_nome: 'F', data_orcamento: '2026-12-30', status: 'rascunho', criado_por: admin.id,
  })
  expect(f.criado_por).toBe(orca.id)
  expect((await col('orcamentos').update(f.id, { criado_por: admin.id })).criado_por).toBe(orca.id)

  await entrar('admin')
  expect((await orcamentosService.listOrcamentos()).length).toBe(3)
})

it('não lê nem grava nenhuma outra coleção', async () => {
  await entrar('orca')
  const passou: string[] = []
  for (const c of schema) {
    if (LIBERADAS.includes(c.name)) continue
    const lista = await pb.collection(c.name).getList(1, 1).catch(() => null)
    if (lista && lista.items.length) passou.push(`${c.name}: leu`)
    const criou = await pb.collection(c.name).create({ nome: 'x' }).then(() => true, (e) => !/^(400|403|404)$/.test(String(e.status)))
    if (criou) passou.push(`${c.name}: criou`)
  }
  expect(passou).toEqual([])
  await expect(pb.collection('contas').getOne(doMario.contas)).rejects.toMatchObject({ status: 404 })
  expect((await pb.collection('users').getFullList()).length).toBe(1)
  await expect(laserService.salvarConfig(configLaserInicial())).rejects.toBeTruthy()
  await expect(pb.collection('prec_canais').update(canal.id, { nome: 'x' })).rejects.toMatchObject({ status: 404 })
  // não troca o próprio papel
  await expect(
    pb.collection('users').update(pb.authStore.record!.id, { role: 'admin' }),
  ).rejects.toMatchObject({ status: 404 })
  // rotas do sistema
  for (const [m, u] of [['POST', '/backend/v1/lucro/recalcular'], ['GET', '/backend/v1/google/status'], ['POST', '/backend/v1/ponto/estacao']]) {
    await expect(pb.send(u, { method: m })).rejects.toMatchObject({ status: 403 })
  }
})

it('toda regra do sistema conhece o perfil: coleção nova não nasce aberta', () => {
  const abertas = schema.flatMap((c) =>
    LIBERADAS.includes(c.name)
      ? []
      : REGRAS.filter((r) => c[r] !== null && c[r] !== undefined && !String(c[r]).includes("!= 'orcamentos'")).map((r) => `${c.name}.${r}`),
  )
  expect(abertas).toEqual([])
})

it('a migration fecha as coleções existentes, preserva dados e a regra dos outros perfis', () => {
  const migs = join(dir, 'migs')
  mkdirSync(migs)
  writeFileSync(
    join(migs, '0001_base.js'),
    `migrate((app) => {
      const L = "@request.auth.id != ''"
      const u = app.findCollectionByNameOrId('users')
      u.fields.add(new SelectField({ name: 'role', maxSelect: 1, values: ['admin','gestor','financeiro','visualizador'] }))
      u.fields.add(new BoolField({ name: 'active' }))
      u.createRule = null
      app.save(u)
      const c = (name, fields, extra) => { const x = new Collection(Object.assign({ type: 'base', name, fields,
        listRule: L, viewRule: L, createRule: L, updateRule: L, deleteRule: null }, extra)); app.save(x); return x }
      c('contas', [{ name: 'nome', type: 'text' }])
      c('prec_canais', [{ name: 'nome', type: 'text' }]); c('laser_config', [{ name: 'chave', type: 'text' }])
      const o = c('orcamentos', [{ name: 'codigo', type: 'text' }, { name: 'public_token', type: 'text' }],
        { listRule: L + " || (public_token != '' && @request.query.token = public_token)" })
      const i = c('orcamento_itens', [{ name: 'orcamento', type: 'relation', collectionId: o.id, maxSelect: 1 }])
      c('orcamento_itens_laser', [{ name: 'item', type: 'relation', collectionId: i.id, maxSelect: 1 }])
      const r = new Record(o); r.set('codigo', 'ANTIGO'); app.save(r)
    })`,
  )
  const nome = '0164_perfil_orcamentos.js'
  cpSync(join(process.cwd(), 'pocketbase/migrations', nome), join(migs, nome))
  const bin = join(tmpdir(), 'gkza-pocketbase-teste', PB_VERSION, 'pocketbase')
  const dados = join(dir, 'dados')
  execFileSync(bin, ['migrate', 'up', '--dir', dados, '--migrationsDir', migs, '--automigrate=false'])
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
  const db = new DatabaseSync(join(dados, 'data.db'))
  const regra = (n: string) => db.prepare('SELECT listRule, createRule, deleteRule FROM _collections WHERE name = ?').get(n) as any
  expect(regra('contas')).toMatchObject({
    listRule: "(@request.auth.id != '') && @request.auth.role != 'orcamentos'",
    deleteRule: null,
  })
  expect(regra('users').createRule).toBe("@request.auth.role = 'admin'")
  expect(regra('prec_canais').listRule).toBe("@request.auth.id != ''")
  expect(regra('orcamentos').listRule).toContain('@request.query.token = public_token')
  expect({ ...(db.prepare('SELECT codigo, criado_por FROM orcamentos').get() as any) }).toEqual({ codigo: 'ANTIGO', criado_por: '' })
  db.close()
})
