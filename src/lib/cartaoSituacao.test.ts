import { describe, it, expect } from 'vitest'
import type { Conta } from '@/types/domain'
import {
  cicloDaCompetencia,
  competenciaAberta,
  competenciaUltimaFechada,
  dataBaixaAutomaticaCredito,
  dataFechamentoCompetencia,
  diasEntre,
  faturaJaFechou,
  situacaoCartao,
  somarDias,
  somarMesesCompetencia,
} from './cartaoSituacao'

const nubank = {
  id: 'nu',
  nome: 'NuBank',
  tipo: 'cartao',
  dia_fechamento: 16,
  dia_vencimento: 23,
} as unknown as Conta
const fech31 = { ...nubank, id: 'c31', dia_fechamento: 31, dia_vencimento: 10 } as Conta

describe('datas da fatura', () => {
  it('soma meses, dias e conta dias entre datas', () => {
    expect(somarMesesCompetencia('2026-12', 1)).toBe('2027-01')
    expect(somarMesesCompetencia('2027-01', -1)).toBe('2026-12')
    expect(somarDias('2026-12-31', 1)).toBe('2027-01-01')
    expect(diasEntre('2026-12-17', '2026-12-23')).toBe(6)
  })

  it('fechamento que não existe no mês cai no último dia', () => {
    expect(dataFechamentoCompetencia(31, '2027-02')).toBe('2027-02-28')
    expect(dataFechamentoCompetencia(16, '2026-12')).toBe('2026-12-16')
  })

  it('ciclo de uma competência traz fechamento e vencimento certos', () => {
    const c = cicloDaCompetencia(nubank, '2026-12')
    expect(c.competencia).toBe('2026-12')
    expect(c.dataFechamento).toBe('2026-12-16')
    expect(c.dataVencimento).toBe('2026-12-23')
    expect(cicloDaCompetencia(fech31, '2027-02').dataFechamento).toBe('2027-02-28')
  })

  it('fatura aberta e última fechada: no dia do fechamento a fatura do mês já fechou', () => {
    // 16/12 é o fechamento do NuBank: compra de hoje vai para janeiro
    expect(competenciaAberta(nubank, '2026-12-16')).toBe('2027-01')
    expect(competenciaUltimaFechada(nubank, '2026-12-16')).toBe('2026-12')
    expect(competenciaAberta(nubank, '2026-12-15')).toBe('2026-12')
    expect(competenciaUltimaFechada(nubank, '2026-12-15')).toBe('2026-11')
  })

  it('faturaJaFechou: verdadeiro a partir do dia do fechamento', () => {
    expect(faturaJaFechou(nubank, '2026-12', '2026-12-15')).toBe(false)
    expect(faturaJaFechou(nubank, '2026-12', '2026-12-16')).toBe(true)
    expect(faturaJaFechou(nubank, '2026-11', '2026-12-01')).toBe(true)
    expect(faturaJaFechou({ ...nubank, dia_fechamento: 0 } as Conta, '2026-11', '2026-12-30')).toBe(
      false,
    )
  })
})

describe('dataBaixaAutomaticaCredito', () => {
  it('parcela 1 com compra dentro do ciclo usa a data da compra', () => {
    expect(
      dataBaixaAutomaticaCredito({
        conta: nubank,
        competencia: '2026-12',
        dataCompra: '2026-12-02 00:00:00.000Z',
        numeroParcela: 1,
      }),
    ).toBe('2026-12-02')
  })

  it('parcelas seguintes e assinaturas usam a véspera do fechamento (fica na fatura certa)', () => {
    expect(
      dataBaixaAutomaticaCredito({
        conta: nubank,
        competencia: '2026-12',
        dataCompra: '2026-06-10',
        numeroParcela: 7,
      }),
    ).toBe('2026-12-15')
    expect(
      dataBaixaAutomaticaCredito({ conta: nubank, competencia: '2026-12', dataCompra: null }),
    ).toBe('2026-12-15')
  })
})

describe('situacaoCartao — faixa de cartões', () => {
  const fechada = {
    competencia: '2026-12',
    dataFechamento: '2026-12-16',
    dataVencimento: '2026-12-23',
    total: 3126.96,
    pago: 0,
  }
  const aberta = { competencia: '2027-01', dataFechamento: '2027-01-16', total: 412.8 }

  it('fechou hoje: aviso, mostra o vencimento e quantos dias faltam', () => {
    const s = situacaoCartao({ hoje: '2026-12-16', fechada, aberta })
    expect(s.tipo).toBe('fechou_hoje')
    expect(s.tom).toBe('aviso')
    expect(s.valor).toBe(3126.96)
    expect(s.detalhe).toContain('Vence 23/12')
    expect(s.detalhe).toContain('faltam 7 dias')
    expect(s.podePagar).toBe(true)
  })

  it('depois do fechamento e antes do vencimento: "Vence em X dias" / "Vence amanhã"', () => {
    expect(situacaoCartao({ hoje: '2026-12-17', fechada, aberta }).rotulo).toBe('Vence em 6 dias')
    expect(situacaoCartao({ hoje: '2026-12-22', fechada, aberta }).rotulo).toBe('Vence amanhã')
  })

  it('no dia do vencimento: perigo "Vence hoje"; depois: "Atrasada" com os dias', () => {
    expect(situacaoCartao({ hoje: '2026-12-23', fechada, aberta }).tipo).toBe('vence_hoje')
    const atrasada = situacaoCartao({ hoje: '2026-12-26', fechada, aberta })
    expect(atrasada.tipo).toBe('atrasada')
    expect(atrasada.tom).toBe('perigo')
    expect(atrasada.detalhe).toContain('há 3 dias')
  })

  it('pagamento parcial mostra o restante e quanto já foi pago', () => {
    const s = situacaoCartao({
      hoje: '2026-12-17',
      fechada: { ...fechada, pago: 2187.65 },
      aberta,
    })
    expect(s.valor).toBe(939.31)
    expect(s.restante).toBe(939.31)
    expect(s.detalhe).toContain('pago R$')
  })

  it('fatura paga: verde até o vencimento dela; depois volta a mostrar a aberta', () => {
    const paga = { ...fechada, pago: 3126.96, ultimoPagamento: '2026-12-17' }
    const s = situacaoCartao({ hoje: '2026-12-18', fechada: paga, aberta })
    expect(s.tipo).toBe('paga')
    expect(s.tom).toBe('sucesso')
    expect(s.detalhe).toBe('Fatura de dezembro paga em 17/12')
    expect(s.podePagar).toBe(false)
    const depois = situacaoCartao({ hoje: '2026-12-24', fechada: paga, aberta })
    expect(depois.tipo).toBe('aberta')
    expect(depois.valor).toBe(412.8)
    expect(depois.detalhe).toBe('Fecha 16/01 · faltam 23 dias')
  })

  it('fatura fechada zerada: mostra a aberta', () => {
    const s = situacaoCartao({ hoje: '2027-01-15', fechada: { ...fechada, total: 0 }, aberta })
    expect(s.tipo).toBe('aberta')
    expect(s.detalhe).toBe('Fecha 16/01 · amanhã')
  })
})
