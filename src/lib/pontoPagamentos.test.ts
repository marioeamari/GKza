import { describe, expect, it } from 'vitest'
import {
  LIMITE_PAGAMENTOS_AVISO,
  pagamentosParaAviso,
  type FolhaParaAviso,
} from './pontoPagamentos'

function folha(p: Partial<FolhaParaAviso> & { id: string }): FolhaParaAviso {
  return {
    periodo_inicio: '2026-12-01',
    periodo_fim: '2026-12-07',
    a_receber: 100,
    quitada: true,
    data_quitacao: '2026-12-08',
    ...p,
  }
}

describe('pagamentosParaAviso (aviso "Pagamento realizado" na tela de ponto)', () => {
  it('regressão: folha paga nunca aparecia para o colaborador (filtro pegava só folhas NÃO quitadas)', () => {
    // Toda folha é gravada já quitada; o filtro antigo (!quitada) escondia todas.
    const r = pagamentosParaAviso([folha({ id: 'a', quitada: true })])
    expect(r.map((f) => f.id)).toEqual(['a'])
  })

  it('mostra só folhas quitadas', () => {
    const r = pagamentosParaAviso([
      folha({ id: 'paga' }),
      folha({ id: 'aberta', quitada: false, data_quitacao: '' }),
    ])
    expect(r.map((f) => f.id)).toEqual(['paga'])
  })

  it('não depende da conferência do colaborador', () => {
    const comStatus = [
      {
        ...folha({ id: 'pendente' }),
        status_conferencia_colaborador: 'pendente',
      },
      {
        ...folha({ id: 'divergente', data_quitacao: '2026-12-01' }),
        status_conferencia_colaborador: 'divergente',
      },
    ]
    expect(pagamentosParaAviso(comStatus).map((f) => f.id)).toEqual(['pendente', 'divergente'])
  })

  it('ordena do pagamento mais recente para o mais antigo, aceitando data com hora', () => {
    const r = pagamentosParaAviso([
      folha({ id: 'nov', data_quitacao: '2026-11-30 12:00:00.000Z' }),
      folha({ id: 'dez', data_quitacao: '2026-12-15 00:00:00.000Z' }),
      folha({ id: 'out', data_quitacao: '2026-10-05' }),
    ])
    expect(r.map((f) => f.id)).toEqual(['dez', 'nov', 'out'])
  })

  it('no mesmo dia de pagamento, o período mais recente vem primeiro', () => {
    const r = pagamentosParaAviso([
      folha({
        id: 'sem1',
        periodo_fim: '2026-12-07',
        data_quitacao: '2026-12-20',
      }),
      folha({
        id: 'sem2',
        periodo_fim: '2026-12-14',
        data_quitacao: '2026-12-20',
      }),
    ])
    expect(r.map((f) => f.id)).toEqual(['sem2', 'sem1'])
  })

  it(`limita a ${LIMITE_PAGAMENTOS_AVISO} pagamentos por padrão`, () => {
    const lista = ['01', '02', '03', '04', '05'].map((d) =>
      folha({ id: d, data_quitacao: `2026-12-${d}` }),
    )
    expect(pagamentosParaAviso(lista).map((f) => f.id)).toEqual(['05', '04', '03'])
  })

  it('não altera a lista recebida', () => {
    const lista = [
      folha({ id: 'b', data_quitacao: '2026-12-01' }),
      folha({ id: 'a', data_quitacao: '2026-12-09' }),
    ]
    pagamentosParaAviso(lista)
    expect(lista.map((f) => f.id)).toEqual(['b', 'a'])
  })
})
