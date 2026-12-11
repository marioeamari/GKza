import { describe, it, expect, vi, beforeEach } from 'vitest'
import pb from '@/lib/pocketbase/client'
import { funcionariosService } from './funcionarios'

vi.mock('@/lib/pocketbase/client', async () => {
  // O serviço monta filtros com pb.filter (parâmetros escapados); o mock usa a
  // implementação real do SDK para o filtro e mantém collection simulada.
  const { default: PocketBase } = await vi.importActual<typeof import('pocketbase')>('pocketbase')
  return {
    default: {
      collection: vi.fn(),
      filter: (raw: string, params?: Record<string, unknown>) =>
        PocketBase.prototype.filter.call({}, raw, params),
    },
  }
})

/**
 * REGRA VIGENTE (ponto eletrônico):
 * Batida de ponto só é válida a partir do escaneamento do QR Code da estação
 * (origem 'estacao_qr'). Origem 'fora_do_local' é RECUSADA pelo serviço em
 * registrarEntrada / registrarSaida / registrarPausa / retomarPausa.
 * Lançamento manual do administrador (origem 'admin') permanece permitido.
 */

describe('funcionariosService - bloqueio de batida fora da estação QR', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  const montarCollection = () => {
    const pontosCollection = {
      getFullList: vi.fn().mockResolvedValue([]),
      create: vi.fn().mockResolvedValue({
        id: 'p1',
        funcionario: 'f1',
        data: '2026-01-01 00:00:00.000Z',
        entrada: '08:00',
        pausas: [],
        origem: 'estacao_qr',
      }),
      update: vi.fn().mockResolvedValue({
        id: 'p1',
        funcionario: 'f1',
        data: '2026-01-01 00:00:00.000Z',
        entrada: '08:00',
        pausas: [],
        origem: 'estacao_qr',
      }),
    }
    vi.mocked(pb.collection).mockImplementation(((name: string) =>
      name === 'funcionarios_pontos' ? pontosCollection : {}) as any)
    return pontosCollection
  }

  it('RECUSA registrarEntrada com origem fora_do_local (bloqueio no serviço)', async () => {
    const collection = montarCollection()

    await expect(
      funcionariosService.registrarEntrada({
        funcionarioId: 'f1',
        hora: '08:00',
        origem: 'fora_do_local',
      }),
    ).rejects.toThrow('Escaneie o QR Code da estação')

    expect(collection.create).not.toHaveBeenCalled()
  })

  it('PERMITE registrarEntrada com origem estacao_qr (batida via QR)', async () => {
    const collection = montarCollection()

    const ponto = await funcionariosService.registrarEntrada({
      funcionarioId: 'f1',
      hora: '08:00',
      origem: 'estacao_qr',
      estacao: 'Loja',
    })

    expect(collection.create).toHaveBeenCalled()
    expect(ponto.entrada).toBe('08:00')
  })

  it('PERMITE registrarEntrada com origem admin (lançamento manual do administrador)', async () => {
    const collection = montarCollection()

    const ponto = await funcionariosService.registrarEntrada({
      funcionarioId: 'f1',
      data: '2026-01-05',
      hora: '08:00',
      origem: 'admin',
      editadoPor: 'Admin',
    })

    expect(collection.create).toHaveBeenCalled()
    expect(ponto.entrada).toBe('08:00')
  })

  it('RECUSA registrarSaida em ponto com origem fora_do_local', async () => {
    const collection = montarCollection()

    await expect(
      funcionariosService.registrarSaida('p1', '17:00', 'fora_do_local'),
    ).rejects.toThrow('Escaneie o QR Code da estação')

    expect(collection.update).not.toHaveBeenCalled()
  })

  it('PERMITE registrarSaida em ponto com origem estacao_qr', async () => {
    const collection = montarCollection()

    await expect(
      funcionariosService.registrarSaida('p1', '17:00', 'estacao_qr'),
    ).resolves.toBeTruthy()
    expect(collection.update).toHaveBeenCalled()
  })

  it('RECUSA registrarPausa em ponto com origem fora_do_local e PERMITE em estacao_qr', async () => {
    const collection = montarCollection()

    await expect(
      funcionariosService.registrarPausa('p1', [], '12:00', 'fora_do_local'),
    ).rejects.toThrow('Escaneie o QR Code da estação')
    expect(collection.update).not.toHaveBeenCalled()

    await expect(
      funcionariosService.registrarPausa('p1', [], '12:00', 'estacao_qr'),
    ).resolves.toBeTruthy()
    expect(collection.update).toHaveBeenCalled()
  })

  it('RECUSA retomarPausa em ponto com origem fora_do_local e PERMITE em estacao_qr', async () => {
    const collection = montarCollection()

    await expect(
      funcionariosService.retomarPausa('p1', [{ inicio: '12:00' }], '13:00', 'fora_do_local'),
    ).rejects.toThrow('Escaneie o QR Code da estação')
    expect(collection.update).not.toHaveBeenCalled()

    await expect(
      funcionariosService.retomarPausa('p1', [{ inicio: '12:00' }], '13:00', 'estacao_qr'),
    ).resolves.toBeTruthy()
    expect(collection.update).toHaveBeenCalled()
  })

  it('recusa ponto SEM origem (legado sem rótulo) por segurança', async () => {
    montarCollection()

    await expect(
      funcionariosService.registrarEntrada({
        funcionarioId: 'f1',
        hora: '08:00',
        origem: undefined as any,
      }),
    ).rejects.toThrow('Escaneie o QR Code da estação')
  })

  // ATUALIZADO (Parte B, testes de regressão): o lançamento admin passou a
  // consultar os pontos do dia para bloquear duplicata idêntica (mesma entrada
  // e saída — clique duplo/retry), mantendo o retroativo com horário
  // diferente permitido. O teste antigo esperava que o admin NÃO consultasse
  // nada, o que não é mais o comportamento do serviço.
  it('origem admin consulta os pontos do dia apenas para bloquear duplicata idêntica (retroativo com horário diferente permitido)', async () => {
    const collection = montarCollection()
    collection.getFullList.mockResolvedValue([
      { id: 'p_antigo', data: '2026-01-01 12:00:00.000Z', entrada: '08:00' },
    ])

    await funcionariosService.registrarEntrada({
      funcionarioId: 'f1',
      data: '2026-01-01',
      hora: '07:00',
      origem: 'admin',
    })
    expect(collection.getFullList).toHaveBeenCalled()
    expect(collection.create).toHaveBeenCalledWith(expect.objectContaining({ entrada: '07:00' }))
  })

  it.todo(
    'BUG CONHECIDO: funcionários criados antes da v0.0.366 têm o PIN gravado com o hash calculado sobre o id vazio (hash de create incorreto) — a autenticação com o PIN informado falha até o PIN ser redefinido pelo administrador',
  )

  it('batida estacao_qr valida ponto já registrado no dia (anti-duplicidade mantida)', async () => {
    const collection = montarCollection()
    collection.getFullList.mockResolvedValue([
      { id: 'p_antigo', data: '2026-01-01 12:00:00.000Z', entrada: '08:00', saida: '17:00' },
    ])

    await expect(
      funcionariosService.registrarEntrada({
        funcionarioId: 'f1',
        data: '2026-01-01',
        hora: '08:00',
        origem: 'estacao_qr',
      }),
    ).rejects.toThrow()
  })

  it('lançamento admin NÃO grava duplicata idêntica (mesmo dia, mesma entrada e saída)', async () => {
    const collection = montarCollection()
    collection.getFullList.mockResolvedValue([
      {
        id: 'p_dia',
        funcionario: 'f1',
        data: '2026-01-05 12:00:00.000Z',
        entrada: '10:00',
        saida: '',
        origem: 'admin',
      },
    ])

    await expect(
      funcionariosService.registrarEntrada({
        funcionarioId: 'f1',
        data: '2026-01-05',
        hora: '10:00',
        saida: '',
        origem: 'admin',
      }),
    ).rejects.toThrow('Já existe um ponto idêntico')

    expect(collection.create).not.toHaveBeenCalled()
  })

  it('lançamento admin grava entrada e SAÍDA informadas no modal (não deixa ponto em aberto)', async () => {
    const collection = montarCollection()

    await funcionariosService.registrarEntrada({
      funcionarioId: 'f1',
      data: '2026-01-05',
      hora: '13:00',
      saida: '17:00',
      origem: 'admin',
      editadoPor: 'Mario Eduardo',
    })

    expect(collection.create).toHaveBeenCalledWith(
      expect.objectContaining({ entrada: '13:00', saida: '17:00' }),
    )
  })

  it('lançamento admin de horário DIFERENTE no mesmo dia é permitido (retroativo mantido)', async () => {
    const collection = montarCollection()
    collection.getFullList.mockResolvedValue([
      {
        id: 'p_dia',
        funcionario: 'f1',
        data: '2026-01-05 12:00:00.000Z',
        entrada: '10:00',
        saida: '16:00',
        origem: 'admin',
      },
    ])

    await expect(
      funcionariosService.registrarEntrada({
        funcionarioId: 'f1',
        data: '2026-01-05',
        hora: '13:00',
        saida: '17:00',
        origem: 'admin',
      }),
    ).resolves.toBeTruthy()
    expect(collection.create).toHaveBeenCalled()
  })
})
