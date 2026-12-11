import { describe, expect, it } from 'vitest'
import {
  FRASE_APAGAR_TODOS_PRODUTOS,
  nomeArquivoExportacao,
  planificarLinhas,
  podeApagarTudo,
} from './limpezaProdutos'

describe('podeApagarTudo', () => {
  it('é falso sem exportar nesta sessão, mesmo com o texto exato', () => {
    expect(podeApagarTudo(false, FRASE_APAGAR_TODOS_PRODUTOS)).toBe(false)
  })

  it('é falso com texto diferente ou em minúsculas', () => {
    expect(podeApagarTudo(true, '')).toBe(false)
    expect(podeApagarTudo(true, 'APAGAR')).toBe(false)
    expect(podeApagarTudo(true, 'apagar todos os produtos')).toBe(false)
  })

  it('é verdadeiro após exportar e com o texto exato, inclusive com espaços nas pontas', () => {
    expect(podeApagarTudo(true, 'APAGAR TODOS OS PRODUTOS')).toBe(true)
    expect(podeApagarTudo(true, '  APAGAR TODOS OS PRODUTOS  ')).toBe(true)
  })
})

describe('nomeArquivoExportacao', () => {
  it('monta produtos-gkza-AAAA-MM-DD.xlsx com zeros à esquerda', () => {
    expect(nomeArquivoExportacao(new Date(2026, 0, 5))).toBe('produtos-gkza-2026-01-05.xlsx')
  })
})

describe('planificarLinhas', () => {
  it('converte objetos e listas em texto JSON e mantém escalares', () => {
    const [linha] = planificarLinhas([
      { sku: 'A1', sku_por_canal: { ml: 3 }, itens: [1, 2], qtd: 4 },
    ])
    expect(linha.sku).toBe('A1')
    expect(linha.sku_por_canal).toBe('{"ml":3}')
    expect(linha.itens).toBe('[1,2]')
    expect(linha.qtd).toBe(4)
  })
})
