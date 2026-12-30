import pb from '@/lib/pocketbase/client'
import {
  calcularCustoLaser,
  normalizarConfigLaser,
  type ConfigLaser,
  type DadosLaser,
} from '@/lib/laser/calculoLaser'

interface RegistroConfig {
  id: string
  valores: unknown
}
interface RegistroItemLaser {
  id: string
  item: string
  dados: DadosLaser
  custo_unitario: number
}

const CHAVE = 'padrao'

export const laserService = {
  async getConfig(): Promise<ConfigLaser> {
    const r = await pb.collection('laser_config').getList<RegistroConfig>(1, 1, {
      filter: pb.filter('chave = {:c}', { c: CHAVE }),
    })
    return normalizarConfigLaser(r.items[0]?.valores)
  },

  async salvarConfig(valores: ConfigLaser): Promise<ConfigLaser> {
    const limpa = normalizarConfigLaser(valores)
    const r = await pb.collection('laser_config').getList<RegistroConfig>(1, 1, {
      filter: pb.filter('chave = {:c}', { c: CHAVE }),
      fields: 'id',
    })
    const col = pb.collection('laser_config')
    if (r.items[0]) await col.update(r.items[0].id, { valores: limpa })
    else await col.create({ chave: CHAVE, valores: limpa })
    return limpa
  },

  /** Dados do laser de um orçamento, por id do item. */
  async listarPorOrcamento(orcamentoId: string): Promise<Record<string, RegistroItemLaser>> {
    const lista = await pb.collection('orcamento_itens_laser').getFullList<RegistroItemLaser>({
      filter: pb.filter('item.orcamento = {:o}', { o: orcamentoId }),
    })
    return Object.fromEntries((lista || []).map((r) => [r.item, r]))
  },

  async salvarItem(itemId: string, dados: DadosLaser, quantidade: number): Promise<void> {
    const col = pb.collection('orcamento_itens_laser')
    const corpo = {
      item: itemId,
      dados,
      custo_unitario: calcularCustoLaser(dados, quantidade).unitario,
    }
    const r = await col.getList<RegistroItemLaser>(1, 1, {
      filter: pb.filter('item = {:i}', { i: itemId }),
      fields: 'id',
    })
    if (r.items[0]) await col.update(r.items[0].id, corpo)
    else await col.create(corpo)
  },
}
