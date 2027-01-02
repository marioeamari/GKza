import type { ProdutoBaseRecord } from '@/types/domain'

/** Item de `produtos_base` comprado pronto para revender (o resto é insumo). */
export function ehItemRevenda(
  b: Pick<ProdutoBaseRecord, 'tipo'> & { expand?: ProdutoBaseRecord['expand'] },
): boolean {
  // O tipo escolhido na tela manda; `tipo` é o campo antigo, usado quando não há vínculo.
  const codigo = b.expand?.tipo_ref?.codigo
  return codigo ? codigo === 'revenda' : b.tipo === 'revenda'
}
