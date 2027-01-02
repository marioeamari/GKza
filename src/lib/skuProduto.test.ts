import { describe, expect, it } from 'vitest'
import { montarSku, normalizarCodigo } from './skuProduto'

// Regra do SKU — ETAPA 5. A mesma regra vale no servidor
// (pocketbase/hooks/sku_produtos.js, testada em pocketbase/tests/produtos-sku.test.ts).

function sku(entrada: Parameters<typeof montarSku>[0]): string {
  const r = montarSku(entrada)
  if ('erro' in r) throw new Error(r.erro)
  return r.sku
}

function erro(entrada: Parameters<typeof montarSku>[0]): string {
  const r = montarSku(entrada)
  if ('sku' in r) throw new Error(`esperava erro, veio ${r.sku}`)
  return r.erro
}

describe('montarSku — produtos no padrão', () => {
  it('tipo com modelo, tema comum: TEMA-TIPO-Mnn', () => {
    expect(
      sku({ temaCodigo: 'PATCAN', tipoCodigo: 'RLEVE', tipoTemModelo: true, modeloNum: 1 }),
    ).toBe('PATCAN-RLEVE-M01')
    expect(sku({ temaCodigo: 'GTA', tipoCodigo: 'BPESA', tipoTemModelo: true, modeloNum: 7 })).toBe(
      'GTA-BPESA-M07',
    )
    expect(
      sku({ temaCodigo: 'GTA', tipoCodigo: 'BPESA', tipoTemModelo: true, modeloNum: 12 }),
    ).toBe('GTA-BPESA-M12')
  })

  it('tipo sem modelo, tema comum: TEMA-TIPO', () => {
    expect(sku({ temaCodigo: 'GTA', tipoCodigo: 'BPERS', tipoTemModelo: false })).toBe('GTA-BPERS')
  })

  it('tema LIVRE leva a quantidade com 2 dígitos e nunca o modelo', () => {
    expect(sku({ temaCodigo: 'LIVRE', tipoCodigo: 'BPERS', quantidade: 10 })).toBe(
      'LIVRE-BPERS-Q10',
    )
    expect(sku({ temaCodigo: 'LIVRE', tipoCodigo: 'RPERS', quantidade: 5 })).toBe('LIVRE-RPERS-Q05')
    expect(sku({ temaCodigo: 'LIVRE', tipoCodigo: 'BISA', quantidade: 12 })).toBe('LIVRE-BISA-Q12')
    // BLEVE tem modelo, mas no LIVRE o modelo não entra.
    expect(
      sku({ temaCodigo: 'LIVRE', tipoCodigo: 'BLEVE', tipoTemModelo: true, quantidade: 1 }),
    ).toBe('LIVRE-BLEVE-Q01')
  })

  it('LIVRE com quantidade vazia vale Q01', () => {
    expect(sku({ temaCodigo: 'LIVRE', tipoCodigo: 'BLEVE', tipoTemModelo: true })).toBe(
      'LIVRE-BLEVE-Q01',
    )
    expect(sku({ temaCodigo: 'LIVRE', tipoCodigo: 'BPERS', quantidade: null })).toBe(
      'LIVRE-BPERS-Q01',
    )
  })

  it('tema comum só leva quantidade quando é kit', () => {
    // Regra do Mario (02/01/2027); antes kit só existia no LIVRE.
    expect(sku({ temaCodigo: 'GTA', tipoCodigo: 'BPERS', quantidade: 1 })).toBe('GTA-BPERS')
    expect(sku({ temaCodigo: 'GTA', tipoCodigo: 'BPERS', quantidade: 10 })).toBe('GTA-BPERS-Q10')
    expect(
      sku({
        temaCodigo: 'FOLHA',
        tipoCodigo: 'ROSTO',
        tipoTemModelo: true,
        modeloNum: 1,
        quantidade: 5,
      }),
    ).toBe('FOLHA-ROSTO-M01-Q05')
    expect(erro({ temaCodigo: 'GTA', tipoCodigo: 'BPERS', quantidade: 100 })).toMatch(/1 a 99/)
  })

  it('tipo criado pelo usuário funciona igual (RQUAD)', () => {
    expect(sku({ temaCodigo: 'GTA', tipoCodigo: 'RQUAD', tipoTemModelo: true, modeloNum: 2 })).toBe(
      'GTA-RQUAD-M02',
    )
  })

  it('códigos em minúsculas e com acento são normalizados', () => {
    expect(sku({ temaCodigo: 'gta', tipoCodigo: 'bpesa', tipoTemModelo: true, modeloNum: 3 })).toBe(
      'GTA-BPESA-M03',
    )
  })

  it('erros: modelo faltando, modelo sobrando, tema ou tipo faltando', () => {
    expect(erro({ temaCodigo: 'GTA', tipoCodigo: 'BLEVE', tipoTemModelo: true })).toMatch(
      /exige o número do modelo/,
    )
    expect(
      erro({ temaCodigo: 'LIVRE', tipoCodigo: 'BLEVE', tipoTemModelo: true, modeloNum: 2 }),
    ).toMatch(/LIVRE não tem modelo/)
    expect(
      erro({ temaCodigo: 'GTA', tipoCodigo: 'BPERS', tipoTemModelo: false, modeloNum: 2 }),
    ).toMatch(/não usa modelo/)
    expect(erro({ tipoCodigo: 'BPERS' })).toMatch(/tema e o tipo/)
    expect(erro({ temaCodigo: 'GTA' })).toMatch(/tema e o tipo/)
    expect(
      erro({ temaCodigo: 'GTA', tipoCodigo: 'BLEVE', tipoTemModelo: true, modeloNum: 100 }),
    ).toMatch(/1 a 99/)
  })
})

describe('montarSku — fora do padrão', () => {
  it('normaliza maiúsculas e acentos', () => {
    expect(sku({ foraPadrao: true, skuDigitado: 'panoat-q03' })).toBe('PANOAT-Q03')
    expect(sku({ foraPadrao: true, skuDigitado: '  pet-comedouro-p ' })).toBe('PET-COMEDOURO-P')
    expect(sku({ foraPadrao: true, skuDigitado: 'fronha-lençol' })).toBe('FRONHA-LENCOL')
  })

  it('recusa espaço, hífen sobrando e caracteres especiais', () => {
    expect(erro({ foraPadrao: true, skuDigitado: 'pano atoalhado q03' })).toMatch(/sem espaço/)
    expect(erro({ foraPadrao: true, skuDigitado: 'PANOAT--Q03' })).toMatch(/inválido/)
    expect(erro({ foraPadrao: true, skuDigitado: '-PANOAT' })).toMatch(/inválido/)
    expect(erro({ foraPadrao: true, skuDigitado: 'B.EMC.C' })).toMatch(/inválido/)
    expect(erro({ foraPadrao: true, skuDigitado: '' })).toMatch(/inválido/)
  })

  it('não aceita tema, tipo nem modelo', () => {
    expect(erro({ foraPadrao: true, skuDigitado: 'X-1', temaCodigo: 'GTA' })).toMatch(
      /não tem tema/,
    )
  })
})

describe('normalizarCodigo', () => {
  it('maiúsculas, sem acento, sem espaços nas pontas', () => {
    expect(normalizarCodigo('  ação ')).toBe('ACAO')
    expect(normalizarCodigo(null)).toBe('')
  })
})
