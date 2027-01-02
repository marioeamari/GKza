import { expect, it } from 'vitest'
import { ehItemRevenda } from './itensRevenda'

it('separa o que se compra para revender do que é insumo', () => {
  const comTipo = (codigo: string, tipo: any = 'outro') =>
    ehItemRevenda({ tipo, expand: { tipo_ref: { codigo } } as any })
  expect(ehItemRevenda({ tipo: 'revenda' })).toBe(true)
  expect(ehItemRevenda({ tipo: 'insumo' })).toBe(false)
  expect(comTipo('revenda')).toBe(true)
  // o tipo escolhido na tela vale mais que o campo antigo
  expect(comTipo('corte_laser', 'revenda')).toBe(false)
})
