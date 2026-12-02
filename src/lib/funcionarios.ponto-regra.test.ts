import { describe, it, expect } from 'vitest'
import {
  calcularProximoPeriodoAberto,
  filtrarPontosPeriodoAberto,
  isPeriodoSobrepostoAFolhaQuitada,
  isPontoCobertoPorFolhaQuitada,
  obterStatusPontoEspelho,
  type FolhaQuitadaPeriodo,
} from './funcionarios'

/**
 * REGRA VIGENTE (0.0.357) — ciclo de folha do ponto:
 *
 * 1. O início do próximo período aberto é a PRÓPRIA DATA do término da última
 *    folha quitada (não mais o dia seguinte).
 * 2. Um ponto batido NO MESMO DIA do fechamento DEPOIS do horário de quitação
 *    entra no próximo período aberto (não fica órfão e não duplica o pago).
 * 3. Pontos do mesmo dia batidos ANTES da quitação continuam na folha quitada.
 * 4. Tag de status do ponto no espelho: 'pago' (folha quitada) ou 'aberto'
 *    (período atual).
 *
 * Caso real de teste: folha do Gabriel (periodo_fim 2026-12-02) quitada em
 * 02/12/2026 09:50; entrada 22:21 e saída 22:22 do mesmo dia 02/12.
 */

const FOLHA_GABRIEL: FolhaQuitadaPeriodo = {
  id: 'folha_gabriel',
  periodo_inicio: '2026-11-24',
  periodo_fim: '2026-12-02',
  quitada: true,
  data_quitacao: '2026-12-02 00:00:00.000Z',
  // created = momento real da quitação (02/12 09:50 UTC no banco)
  created: '2026-12-02T09:50:33.000Z',
}

const PONTO_POS_QUITACAO = { id: 'p1', data: '2026-12-02', created: '2026-12-02T22:21:06.000Z' }
const PONTO_PRE_QUITACAO = { id: 'p2', data: '2026-12-02', created: '2026-12-02T08:15:00.000Z' }
const PONTO_DIA_ANTERIOR = { id: 'p3', data: '2026-12-01', created: '2026-12-01T20:00:00.000Z' }
const PONTO_DIA_SEGUINTE = { id: 'p4', data: '2026-12-03', created: '2026-12-03T10:00:00.000Z' }

describe('Regra 0.0.357: ponto pós-quitação no mesmo dia do fechamento', () => {
  it('ponto batido DEPOIS da quitação no dia do fechamento NÃO é coberto pela folha quitada (entra no período aberto)', () => {
    expect(isPontoCobertoPorFolhaQuitada(PONTO_POS_QUITACAO, [FOLHA_GABRIEL])).toBe(false)
  })

  it('ponto batido ANTES da quitação no dia do fechamento CONTINUA na folha quitada (sem duplicar)', () => {
    expect(isPontoCobertoPorFolhaQuitada(PONTO_PRE_QUITACAO, [FOLHA_GABRIEL])).toBe(true)
  })

  it('ponto de dia anterior ao fechamento continua coberto pela folha quitada', () => {
    expect(isPontoCobertoPorFolhaQuitada(PONTO_DIA_ANTERIOR, [FOLHA_GABRIEL])).toBe(true)
  })

  it('ponto SEM timestamp de criação (legado) permanece na folha quitada (conservador)', () => {
    expect(isPontoCobertoPorFolhaQuitada({ data: '2026-12-02' }, [FOLHA_GABRIEL])).toBe(true)
  })

  it('ponto em dia fora de qualquer folha quitada é sempre período aberto', () => {
    expect(isPontoCobertoPorFolhaQuitada(PONTO_DIA_SEGUINTE, [FOLHA_GABRIEL])).toBe(false)
  })

  it('caso real do Gabriel: 02/12 22:21 pós-quitação; 08:15 pré-quitação; 01/12 pago', () => {
    const pontos = [PONTO_POS_QUITACAO, PONTO_PRE_QUITACAO, PONTO_DIA_ANTERIOR]
    const abertos = filtrarPontosPeriodoAberto(pontos, [FOLHA_GABRIEL])
    // Apenas o ponto pós-quitação (22:21) fica no período aberto
    expect(abertos.map((p) => p.id)).toEqual(['p1'])
    // Tag de status correspondente
    expect(obterStatusPontoEspelho(PONTO_POS_QUITACAO, [FOLHA_GABRIEL])).toBe('aberto')
    expect(obterStatusPontoEspelho(PONTO_PRE_QUITACAO, [FOLHA_GABRIEL])).toBe('pago')
    expect(obterStatusPontoEspelho(PONTO_DIA_ANTERIOR, [FOLHA_GABRIEL])).toBe('pago')
  })

  it('folha sem horário de quitação conhecida mantém a regra antiga (dia inteiro quitado)', () => {
    const folhaSemHorario: FolhaQuitadaPeriodo = {
      id: 'f2',
      periodo_inicio: '2026-11-24',
      periodo_fim: '2026-12-02',
      quitada: true,
      data_quitacao: '2026-12-02 00:00:00.000Z',
    }
    expect(isPontoCobertoPorFolhaQuitada(PONTO_POS_QUITACAO, [folhaSemHorario])).toBe(true)
    expect(isPontoCobertoPorFolhaQuitada(PONTO_PRE_QUITACAO, [folhaSemHorario])).toBe(true)
  })
})

describe('Regra 0.0.357: início do próximo período aberto', () => {
  it('começa na PRÓPRIA DATA do término da última folha quitada (não no dia seguinte)', () => {
    const p = calcularProximoPeriodoAberto([FOLHA_GABRIEL], '2026-12-03')
    expect(p.inicio).toBe('2026-12-02')
    expect(p.fim).toBe('2026-12-03')
  })

  it('com hoje ainda no dia do fechamento, período aberto é o próprio dia', () => {
    const p = calcularProximoPeriodoAberto([FOLHA_GABRIEL], '2026-12-02')
    expect(p.inicio).toBe('2026-12-02')
    expect(p.fim).toBe('2026-12-02')
  })

  it('sem folhas quitadas: 7 dias atrás até hoje (regra antiga preservada)', () => {
    const p = calcularProximoPeriodoAberto([], '2026-12-03')
    expect(p.inicio).toBe('2026-11-26')
    expect(p.fim).toBe('2026-12-03')
  })
})

describe('Regra 0.0.357: sobreposição de período manual com folha quitada', () => {
  it('período manual que termina no dia do fechamento pago no mesmo dia NÃO é sobreposição (pontos pós-quitação vivem ali)', () => {
    expect(isPeriodoSobrepostoAFolhaQuitada('2026-12-02', '2026-12-09', [FOLHA_GABRIEL])).toBe(
      false,
    )
  })

  it('período manual que invade dias já pagos (antes do fechamento) é sobreposição', () => {
    expect(isPeriodoSobrepostoAFolhaQuitada('2026-11-28', '2026-12-05', [FOLHA_GABRIEL])).toBe(true)
  })

  it('folha sem data de quitação mantém a regra antiga (dia inteiro quitado)', () => {
    const folhaSemData: FolhaQuitadaPeriodo = {
      id: 'f3',
      periodo_inicio: '2026-11-24',
      periodo_fim: '2026-12-02',
      quitada: true,
    }
    expect(isPeriodoSobrepostoAFolhaQuitada('2026-12-02', '2026-12-09', [folhaSemData])).toBe(true)
  })
})
