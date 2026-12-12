import { describe, expect, it } from 'vitest'
import {
  codigoTemaValido,
  codigoTipoValido,
  FILTRO_CODIGOS_SKU_VAZIO,
  filtroCodigosSkuAtivo,
  ORIGEM_FORA_PADRAO,
  passaFiltroCodigosSku,
  proximoNumeroModelo,
  SEM_VALOR,
} from './codigosSku'

// Códigos do SKU — ETAPA 5, fase 3 (filtros e cadastro). As travas e a regra do
// SKU são testadas no servidor (pocketbase/tests/sku-cadastros.test.ts).

const origemPorTipo = { tBpesa: 'catalogo', tRpers: 'personalizado', tBleve: 'fornecedor' }
const gta = { tema: 'temaGta', tipo_produto: 'tBpesa', curva: 'A' }
const livre = { tema: 'temaLivre', tipo_produto: 'tRpers', curva: '' }
const fora = { fora_padrao: true }

describe('passaFiltroCodigosSku', () => {
  it('sem filtro passa tudo', () => {
    for (const p of [gta, livre, fora])
      expect(passaFiltroCodigosSku(p, FILTRO_CODIGOS_SKU_VAZIO, origemPorTipo)).toBe(true)
  })

  it('filtra por tema, tipo e curva', () => {
    const f = { ...FILTRO_CODIGOS_SKU_VAZIO, tema: 'temaGta' }
    expect(passaFiltroCodigosSku(gta, f, origemPorTipo)).toBe(true)
    expect(passaFiltroCodigosSku(livre, f, origemPorTipo)).toBe(false)
    expect(
      passaFiltroCodigosSku(
        gta,
        { ...FILTRO_CODIGOS_SKU_VAZIO, tipoProduto: 'tRpers' },
        origemPorTipo,
      ),
    ).toBe(false)
    expect(
      passaFiltroCodigosSku(gta, { ...FILTRO_CODIGOS_SKU_VAZIO, curva: 'A' }, origemPorTipo),
    ).toBe(true)
    expect(
      passaFiltroCodigosSku(gta, { ...FILTRO_CODIGOS_SKU_VAZIO, curva: 'B' }, origemPorTipo),
    ).toBe(false)
  })

  it('"sem" encontra produtos sem o campo (ex.: sem curva, sem tema)', () => {
    expect(
      passaFiltroCodigosSku(
        livre,
        { ...FILTRO_CODIGOS_SKU_VAZIO, curva: SEM_VALOR },
        origemPorTipo,
      ),
    ).toBe(true)
    expect(
      passaFiltroCodigosSku(gta, { ...FILTRO_CODIGOS_SKU_VAZIO, curva: SEM_VALOR }, origemPorTipo),
    ).toBe(false)
    expect(
      passaFiltroCodigosSku(fora, { ...FILTRO_CODIGOS_SKU_VAZIO, tema: SEM_VALOR }, origemPorTipo),
    ).toBe(true)
  })

  it('origem vem do tipo; "fora do padrão" pega só os marcados', () => {
    expect(
      passaFiltroCodigosSku(
        gta,
        { ...FILTRO_CODIGOS_SKU_VAZIO, origem: 'catalogo' },
        origemPorTipo,
      ),
    ).toBe(true)
    expect(
      passaFiltroCodigosSku(
        livre,
        { ...FILTRO_CODIGOS_SKU_VAZIO, origem: 'catalogo' },
        origemPorTipo,
      ),
    ).toBe(false)
    expect(
      passaFiltroCodigosSku(
        fora,
        { ...FILTRO_CODIGOS_SKU_VAZIO, origem: 'catalogo' },
        origemPorTipo,
      ),
    ).toBe(false)
    expect(
      passaFiltroCodigosSku(
        fora,
        { ...FILTRO_CODIGOS_SKU_VAZIO, origem: ORIGEM_FORA_PADRAO },
        origemPorTipo,
      ),
    ).toBe(true)
    expect(
      passaFiltroCodigosSku(
        gta,
        { ...FILTRO_CODIGOS_SKU_VAZIO, origem: ORIGEM_FORA_PADRAO },
        origemPorTipo,
      ),
    ).toBe(false)
  })
})

describe('filtroCodigosSkuAtivo', () => {
  it('false só quando os quatro estão em "todos"', () => {
    expect(filtroCodigosSkuAtivo(FILTRO_CODIGOS_SKU_VAZIO)).toBe(false)
    expect(filtroCodigosSkuAtivo({ ...FILTRO_CODIGOS_SKU_VAZIO, curva: 'A' })).toBe(true)
  })
})

describe('proximoNumeroModelo', () => {
  it('primeiro número livre do tema, ignorando os outros temas', () => {
    const modelos = [
      { tema: 'a', numero: 1 },
      { tema: 'a', numero: 2 },
      { tema: 'a', numero: 4 },
      { tema: 'b', numero: 3 },
    ]
    expect(proximoNumeroModelo(modelos, 'a')).toBe(3)
    expect(proximoNumeroModelo(modelos, 'b')).toBe(1)
    expect(proximoNumeroModelo([], 'x')).toBe(1)
  })

  it('null quando os 99 estão usados', () => {
    const cheios = Array.from({ length: 99 }, (_, i) => ({ tema: 'a', numero: i + 1 }))
    expect(proximoNumeroModelo(cheios, 'a')).toBeNull()
  })
})

describe('validação dos códigos (igual ao banco)', () => {
  it('tema: 2 a 8 letras ou números', () => {
    expect(codigoTemaValido('gta')).toBe(true)
    expect(codigoTemaValido('PATCAN')).toBe(true)
    expect(codigoTemaValido('A')).toBe(false)
    expect(codigoTemaValido('COM ESPACO')).toBe(false)
    expect(codigoTemaValido('ABCDEFGHI')).toBe(false)
  })

  it('tipo: 4 ou 5 letras', () => {
    expect(codigoTipoValido('rquad')).toBe(true)
    expect(codigoTipoValido('BISA')).toBe(true)
    expect(codigoTipoValido('ABC')).toBe(false)
    expect(codigoTipoValido('AB12')).toBe(false)
  })
})
