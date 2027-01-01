import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

import pb from '@/lib/pocketbase/client'
import { despesasService } from '@/services/despesas'

import { telegramPendentesService, type TriagemDespesaInput } from './telegramPendentes'

vi.mock('@/lib/pocketbase/client', () => ({ default: { collection: vi.fn() } }))

// Sicred: conta do dia a dia que também é cartão (fecha 28, vence 13)
const contaSicred = {
  id: 'c_sicred',
  nome: 'Sicred',
  tipo: 'bancaria',
  tipos_pagamento: ['pix', 'debito', 'credito'],
  dia_fechamento: 28,
  dia_vencimento: 13,
  ativa: true,
}

type Registro = Record<string, unknown>
type Colecao = {
  getOne: Mock<(id: string) => Promise<Registro>>
  create: Mock<(d: Registro) => Promise<Registro>>
  update: Mock<(id: string, d: Registro) => Promise<Registro>>
  delete: Mock<(id: string) => Promise<boolean>>
}

let colecoes: Record<string, Colecao>

function colecao(nome: string): Colecao {
  if (!colecoes[nome]) {
    colecoes[nome] = {
      getOne: vi.fn(async () => contaSicred as Registro),
      create: vi.fn(async (d: Registro) => ({ id: `${nome}_1`, ...d })),
      update: vi.fn(async (id: string, d: Registro) => ({ id, ...d })),
      delete: vi.fn(async () => true),
    }
  }
  return colecoes[nome]
}

function entrada(extra: Partial<TriagemDespesaInput> = {}): TriagemDespesaInput {
  return {
    descricao: 'Sorvete',
    fornecedor: 'Frutidelis',
    categoria: 'cat_alimentacao',
    tag: 'tag_casa',
    secao: 'contas_mensais_pix_boleto',
    regra_repeticao: 'avulso',
    tipo_valor: 'fixo',
    modalidade_parcelamento: 'a_vista',
    titular_tipo: 'cpf',
    titular_pessoa: 'p_mario',
    data_inicio: '2026-12-31',
    valor_estimado: 58.27,
    conta_padrao: 'c_sicred',
    metodo_pagamento: 'm_pix',
    ...extra,
  }
}

describe('triarComoDespesa — pagamento único (Triagem só despesa, 01/01/2027)', () => {
  beforeEach(() => {
    colecoes = {}
    vi.mocked(pb.collection).mockImplementation(((nome: string) => colecao(nome)) as never)
    vi.spyOn(despesasService, 'saveCompromisso').mockImplementation((async (d: Registro) =>
      colecao('despesas_compromisso').create(d)) as never)
  })

  it('grava o Destino (Casa) no compromisso', async () => {
    await telegramPendentesService.triarComoDespesa('pend_1', entrada())
    const compromisso = colecao('despesas_compromisso').create.mock.calls[0][0]
    expect(compromisso.tag).toBe('tag_casa')
    expect(compromisso.titular_pessoa).toBe('p_mario')
    expect(colecao('telegram_registros_pendentes').update).toHaveBeenCalledWith(
      'pend_1',
      expect.objectContaining({ status: 'aprovado' }),
    )
  })

  it('regressão: Pix na Sicred (conta que também é cartão) não vai para a fatura', async () => {
    await telegramPendentesService.triarComoDespesa('pend_1', entrada())
    expect(colecao('lancamentos').create.mock.calls[0][0].status).toBe('pago')
    expect(colecao('despesas_compromisso').create.mock.calls[0][0].secao).toBe(
      'contas_mensais_pix_boleto',
    )
  })

  it('crédito na mesma conta continua indo para a fatura (lançamento pendente)', async () => {
    await telegramPendentesService.triarComoDespesa(
      'pend_1',
      entrada({ secao: 'cartoes_credito', metodo_pagamento: 'm_credito' }),
    )
    expect(colecao('lancamentos').create.mock.calls[0][0].status).toBe('pendente')
  })

  it('regressão: servidor recusa o lançamento → desfaz o compromisso e não aprova a triagem', async () => {
    colecao('lancamentos').create.mockRejectedValueOnce(new Error('categoria obrigatória'))
    await expect(telegramPendentesService.triarComoDespesa('pend_1', entrada())).rejects.toThrow(
      'categoria obrigatória',
    )
    expect(colecao('despesas_compromisso').delete).toHaveBeenCalledWith('despesas_compromisso_1')
    expect(colecao('telegram_registros_pendentes').update).not.toHaveBeenCalled()
  })

  it('servidor recusa a ocorrência → desfaz lançamento e compromisso', async () => {
    colecao('despesas_ocorrencias').create.mockRejectedValueOnce(new Error('falhou'))
    await expect(telegramPendentesService.triarComoDespesa('pend_1', entrada())).rejects.toThrow()
    expect(colecao('lancamentos').delete).toHaveBeenCalledWith('lancamentos_1')
    expect(colecao('despesas_compromisso').delete).toHaveBeenCalledWith('despesas_compromisso_1')
  })
})
