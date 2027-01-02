import { describe, expect, it } from 'vitest'
import { conferirVinculos, listarVinculosFeitos, separarTexto } from './vinculosLista'

const produtos = [
  {
    id: 'leve',
    sku: 'LIVRE-BLEVE-Q01',
    nome: 'Leve',
    sku_por_canal: [{ canal: 'todos', sku_externo: 'B122, B197' }],
  },
  {
    id: 'pesada',
    sku: 'BTS-BPESA-M01',
    nome: 'Pesada',
    sku_por_canal: [{ canal: 'shopee', sku_externo: 'B50' }],
  },
  { id: 'pet', sku: 'PET-COMEDOURO-G', nome: 'Pet', sku_por_canal: null },
]
const um = (texto: string, destino = 'todos', padrao = '') =>
  conferirVinculos(texto, produtos, destino, padrao)[0]

describe('vínculo em lista', () => {
  it('lê as duas colunas do Excel, pula o cabeçalho e aceita espaço no código', () => {
    expect(
      separarTexto('SKU no canal\tSKU do GKza\nB171 - 1B-0R\tLIVRE-BLEVE-Q01\n\nB1, B2'),
    ).toEqual([
      { codigo: 'B171 - 1B-0R', sku: 'LIVRE-BLEVE-Q01' },
      { codigo: 'B1', sku: '' },
      { codigo: 'B2', sku: '' },
    ])
  })

  it('código novo fica pronto; sem SKU usa o produto escolhido', () => {
    expect(um('B125\tlivre-bleve-q01')).toMatchObject({ estado: 'pronto', produto: 'leve' })
    expect(um('B125', 'todos', 'pesada')).toMatchObject({ estado: 'pronto', produto: 'pesada' })
    expect(um('B125')).toMatchObject({ estado: 'problema', aviso: 'Falta o SKU do GKza.' })
  })

  it('aponta SKU inexistente, código de outro produto e SKU de outro produto', () => {
    expect(um('B9\tLIVRE-RPERS-Q20').aviso).toBe('O SKU LIVRE-RPERS-Q20 não existe no GKza.')
    expect(um('b122\tBTS-BPESA-M01').aviso).toBe('Já está vinculado a LIVRE-BLEVE-Q01.')
    expect(um('PET-COMEDOURO-G\tLIVRE-BLEVE-Q01').estado).toBe('problema')
  })

  it('vínculo de um canal não impede outro canal, mas impede "todos"', () => {
    expect(um('B50\tLIVRE-BLEVE-Q01', 'tiktok').estado).toBe('pronto')
    expect(um('B50\tLIVRE-BLEVE-Q01', 'todos').estado).toBe('problema')
  })

  it('já vinculado não volta a ser marcado; repetido entra uma vez; dois destinos é problema', () => {
    expect(um('B197\tLIVRE-BLEVE-Q01').estado).toBe('ja_vinculado')
    expect(
      conferirVinculos('B1\tLIVRE-BLEVE-Q01\nb1\tLIVRE-BLEVE-Q01', produtos, 'todos'),
    ).toHaveLength(1)
    expect(um('B1\tLIVRE-BLEVE-Q01\nB1\tBTS-BPESA-M01').estado).toBe('problema')
  })

  it('lista os vínculos feitos um por código', () => {
    expect(listarVinculosFeitos(produtos).map((v) => [v.codigo, v.sku, v.canal])).toEqual([
      ['B50', 'BTS-BPESA-M01', 'shopee'],
      ['B122', 'LIVRE-BLEVE-Q01', 'todos'],
      ['B197', 'LIVRE-BLEVE-Q01', 'todos'],
    ])
  })
})
