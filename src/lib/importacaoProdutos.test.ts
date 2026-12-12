import { describe, expect, it } from 'vitest'
import {
  COLUNAS_IMPORTACAO,
  colunasFaltando,
  dividirEmLotes,
  EXEMPLO_MODELO,
  lerLinhasPlanilha,
} from './importacaoProdutos'

// Importação de produtos por planilha — ETAPA 5, fase 2. As regras de negócio
// (SKU, base, erros por linha) ficam no servidor e são testadas em
// pocketbase/tests/produtos-importar.test.ts.

describe('lerLinhasPlanilha', () => {
  it('normaliza cabeçalhos (maiúsculas, acento, espaço) e numera pela linha da planilha', () => {
    const linhas = lerLinhasPlanilha([
      {
        Tema: 'LIVRE',
        TIPO: 'BLEVE',
        Quantidade: 10,
        Nome: ' Kit 10 ',
        Base: 'Toalha Leve',
        'SKU fora padrao': '',
      },
      {
        tema: '',
        tipo: '',
        sku_fora_padrao: 'PANOAT-Q03',
        nome: 'Kit 3 pano',
        Classificação: 'kit',
        custo: 3.5,
      },
    ])
    expect(linhas).toHaveLength(2)
    expect(linhas[0]).toMatchObject({
      linha: 2,
      tema: 'LIVRE',
      tipo: 'BLEVE',
      quantidade: '10',
      nome: 'Kit 10',
      base: 'Toalha Leve',
    })
    expect(linhas[1]).toMatchObject({
      linha: 3,
      sku_fora_padrao: 'PANOAT-Q03',
      classificacao: 'kit',
      custo: '3.5',
    })
  })

  it('preenche colunas ausentes com vazio e ignora linhas totalmente vazias', () => {
    const linhas = lerLinhasPlanilha([{ nome: 'A' }, { nome: '', tema: null }, { nome: 'B' }])
    expect(linhas.map((l) => l.linha)).toEqual([2, 4])
    for (const col of COLUNAS_IMPORTACAO) expect(typeof linhas[0][col]).toBe('string')
  })
})

describe('colunasFaltando', () => {
  it('aponta as colunas do modelo que não estão no cabeçalho', () => {
    expect(colunasFaltando(['Tema', 'Tipo', 'Nome'])).toEqual([
      'modelo',
      'quantidade',
      'sku_fora_padrao',
      'classificacao',
      'base',
      'custo',
      'curva',
      'apelidos',
    ])
    expect(colunasFaltando([...COLUNAS_IMPORTACAO])).toEqual([])
  })
})

describe('dividirEmLotes', () => {
  it('lotes de até 100', () => {
    const itens = Array.from({ length: 205 }, (_, i) => i)
    const lotes = dividirEmLotes(itens)
    expect(lotes.map((l) => l.length)).toEqual([100, 100, 5])
    expect(dividirEmLotes([])).toEqual([])
  })
})

describe('EXEMPLO_MODELO', () => {
  it('tem todas as colunas do modelo', () => {
    for (const ex of EXEMPLO_MODELO) expect(Object.keys(ex)).toEqual([...COLUNAS_IMPORTACAO])
  })
})
