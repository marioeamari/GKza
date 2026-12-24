// Pagamento de fatura num PocketBase de verdade, com os MESMOS serviços da tela
// (regras do Mario, 24/12/2026). Usa o caso real dele: o Sicred é cartão E conta principal.
// Só dados inventados, com nomes próprios deste arquivo; tudo apagado no fim.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import pb from '@/lib/pocketbase/client'
import { saldoDaConta } from '@/lib/faturas'
import {
  faturasAntigasEmAberto,
  historicoPagamentosFaturas,
  quitarComprasDeFaturasPagas,
  resumoFaturasCartoes,
} from '@/services/cartoesFatura'
import { financeService } from '@/services/finance'
import type { Conta, Lancamento } from '@/types/domain'

const HOJE = '2026-12-24'
const BASE = { contexto_tipo: 'pessoal', secao: 'cartoes_credito' }
let contas: Conta[]
let sicred: Conta
let nubank: Conta
let categoria: string
let compCredito: string
let compPix: string

beforeAll(async () => {
  pb.baseURL = process.env.PB_TEST_BASE_URL!
  pb.authStore.save(process.env.PB_TEST_SUPER_TOKEN!)

  const conta = (nome: string, fech: number, venc: number) =>
    pb.collection<Conta>('contas').create({
      nome,
      tipo: 'cartao',
      ativa: true,
      saldo_inicial: 10000,
      dia_fechamento: fech,
      dia_vencimento: venc,
      tipos_pagamento: ['credito', 'pix', 'boletos'],
    })
  sicred = await conta('Sicred teste', 31, 10)
  nubank = await conta('NuBank teste', 16, 23)
  contas = [sicred, nubank]
  categoria = (await pb.collection('categorias').create({ nome: 'Geral', tipo: 'despesa' })).id
  const metodo = async (nome: string, tipo: string) =>
    (await pb.collection('metodos_pagamento').create({ nome, tipo, codigo: nome })).id
  const comp = async (m: string) =>
    (await pb.collection('despesas_compromisso').create({
      ...BASE,
      descricao: 'Compra teste',
      regra_repeticao: 'avulso',
      data_inicio: '2026-11-01 12:00:00',
      valor_estimado: 1,
      metodo_pagamento: m,
    })).id
  compCredito = await comp(await metodo('Crédito', 'cartao'))
  compPix = await comp(await metodo('Pix', 'pix'))
}, 60000)

const limpar = async () => {
  for (const c of ['despesas_ocorrencias', 'lancamentos'])
    for (const r of await pb.collection(c).getFullList({ filter: filtroContas() }))
      await pb.collection(c).delete(r.id)
}
const filtroContas = () => contas.map((c) => `conta = '${c.id}'`).join(' || ')
beforeEach(limpar)
afterAll(async () => {
  await limpar()
  pb.authStore.clear()
})

async function compra(
  conta: Conta,
  competencia: string,
  valor: number,
  dia: string,
  compromisso = compCredito,
  status = 'pendente',
) {
  const l = await pb.collection<Lancamento>('lancamentos').create({
    descricao: `Compra ${valor}`,
    valor,
    tipo: 'despesa',
    status,
    data: `${dia} 12:00:00`,
    conta: conta.id,
    categoria,
    competencia,
  })
  await pb.collection('despesas_ocorrencias').create({
    ...BASE,
    data_vencimento: `${dia} 12:00:00`,
    status: 'paga',
    competencia,
    valor_previsto: valor,
    conta: conta.id,
    compromisso,
    lancamento: l.id,
  })
  return l
}
const saldo = async (c: Conta) => saldoDaConta(c, await financeService.listLancamentos())
const resumo = async (c: Conta, hoje = HOJE) =>
  (await resumoFaturasCartoes({ hoje, contas })).find((r) => r.conta.id === c.id)!
/** Paga como a tela: itens em aberto e crédito que sobrou vêm do resumo. */
async function pagar(cartao: Conta, valorPago: number, extra: Record<string, unknown> = {}) {
  const { fechada } = await resumo(cartao)
  return financeService.pagarFaturaCartao({
    cartaoContaId: cartao.id,
    competencia: fechada.competencia,
    valorPago,
    dataPagamento: '2026-12-23',
    contaPagadoraId: sicred.id,
    descricaoFatura: 'Fatura teste',
    categoriaId: categoria,
    itens: fechada.itens,
    creditoAnterior: fechada.creditoAnterior,
    ...extra,
  })
}

describe('Sicred: cartão e conta principal ao mesmo tempo', () => {
  it('Pix e boleto pagos pela conta não entram na fatura', async () => {
    await compra(sicred, '2026-11', 300, '2026-11-05')
    await compra(sicred, '2026-11', 3000, '2026-11-06', compPix, 'pago')
    const { fechada } = await resumo(sicred)
    expect(fechada.competencia).toBe('2026-11')
    expect(fechada.total).toBe(300)
    expect(await saldo(sicred)).toBe(7000)
  })

  it('compra no crédito gravada como paga por engano (antes de 10/12) continua na fatura', async () => {
    await compra(sicred, '2026-11', 300, '2026-11-05', compCredito, 'pago')
    expect((await resumo(sicred)).fechada.total).toBe(300)
    await pagar(sicred, 300)
    expect(await saldo(sicred)).toBe(9700)
  })

  it('pagar a fatura do Sicred pela conta Sicred desconta UMA vez, e desfazer devolve', async () => {
    await compra(sicred, '2026-11', 300, '2026-11-05')
    const pag = await pagar(sicred, 300)
    expect(await saldo(sicred)).toBe(9700)
    expect((await resumo(sicred)).fechada.total).toBe(300)
    expect((await resumo(sicred)).fechada.restante).toBe(0)

    await financeService.estornarPagamentoFaturaCartao({
      pagamentoLancamentoId: pag.id,
      cartaoContaId: sicred.id,
      competencia: '2026-11',
    })
    expect(await saldo(sicred)).toBe(10000)
    expect((await resumo(sicred)).fechada.semPagamentoRegistrado).toBe(true)
  })
})

describe('pagamentos feitos antes da correção (caso real de 24/12)', () => {
  it('desfazer devolve a compra à fatura e mantém o boleto como pago', async () => {
    const credito = await compra(nubank, '2026-12', 300, '2026-12-05')
    const boleto = await compra(nubank, '2026-12', 57, '2026-12-08', compPix, 'pago')
    // A versão antiga somava o boleto na fatura e pagava os dois
    const pag = await pagar(nubank, 357, { itens: [credito, boleto] })
    expect((await resumo(nubank)).fechada.total).toBe(300)

    await financeService.estornarPagamentoFaturaCartao({
      pagamentoLancamentoId: pag.id,
      cartaoContaId: nubank.id,
      competencia: '2026-12',
    })
    const lidos = await financeService.listLancamentos({ filter: filtroContas() })
    const status = (id: string) => lidos.find((l) => l.id === id)?.status
    expect([status(credito.id), status(boleto.id)]).toEqual(['pendente', 'pago'])
    expect(await saldo(sicred)).toBe(10000)
    expect(await saldo(nubank)).toBe(9943)

    const { fechada } = await resumo(nubank)
    expect([fechada.restante, fechada.itens.length]).toEqual([300, 1])
    await pagar(nubank, 300)
    expect(await saldo(sicred)).toBe(9700)
  })
})

describe('pagamentos diferentes do normal', () => {
  it('dois pagamentos parciais que somam o total quitam todas as compras', async () => {
    await compra(nubank, '2026-12', 100, '2026-12-01')
    await compra(nubank, '2026-12', 200, '2026-12-02')
    await pagar(nubank, 150)
    let f = (await resumo(nubank)).fechada
    expect([f.restante, f.creditoAnterior, f.itens.length]).toEqual([150, 50, 1])
    await pagar(nubank, 150)
    f = (await resumo(nubank)).fechada
    expect([f.restante, f.itens.length]).toEqual([0, 0])
    expect(await saldo(sicred)).toBe(9700)
    expect(await saldo(nubank)).toBe(10000)
  })

  it('juros saem do saldo em "Juros e multas" e somem ao desfazer', async () => {
    await compra(sicred, '2026-11', 1000, '2026-11-05')
    const pag = await pagar(sicred, 1000, { juros: 30 })
    expect(await saldo(sicred)).toBe(8970)
    expect((await resumo(sicred)).fechada.total).toBe(1000)
    const juros = (await financeService.listLancamentos()).find((l) => l.valor === 30)
    expect(juros?.expand?.categoria?.nome).toBe('Juros e multas')
    expect((await historicoPagamentosFaturas())[0]).toMatchObject({ valor: 1000, juros: 30 })

    await financeService.estornarPagamentoFaturaCartao({
      pagamentoLancamentoId: pag.id,
      cartaoContaId: sicred.id,
      competencia: '2026-11',
    })
    expect(await saldo(sicred)).toBe(10000)
    expect(await financeService.listLancamentos({ filter: filtroContas() })).toHaveLength(1)
  })

  it('banco cobrou menos: dar por quitada fecha a fatura e só sai o que foi pago', async () => {
    await compra(nubank, '2026-12', 1000, '2026-12-01')
    await pagar(nubank, 980, { desconto: 20 })
    const { fechada, situacao } = await resumo(nubank)
    expect([fechada.restante, fechada.itens.length, situacao.tipo]).toEqual([0, 0, 'aberta'])
    expect(await saldo(sicred)).toBe(9020)
    expect(await saldo(nubank)).toBe(10000)
  })

  it('fatura paga adiantada: a compra lançada depois é quitada sozinha, sem mexer no saldo', async () => {
    await pagar(nubank, 500)
    await compra(nubank, '2026-12', 500, '2026-12-10')
    expect(await quitarComprasDeFaturasPagas([await resumo(nubank)])).toBe(1)
    expect((await resumo(nubank)).fechada.itens).toHaveLength(0)
    expect(await saldo(sicred)).toBe(9500)
  })
})

describe('fatura sem pagamento registrado', () => {
  it('continua disponível para registrar depois que a seguinte fecha (Sicred em 31/12)', async () => {
    await compra(sicred, '2026-11', 300, '2026-11-05')
    expect(await faturasAntigasEmAberto({ hoje: '2026-12-30', contas })).toEqual([])
    const [antiga] = await faturasAntigasEmAberto({ hoje: '2026-12-31', contas })
    expect(antiga.conta.id).toBe(sicred.id)
    expect(antiga.fatura).toMatchObject({
      competencia: '2026-11',
      restante: 300,
      semPagamentoRegistrado: true,
    })
  })

  it('compra marcada como paga na tela não vira pagamento de fatura', async () => {
    await compra(nubank, '2026-12', 300, '2026-12-05')
    const { fechada, situacao } = await resumo(nubank)
    expect(fechada.pago).toBe(0)
    expect(situacao.tipo).toBe('atrasada')
  })
})
