// Repasse e venda de Marketplaces não criam mais receita sozinhos (Mario, 24/12/2026):
// o saque é lançado só em Receitas, para o mesmo dinheiro não entrar duas vezes.
// Só dados inventados.
import { afterAll, beforeAll, expect, it } from 'vitest'
import pb from '@/lib/pocketbase/client'

const criados: [string, string][] = []
const criar = async (colecao: string, dados: Record<string, unknown>) => {
  const r = await pb.collection(colecao).create(dados)
  criados.unshift([colecao, r.id])
  return r
}
let conta = ''
let mpConta = ''

beforeAll(async () => {
  pb.baseURL = process.env.PB_TEST_BASE_URL!
  pb.authStore.save(process.env.PB_TEST_SUPER_TOKEN!)
  conta = (await criar('contas', { nome: 'Conta repasse', tipo: 'bancaria', ativa: true })).id
  await criar('categorias', { nome: 'Vendas Marketplace', tipo: 'receita' })
  const mp = await criar('marketplaces', { nome: 'Canal X', slug: 'canal-x', cor: '#000000' })
  mpConta = (
    await criar('marketplace_contas', {
      apelido: 'Canal X',
      marketplace: mp.id,
      conta,
      comissao_percentual: 10,
      ativa: true,
    })
  ).id
}, 60000)

afterAll(async () => {
  for (const l of await pb.collection('lancamentos').getFullList({ filter: `conta = '${conta}'` }))
    await pb.collection('lancamentos').delete(l.id)
  for (const [c, id] of criados) await pb.collection(c).delete(id)
  pb.authStore.clear()
})

it('confirmar repasse ou marcar venda como paga não cria receita', async () => {
  const dia = '2026-12-10 12:00:00.000Z'
  const repasse = await criar('repasses', {
    marketplace_conta: mpConta,
    periodo_inicio: dia,
    periodo_fim: dia,
    data_prevista: dia,
    valor: 500,
    status: 'previsto',
  })
  await pb.collection('repasses').update(repasse.id, { status: 'realizado', data_realizada: dia })
  const venda = {
    marketplace_conta: mpConta,
    data: dia,
    valor_bruto: 100,
    comissao: 10,
    valor_liquido: 90,
  }
  await criar('vendas', { ...venda, pedido_id: 'P1', status: 'paga' })
  const v = await criar('vendas', { ...venda, pedido_id: 'P2', status: 'pendente' })
  await pb.collection('vendas').update(v.id, { status: 'paga' })
  const receitas = await pb.collection('lancamentos').getFullList({ filter: `conta = '${conta}'` })
  expect(receitas).toHaveLength(0)
})
