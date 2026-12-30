import type { Role } from '@/types/domain'

export type Action =
  | 'writeFinance'
  | 'deleteFinance'
  | 'writeRegistry'
  | 'writeMarketplace'
  | 'manageUsers'

export function can(role: Role | undefined, action: Action) {
  if (role === 'admin') return true
  if (action === 'manageUsers') return false
  if (action === 'deleteFinance' || action === 'writeRegistry') return role === 'gestor'
  if (action === 'writeFinance' || action === 'writeMarketplace')
    return role === 'gestor' || role === 'financeiro'
  return false
}

export const ROTA_ORCAMENTOS = '/precificacao/orcamentos'

/** Perfil que só faz orçamentos. O bloqueio de verdade está no servidor (migration 0164). */
export const soOrcamentos = (role?: string) => role === 'orcamentos'

export function rotaPermitida(role: string | undefined, caminho: string) {
  if (!soOrcamentos(role)) return true
  return caminho === ROTA_ORCAMENTOS || caminho.startsWith(`${ROTA_ORCAMENTOS}/`)
}
