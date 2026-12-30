// Corte a laser nos orçamentos (migration 0163) num PocketBase de verdade: grava, reabre,
// edita e exclui; e confere o que o link público entrega sem login. Só dados inventados.
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import pb from '@/lib/pocketbase/client'
import {
  aplicarLaserNoItem,
  configLaserInicial,
  novosDadosLaser,
  type ConfigLaser,
} from '@/lib/laser/calculoLaser'
import { laserService } from '@/services/laser'
import { orcamentosService } from '@/services/orcamentos'
import { PB_VERSION } from './setup'

const dir = mkdtempSync(join(tmpdir(), 'gkza-0163-'))
let canal: { id: string; nome: string; tipo?: string }
let config: ConfigLaser

beforeAll(async () => {
  pb.baseURL = process.env.PB_TEST_BASE_URL!
  pb.authStore.save(process.env.PB_TEST_SUPER_TOKEN!)
  canal = await pb
    .collection('prec_canais')
    .create({ nome: 'Site 0163', tipo: 'site_proprio', ativo: true })
})
afterAll(async () => {
  pb.authStore.save(process.env.PB_TEST_SUPER_TOKEN!)
  await pb.collection('prec_canais').delete(canal.id)
  pb.authStore.clear()
  rmSync(dir, { recursive: true, force: true })
})

const contas = async (itemId: string) =>
  (await pb.collection('orcamento_itens_laser').getFullList({ filter: `item = '${itemId}'` })).length

const itemLaser = () => {
  const laser = {
    ...novosDadosLaser('corte', config),
    largura_mm: 1000,
    altura_mm: 500,
    metros_corte: 6,
  }
  return aplicarLaserNoItem(
    {
      tipo_item: 'personalizado' as const,
      modelo_nome: 'Peça 0163',
      quantidade: 2,
      precos_canais: {},
      fretes_canais: {},
      laser,
    },
    [canal],
  )
}
const orcamento = (itens: any[]) => ({
  cliente_nome: 'Cliente 0163',
  data_orcamento: '2026-12-30',
  canais_comparados: [canal.id],
  itens,
})

it('os valores do laser gravam e atualizam num registro só', async () => {
  config = await laserService.salvarConfig({
    ...configLaserInicial(),
    valor_hora: 100,
    preparo_min: 0,
    perda_pct: 0,
    margem_pct: 30,
    tabela: [
      {
        material: 'aco_carbono',
        espessura_mm: 2,
        preco_kg: 10,
        velocidade_m_min: 2,
        furo_seg: 0,
        preco_metro: null,
      },
    ],
  })
  config = await laserService.salvarConfig({ ...config, valor_hora: 120 })
  expect((await laserService.getConfig()).valor_hora).toBe(120)
  expect((await pb.collection('laser_config').getFullList()).length).toBe(1)
})

it('o orçamento volta com a conta, aceita edição e apaga tudo junto', async () => {
  const criado = await orcamentosService.createOrcamento(orcamento([itemLaser()]))
  const lido = await orcamentosService.getOrcamento(criado.id)
  const it0 = lido.expand!.itens![0]
  expect(it0.laser?.largura_mm).toBe(1000)
  expect(it0.custo_unitario_interno).toBe(84.5) // 78,50 de chapa + 3 min a R$ 120/h
  expect(lido.totais_por_canal![canal.id].total_geral).toBe(256.08) // 2 x 128,04

  const mudado = aplicarLaserNoItem(
    { ...it0, laser: { ...it0.laser!, precos_manuais: { [canal.id]: 200 } } },
    [canal],
  )
  const depois = await orcamentosService.updateOrcamento(criado.id, orcamento([mudado]))
  expect(depois.totais_por_canal![canal.id].total_geral).toBe(400)
  expect(await contas(it0.id)).toBe(1)

  await orcamentosService.updateOrcamento(criado.id, orcamento([]))
  expect(await contas(it0.id)).toBe(0)
  await orcamentosService.deleteOrcamento(criado.id)
})

it('regressão: link público não entrega custo (receita de insumos, vínculo e laser)', async () => {
  const comum = {
    tipo_item: 'cadastrado' as const,
    modelo_nome: 'Kit 0163',
    quantidade: 1,
    precos_canais: {},
    fretes_canais: {},
    composicao_receita: [{ descricao: 'Tecido', custo_unitario: 7.77 }],
    produtos_canais: {
      [canal.id]: { canal_id: canal.id, produto_id: 'p', produto_nome: 'P', preco_aprovado: 9 },
    },
  }
  const criado = await orcamentosService.createOrcamento(orcamento([itemLaser(), comum]))
  const token = (await pb.collection('orcamentos').getOne(criado.id)).public_token
  pb.authStore.clear()
  try {
    const ler = (extra: string) =>
      fetch(
        `${pb.baseURL}/api/collections/orcamento_itens/records?token=${token}${extra}`,
      ).then((r) => r.json())
    const publico = await ler('&expand=orcamento_itens_laser_via_item')
    expect(publico.items.length).toBe(2)
    const texto = JSON.stringify(publico)
    expect(texto).toContain('Peça 0163')
    for (const proibido of ['composicao_receita', 'produtos_canais', 'custo_unitario', '7.77', '84.5'])
      expect(texto).not.toContain(proibido)

    // sem login também não dá para adivinhar o custo filtrando pela coleção protegida
    const filtro = encodeURIComponent('orcamento_itens_laser_via_item.custo_unitario > 1')
    expect((await ler(`&filter=${filtro}`)).items ?? []).toEqual([])

    for (const c of ['laser_config', 'orcamento_itens_laser']) {
      const r = await fetch(`${pb.baseURL}/api/collections/${c}/records?token=${token}`)
      expect((await r.json()).items ?? []).toEqual([])
    }
    // e a página do cliente continua abrindo
    const pagina = await orcamentosService.getOrcamentoPublico(token)
    expect(pagina.expand!.itens!.length).toBe(2)
  } finally {
    pb.authStore.save(process.env.PB_TEST_SUPER_TOKEN!)
  }
  const logado = await orcamentosService.getOrcamento(criado.id)
  expect(logado.expand!.itens![1].composicao_receita).toHaveLength(1)
  // o espelho do esquema não traz o cascadeDelete da 0112: no teste, os itens saem antes
  await orcamentosService.updateOrcamento(criado.id, orcamento([]))
  await orcamentosService.deleteOrcamento(criado.id)
})

it('migration 0163 só acrescenta: itens que já existem ficam iguais', () => {
  const migs = join(dir, 'migs')
  mkdirSync(migs)
  writeFileSync(
    join(migs, '0001_base.js'),
    `migrate((app) => {
      const c = new Collection({ type: 'base', name: 'orcamento_itens', fields: [
        { name: 'modelo_nome', type: 'text' } ] })
      app.save(c)
      const r = new Record(c); r.set('modelo_nome', 'Antigo'); app.save(r)
    })`,
  )
  const nome = '0163_orcamento_laser.js'
  cpSync(join(process.cwd(), 'pocketbase/migrations', nome), join(migs, nome))
  const bin = join(tmpdir(), 'gkza-pocketbase-teste', PB_VERSION, 'pocketbase')
  const dados = join(dir, 'dados')
  execFileSync(bin, ['migrate', 'up', '--dir', dados, '--migrationsDir', migs, '--automigrate=false'])
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
  const db = new DatabaseSync(join(dados, 'data.db'))
  const itens = db.prepare('SELECT modelo_nome FROM orcamento_itens').all()
  const novas = db
    .prepare("SELECT name FROM _collections WHERE name IN ('laser_config','orcamento_itens_laser')")
    .all()
  db.close()
  expect(itens.map((x) => ({ ...x }))).toEqual([{ modelo_nome: 'Antigo' }])
  expect(novas.length).toBe(2)
})
