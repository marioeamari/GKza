import { describe, expect, it } from 'vitest'
import { adiar, deveAvisar, eventosDoDia, horaDoEvento, separarContas } from './meuDia'
import { NAV_TREE } from './menuNav'
import type { AgendaEvento, DespesaOcorrencia } from '@/types/domain'

const HOJE = '2026-12-24'
const sp = (hora: string, dia = HOJE) => new Date(`${dia}T${hora}:00-03:00`).getTime()
const oc = (id: string, venc: string, extra = {}) =>
  ({
    id,
    status: 'prevista',
    data_vencimento: `${venc} 12:00:00.000Z`,
    ...extra,
  }) as DespesaOcorrencia
const ev = (e: Partial<AgendaEvento>) =>
  ({ id: 'e', titulo: 't', status: 'ativo', recorrencia: 'nenhuma', ...e }) as AgendaEvento
const dias = (e: AgendaEvento, lista: string[]) =>
  lista.filter((d) => eventosDoDia([e], d).length > 0)

describe('contas do dia', () => {
  it('separa atrasadas e de hoje, sem pagas, futuras nem compras no crédito', () => {
    const r = separarContas(
      [
        oc('hoje', HOJE),
        oc('nova', '2026-12-23'),
        oc('velha', '2026-11-23'),
        oc('amanha', '2026-12-25'),
        oc('paga', HOJE, { status: 'paga' }),
        oc('credito', HOJE),
      ],
      HOJE,
      (o) => o.id === 'credito',
    )
    expect(r.atrasadas.map((o) => o.id)).toEqual(['velha', 'nova'])
    expect(r.deHoje.map((o) => o.id)).toEqual(['hoje'])
  })
})

describe('agenda do dia', () => {
  it('usa o dia de São Paulo: 22h de hoje (01h UTC de amanhã) é hoje', () => {
    const e = ev({ data_inicio: '2026-12-25 01:00:00.000Z' })
    expect(dias(e, [HOJE, '2026-12-25'])).toEqual([HOJE])
    expect(horaDoEvento(e)).toBe('22:00')
  })

  it('dia inteiro e vários dias; acabar à meia-noite não ocupa o dia seguinte', () => {
    const natal = ev({
      data_inicio: '2026-12-24 12:00:00.000Z',
      data_fim: '2026-12-26 23:59:59.999Z',
      dia_inteiro: true,
    })
    expect(dias(natal, ['2026-12-23', HOJE, '2026-12-26', '2026-12-27'])).toEqual([
      HOJE,
      '2026-12-26',
    ])
    expect(horaDoEvento(natal)).toBe('')
    const festa = ev({
      data_inicio: '2026-12-24 23:00:00.000Z',
      data_fim: '2026-12-25 03:00:00.000Z',
    })
    expect(dias(festa, [HOJE, '2026-12-25'])).toEqual([HOJE])
  })

  it('séries: semanal, mensal e data excluída; canceladas não aparecem', () => {
    const base = { data_inicio: '2026-12-03 15:00:00.000Z' }
    const semanal = ev({ ...base, recorrencia: 'semanal' })
    expect(dias(semanal, ['2026-11-26', '2026-12-10', HOJE, '2026-12-25'])).toEqual([
      '2026-12-10',
      HOJE,
    ])
    expect(dias({ ...semanal, recorrencia_excecoes: `["${HOJE}"]` }, [HOJE])).toEqual([])
    expect(dias(ev({ ...base, recorrencia: 'mensal' }), ['2027-01-03', HOJE])).toEqual([
      '2027-01-03',
    ])
    expect(dias({ ...semanal, status: 'cancelado' }, [HOJE])).toEqual([])
  })
})

describe('adiar o aviso', () => {
  const pergunta = (extra: Partial<Parameters<typeof deveAvisar>[0]>) =>
    deveAvisar({
      agora: sp('10:00'),
      hoje: HOJE,
      adiamento: null,
      temContas: true,
      temEventos: false,
      eventosVistos: false,
      ...extra,
    })

  it('volta depois de 1 ou 3 horas', () => {
    const a = adiar(sp('09:00'), HOJE, 3)
    expect(a.ate).toBe(sp('12:00'))
    expect(pergunta({ adiamento: a, agora: sp('11:59') })).toBe(false)
    expect(pergunta({ adiamento: a, agora: sp('12:00') })).toBe(true)
  })

  it('nunca pula para o dia seguinte', () => {
    expect(adiar(sp('20:30'), HOJE, 3).ate).toBe(sp('22:00'))
    expect(adiar(sp('22:10'), HOJE, 3).ate).toBe(sp('23:30'))
    for (let h = 0; h < 23; h++) {
      const agora = sp(`${String(h).padStart(2, '0')}:15`)
      const { ate } = adiar(agora, HOJE, 3)
      expect(ate).toBeGreaterThan(agora)
      expect(ate).toBeLessThan(sp('00:00', '2026-12-25'))
    }
  })

  it('adiamento de ontem não cala o aviso de hoje', () => {
    expect(pergunta({ adiamento: { dia: '2026-12-23', ate: sp('23:59', '2026-12-30') } })).toBe(
      true,
    )
  })

  it('"Já vi" vale só para a agenda: conta pendente continua avisando', () => {
    const so = { temContas: false, temEventos: true }
    expect(pergunta(so)).toBe(true)
    expect(pergunta({ ...so, eventosVistos: true })).toBe(false)
    expect(pergunta({ temEventos: true, eventosVistos: true })).toBe(true)
    expect(pergunta({ temContas: false })).toBe(false)
  })
})

describe('menu', () => {
  it('Início abre o Meu dia e o dashboard estratégico saiu do menu', () => {
    const rotas = NAV_TREE.flatMap((i) => [i.to, ...(i.children ?? []).map((c) => c.to)])
    expect(rotas).toContain('/')
    expect(rotas).not.toContain('/dashboard')
  })
})
