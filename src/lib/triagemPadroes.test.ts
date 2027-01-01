import { describe, expect, it } from 'vitest'

import {
  acharDestinoPadrao,
  acharTitularPadrao,
  faltaCategoriaNoPagamentoUnico,
  normalizarNome,
  padroesTriagemDespesa,
  responsavelPadrao,
} from './triagemPadroes'

const tags = [
  { id: 't1', nome: 'KzaMari' },
  { id: 't2', nome: 'Rafa' },
  { id: 't3', nome: 'Casa' },
  { id: 't4', nome: 'WeeKids' },
  { id: 't5', nome: 'Eu' },
]
const pessoas = [
  { id: 'p1', nome: 'Fernanda' },
  { id: 'p2', nome: 'Mário Eduardo Alves Mari' },
]

describe('padroesTriagemDespesa (Triagem abre já preenchida — pedido de 01/01/2027)', () => {
  it('Eu, Pessoal/CPF, Mario (titular e responsável), Pagamento único, Valor fixo, À vista', () => {
    expect(padroesTriagemDespesa({ tags, pessoas })).toEqual({
      tag: 't5',
      titular_tipo: 'cpf',
      titular_pessoa: 'p2',
      titular_empresa: '',
      pessoa_responsavel: 'p2',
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
  it('"Eu" exato ganha de "Eu/Casa" e de Casa', () => {
    const lista = [
      { id: 'c', nome: 'Casa' },
      { id: 'a', nome: 'Eu/Casa' },
      { id: 'b', nome: ' EU ' },
    ]
    expect(acharDestinoPadrao(lista)).toBe('b')
    expect(acharDestinoPadrao(lista.slice(0, 2))).toBe('a')
  })
  it('não confunde "eu" no meio de outra palavra; sem nenhum, o primeiro; vazia, nenhum', () => {
    expect(
      acharDestinoPadrao([
        { id: 'x', nome: 'Rafa' },
        { id: 'p', nome: 'Pneus' },
      ]),
    ).toBe('x')
    expect(acharDestinoPadrao([])).toBe('')
  })
})

describe('responsavelPadrao', () => {
  it('Mario no Pessoal/CPF, mesmo se a compra veio do celular de outra pessoa', () => {
    expect(responsavelPadrao('cpf', pessoas)).toBe('p2')
    expect(padroesTriagemDespesa({ tags, pessoas, pessoaDoCelular: 'p1' }).pessoa_responsavel).toBe(
      'p2',
    )
  })
  it('titular Empresa fica sem responsável (não aparece na visão pessoal)', () => {
    expect(responsavelPadrao('cnpj', pessoas)).toBe('')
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
