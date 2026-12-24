// Receitas num PocketBase de verdade, com os MESMOS serviços das telas (24/12/2026):
// o que vem do celular espera conferência, só entra uma vez e chega ao saldo, inclusive
// em conta que também é cartão. Só dados inventados.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import pb from '@/lib/pocketbase/client'
import { saldoDaConta } from '@/lib/faturas'
import { receitaVazia, type ReceitaForm } from '@/lib/receitas'
import { receitasService } from '@/services/receitas'
import { telegramPendentesService } from '@/services/telegramPendentes'
import type { Conta, Lancamento } from '@/types/domain'

const SENHA = 'teste-local-123'
let conta: Conta
let form: ReceitaForm
const usuarios: string[] = []

const saldo = async () =>
  saldoDaConta(
    conta,
    await pb.collection<Lancamento>('lancamentos').getFullList({ filter: `conta = '${conta.id}'` }),
  )
const superAdmin = () => pb.authStore.save(process.env.PB_TEST_SUPER_TOKEN!)
const entrarComo = async (role: string) => {
  superAdmin()
  const email = `receitas-${role}@example.com`
  const u = await pb.collection('users').create({
    email,
    password: SENHA,
    passwordConfirm: SENHA,
    name: role,
    role,
    active: true,
    verified: true,
  })
  usuarios.push(u.id)
  await pb.collection('users').authWithPassword(email, SENHA)
}

beforeAll(async () => {
  pb.baseURL = process.env.PB_TEST_BASE_URL!
  superAdmin()
  conta = await pb.collection<Conta>('contas').create({
    nome: 'Conta e cartão (receitas)',
    tipo: 'cartao',
    ativa: true,
    saldo_inicial: 1000,
    dia_fechamento: 28,
    dia_vencimento: 13,
  })
  const cat = await pb.collection('categorias').create({ nome: 'Receita teste', tipo: 'receita' })
  form = { ...receitaVazia('2026-12-24', conta.id), valor: 250.5, origem: 'Shopee', categoria: cat.id }
}, 60000)

afterAll(async () => {
  superAdmin()
  for (const c of ['telegram_registros_pendentes', 'lancamentos'])
    for (const r of await pb.collection(c).getFullList({ filter: `conta = '${conta.id}'` }))
      await pb.collection(c).delete(r.id)
  for (const u of usuarios) await pb.collection('users').delete(u)
  await pb.collection('contas').delete(conta.id)
  await pb.collection('categorias').delete(form.categoria)
  pb.authStore.clear()
})

describe('receitas', () => {
  it('celular: espera conferência, leva o comprovante e entra no saldo uma vez só', async () => {
    await entrarComo('financeiro')
    const foto = new File(['%PDF-1.4 teste'], 'comprovante.pdf', { type: 'application/pdf' })
    const p = await receitasService.registrarParaConferir(form, 'Fulana', foto)
    expect(await saldo()).toBe(1000)
    expect((await receitasService.listAConferir()).map((x) => x.id)).toContain(p.id)
    expect(await receitasService.countAConferir()).toBe(1)
    // Não aparece mais na Triagem de Despesas
    expect((await telegramPendentesService.listPendentes()).map((x) => x.id)).not.toContain(p.id)

    const l = await receitasService.confirmar(p.id, form)
    expect(l.status).toBe('pago')
    expect(l.comprovante).toBeTruthy()
    expect(await saldo()).toBe(1250.5)
    await expect(receitasService.confirmar(p.id, form)).rejects.toThrow('já foi confirmada')
    expect(await saldo()).toBe(1250.5)
    expect(await receitasService.countAConferir()).toBe(0)
  })

  it('computador: entra direto, avisa repetida e aparece só no mês certo', async () => {
    expect(await receitasService.parecidas(form)).toHaveLength(1)
    const l = await receitasService.salvar({ ...form, data: '2026-11-30', valor: 100 })
    expect((await receitasService.listDoMes('2026-11')).map((x) => x.id)).toEqual([l.id])
    expect((await receitasService.listDoMes('2026-12')).map((x) => x.id)).not.toContain(l.id)
    await receitasService.salvar({ ...form, data: '2026-11-30', valor: 80 }, l.id)
    expect(await saldo()).toBe(1330.5)
  })

  it('descartada não entra no saldo', async () => {
    const antes = await saldo()
    const p = await receitasService.registrarParaConferir({ ...form, valor: 7 }, '')
    await receitasService.descartar(p.id)
    await expect(receitasService.confirmar(p.id, form)).rejects.toThrow('descartada')
    expect(await saldo()).toBe(antes)
  })

  it('quem só visualiza não lança nem confirma', async () => {
    const p = await receitasService.registrarParaConferir({ ...form, valor: 9 }, '')
    await entrarComo('visualizador')
    await expect(receitasService.salvar(form)).rejects.toThrow()
    await expect(receitasService.confirmar(p.id, form)).rejects.toThrow()
    await expect(receitasService.descartar(p.id)).rejects.toThrow()
  })
})
