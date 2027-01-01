import { describe, expect, it } from 'vitest'

import {
  acharDestinoPadrao,
  acharTitularPadrao,
  faltaCategoriaNoPagamentoUnico,
  normalizarNome,
  padroesTriagemDespesa,
} from './triagemPadroes'

const tags = [
  { id: 't1', nome: 'KzaMari' },
  { id: 't2', nome: 'Rafa' },
  { id: 't3', nome: 'Casa' },
  { id: 't4', nome: 'WeeKids' },
]
const pessoas = [
  { id: 'p1', nome: 'Fernanda' },
  { id: 'p2', nome: 'Mário Eduardo Alves Mari' },
]

describe('padroesTriagemDespesa (Triagem abre já preenchida — pedido de 01/01/2027)', () => {
  it('Casa, Pessoal/CPF, Mario, Pagamento único, Valor fixo, À vista', () => {
    expect(padroesTriagemDespesa({ tags, pessoas })).toEqual({
      tag: 't3',
      titular_tipo: 'cpf',
      titular_pessoa: 'p2',
      titular_empresa: '',
      regra_repeticao: 'avulso',
      tipo_valor: 'fixo',
      modalidade_parcelamento: 'a_vista',
    })
  })

  it('titular é sempre CPF, mesmo com empresa padrão disponível', () => {
    const p = padroesTriagemDespesa({ tags, pessoas, empresaPadrao: 'e1' })
    expect(p.titular_tipo).toBe('cpf')
    expect(p.titular_empresa).toBe('e1')
  })

  it('respeita a pessoa que veio do celular, se ela existir', () => {
    expect(padroesTriagemDespesa({ tags, pessoas, pessoaDoCelular: 'p1' }).titular_pessoa).toBe(
      'p1',
    )
    expect(
      padroesTriagemDespesa({ tags, pessoas, pessoaDoCelular: 'inexistente' }).titular_pessoa,
    ).toBe('p2')
  })
})

describe('acharDestinoPadrao', () => {
  it('nome igual a Casa (sem diferença de maiúsculas/espaços) ganha de quem só contém', () => {
    expect(
      acharDestinoPadrao([
        { id: 'a', nome: 'Eu/Casa' },
        { id: 'b', nome: ' CASA ' },
      ]),
    ).toBe('b')
  })
  it('sem "Casa" exato usa o que contém; sem nenhum, o primeiro; lista vazia, nenhum', () => {
    expect(
      acharDestinoPadrao([
        { id: 'x', nome: 'Rafa' },
        { id: 'a', nome: 'Eu/Casa' },
      ]),
    ).toBe('a')
    expect(acharDestinoPadrao([{ id: 'x', nome: 'Rafa' }])).toBe('x')
    expect(acharDestinoPadrao([])).toBe('')
  })
})

describe('acharTitularPadrao', () => {
  it('acha o Mario mesmo com acento e fora de ordem; sem Mario, a primeira pessoa', () => {
    expect(acharTitularPadrao(pessoas)).toBe('p2')
    expect(acharTitularPadrao([{ id: 'z', nome: 'Fernanda' }])).toBe('z')
    expect(acharTitularPadrao([])).toBe('')
  })
  it('normalizarNome tira acento e espaços', () => {
    expect(normalizarNome('  Mário   Eduardo ')).toBe('mario eduardo')
  })
})

describe('faltaCategoriaNoPagamentoUnico', () => {
  it('pagamento único à vista sem categoria: falta (o lançamento exige categoria)', () => {
    expect(
      faltaCategoriaNoPagamentoUnico({
        regra_repeticao: 'avulso',
        modalidade_parcelamento: 'a_vista',
        categoria: '',
      }),
    ).toBe(true)
  })
  it('com categoria, mensal ou parcelado: não bloqueia', () => {
    expect(
      faltaCategoriaNoPagamentoUnico({
        regra_repeticao: 'avulso',
        modalidade_parcelamento: 'a_vista',
        categoria: 'c1',
      }),
    ).toBe(false)
    expect(
      faltaCategoriaNoPagamentoUnico({
        regra_repeticao: 'mensal',
        modalidade_parcelamento: 'a_vista',
        categoria: '',
      }),
    ).toBe(false)
    expect(
      faltaCategoriaNoPagamentoUnico({
        regra_repeticao: 'avulso',
        modalidade_parcelamento: 'parcelado',
        categoria: '',
      }),
    ).toBe(false)
  })
})
