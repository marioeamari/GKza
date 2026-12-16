import { describe, expect, it } from 'vitest'

import {
  camposEstabelecimento,
  LIMITE_ESTABELECIMENTOS_RECENTES,
  LIMITE_SUGESTOES_DESCRICAO,
  limparNomeEstabelecimento,
  montarEstabelecimentosRecentes,
  montarSugestoesDescricao,
  TAMANHO_MAXIMO_ESTABELECIMENTO,
} from './despesaRapida'

describe('camposEstabelecimento (regressão: envio recusado com estabelecimento)', () => {
  it('nunca manda o campo fornecedor (relação com fornecedores), só o nome em texto', () => {
    const campos = camposEstabelecimento('  Padaria   Pão Quente ')
    expect(campos).toEqual({ fornecedor_nome: 'Padaria Pão Quente' })
    expect('fornecedor' in campos).toBe(false)
  })

  it('sem estabelecimento manda null', () => {
    expect(camposEstabelecimento('')).toEqual({ fornecedor_nome: null })
    expect(camposEstabelecimento('   ')).toEqual({ fornecedor_nome: null })
    expect(camposEstabelecimento(undefined)).toEqual({ fornecedor_nome: null })
  })

  it('corta nomes longos demais', () => {
    expect(limparNomeEstabelecimento('x'.repeat(500))).toHaveLength(TAMANHO_MAXIMO_ESTABELECIMENTO)
  })
})

describe('montarEstabelecimentosRecentes', () => {
  it('aparelho primeiro, depois servidor, sem repetir (maiúsculas e espaços ignorados)', () => {
    const lista = montarEstabelecimentosRecentes(
      [
        { fornecedor_nome: 'Atacadão' },
        { fornecedor_nome: 'posto  shell' },
        { fornecedor_nome: '' },
        { fornecedor_nome: null },
        { fornecedor_nome: 'Farmácia' },
      ],
      ['Posto Shell', 'Padaria'],
    )
    expect(lista).toEqual(['Posto Shell', 'Padaria', 'Atacadão', 'Farmácia'])
  })

  it('no máximo 10', () => {
    const servidor = Array.from({ length: 30 }, (_, i) => ({
      fornecedor_nome: `Loja ${i}`,
    }))
    const lista = montarEstabelecimentosRecentes(servidor, [])
    expect(lista).toHaveLength(LIMITE_ESTABELECIMENTOS_RECENTES)
    expect(lista[0]).toBe('Loja 0')
    expect(lista[9]).toBe('Loja 9')
  })

  it('celular novo (nada no aparelho) usa o histórico do servidor', () => {
    expect(montarEstabelecimentosRecentes([{ fornecedor_nome: 'Mercado' }], [])).toEqual([
      'Mercado',
    ])
  })
})

describe('montarSugestoesDescricao', () => {
  it('mostra até 12 (antes eram 4)', () => {
    const pendentes = Array.from({ length: 20 }, (_, i) => ({
      descricao: `Item ${i}`,
    }))
    const lista = montarSugestoesDescricao([], pendentes)
    expect(LIMITE_SUGESTOES_DESCRICAO).toBe(12)
    expect(lista).toHaveLength(12)
  })

  it('mais usadas primeiro; empate fica com a mais recente; junta grafias iguais', () => {
    const lista = montarSugestoesDescricao(
      [{ descricao: 'Água' }, { descricao: 'Carne' }],
      [
        { descricao: 'Sorvete' },
        { descricao: 'carne' },
        { descricao: ' Água ' },
        { descricao: '' },
      ],
    )
    expect(lista).toEqual(['carne', 'Água', 'Sorvete'])
  })
})
