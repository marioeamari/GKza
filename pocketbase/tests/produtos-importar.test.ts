// Testes de servidor — importação de produtos por planilha (ETAPA 5, fase 2,
// rota POST /backend/v1/produtos/importar em pocketbase/hooks/produtos_importar.js).
// PocketBase real; credenciais FALSAS por env — nenhum segredo.
//
// Códigos próprios deste arquivo (prefixo IMP) para não colidir com os outros
// testes que rodam no mesmo servidor.

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { subirServidorTeste, type ServidorTeste } from './setup'

let servidor: ServidorTeste
let tokenGestor: string
let tokenFinanceiro: string

async function api(
  caminho: string,
  opcoes: { metodo?: string; corpo?: unknown; headers?: Record<string, string> } = {},
): Promise<{ status: number; json: any }> {
  const r = await fetch(`${servidor.baseUrl}${caminho}`, {
    method: opcoes.metodo || 'GET',
    headers: { 'Content-Type': 'application/json', ...(opcoes.headers || {}) },
    body: opcoes.corpo === undefined ? undefined : JSON.stringify(opcoes.corpo),
  })
  let json: any = null
  try {
    json = await r.json()
  } catch {
    json = null
  }
  return { status: r.status, json }
}

async function criarAuthUser(email: string, senha: string, role: string): Promise<string> {
  const r = await api('/api/collections/users/records', {
    metodo: 'POST',
    headers: { Authorization: servidor.superToken },
    corpo: { email, password: senha, passwordConfirm: senha, role },
  })
  expect(r.status).toBe(200)
  const login = await api('/api/collections/users/auth-with-password', {
    metodo: 'POST',
    corpo: { identity: email, password: senha },
  })
  expect(login.status).toBe(200)
  return login.json.token as string
}

async function criarOk(colecao: string, corpo: Record<string, unknown>): Promise<any> {
  const r = await api(`/api/collections/${colecao}/records`, {
    metodo: 'POST',
    headers: { Authorization: servidor.superToken },
    corpo,
  })
  expect(r.status, JSON.stringify(r.json)).toBe(200)
  return r.json
}

async function listar(colecao: string, filtro: string): Promise<any[]> {
  const r = await api(
    `/api/collections/${colecao}/records?perPage=200&filter=${encodeURIComponent(filtro)}`,
    { headers: { Authorization: servidor.superToken } },
  )
  expect(r.status).toBe(200)
  return r.json.items
}

async function garantirLivre(): Promise<string> {
  const itens = await listar('prod_temas', "codigo='LIVRE'")
  if (itens.length) return itens[0].id
  return (await criarOk('prod_temas', { codigo: 'LIVRE', nome: 'Genérico sem tema', ativo: true })).id
}

async function garantirQuantidade(numero: number): Promise<void> {
  const itens = await listar('prod_quantidades', `numero=${numero}`)
  if (itens.length) return
  await criarOk('prod_quantidades', { numero, ativo: true })
}

function importar(linhas: unknown[], token: string, simular = false) {
  return api('/backend/v1/produtos/importar', {
    metodo: 'POST',
    headers: { Authorization: token },
    corpo: { linhas, simular },
  })
}

let baseLeve: any
let basePequena: any

beforeAll(async () => {
  servidor = await subirServidorTeste()
  tokenGestor = await criarAuthUser('gestor-imp@teste.invalid', 'senha-falsa-gestor-imp-123', 'gestor')
  tokenFinanceiro = await criarAuthUser('fin-imp@teste.invalid', 'senha-falsa-fin-imp-123', 'financeiro')
  await garantirLivre()
  for (const n of [1, 10, 12]) await garantirQuantidade(n)
  await criarOk('prod_tipos', {
    codigo: 'IMBLV',
    nome: 'Banho leve (teste importação)',
    peca: 'banho',
    origem: 'fornecedor',
    tem_modelo: true,
    ativo: true,
  })
  await criarOk('prod_tipos', {
    codigo: 'IMRPS',
    nome: 'Rosto personalizado (teste importação)',
    peca: 'rosto',
    origem: 'personalizado',
    tem_modelo: false,
    ativo: true,
  })
  const tema = await criarOk('prod_temas', { codigo: 'IMPGTA', nome: 'GTA (importação)', ativo: true })
  await criarOk('prod_modelos', { tema: tema.id, numero: 3, nome: 'Arte 3', ativo: true })
  const fornecedor = await criarOk('fornecedores', {
    razao_social: 'Fornecedor Importação Teste',
    nome_fantasia: 'Forn Imp',
  })
  baseLeve = await criarOk('produtos_base', {
    nome: 'Toalha Leve Importação',
    tipo: 'revenda',
    fornecedor: fornecedor.id,
    custo_unitario: 10.4,
  })
  basePequena = await criarOk('produtos_base', {
    nome: 'Toalha Pequena Importação',
    tipo: 'revenda',
    fornecedor: fornecedor.id,
    custo_unitario: 2,
  })
}, 120000)

afterAll(() => {
  servidor?.parar()
})

describe('POST /backend/v1/produtos/importar — acesso (ETAPA 5)', () => {
  it('visitante 401; financeiro 403; 101 linhas 400; lista vazia 400', async () => {
    const visitante = await api('/backend/v1/produtos/importar', { metodo: 'POST', corpo: { linhas: [{}] } })
    expect(visitante.status).toBe(401)
    expect((await importar([{ nome: 'x' }], tokenFinanceiro)).status).toBe(403)
    const muitas = Array.from({ length: 101 }, (_, i) => ({ linha: i + 2, nome: `x${i}` }))
    expect((await importar(muitas, tokenGestor)).status).toBe(400)
    expect((await importar([], tokenGestor)).status).toBe(400)
  })
})

describe('POST /backend/v1/produtos/importar — gravação (ETAPA 5)', () => {
  it('unidade LIVRE: cria produtos + espelho com origem_id, base, custo da base e apelido', async () => {
    const r = await importar(
      [
        {
          linha: 2,
          tema: 'livre',
          tipo: 'IMBLV',
          quantidade: 1,
          nome: 'Toalha Leve de Praia',
          base: 'toalha leve importação',
          apelidos: 'BLeve-imp; bleve-imp ;',
        },
      ],
      tokenGestor,
    )
    expect(r.status, JSON.stringify(r.json)).toBe(200)
    expect(r.json.skus).toEqual(['LIVRE-IMBLV-Q01'])

    const [prec] = await listar('prec_produtos', "sku='LIVRE-IMBLV-Q01'")
    expect(prec.tipo).toBe('revenda')
    expect(prec.qtd_por_kit).toBe(1)
    expect(prec.base_origem).toBe(baseLeve.id)
    expect(prec.custo_aquisicao_unitario).toBe(10.4)
    expect(prec.sku_por_canal).toEqual([{ canal: 'todos', sku_externo: 'BLeve-imp' }])
    expect(prec.origem_id).toBeTruthy()
    expect(prec.fornecedor).toBe(baseLeve.fornecedor)
    const [prod] = await listar('produtos', `id='${prec.origem_id}'`)
    expect(prod.sku).toBe('LIVRE-IMBLV-Q01')
    expect(prod.classificacao).toBe('revenda')
    expect(prod.base_origem).toBe(baseLeve.id)
  })

  it('kit LIVRE: prec_produtos tipo kit + prec_kits com o item de base', async () => {
    const r = await importar(
      [
        {
          linha: 3,
          tema: 'LIVRE',
          tipo: 'IMRPS',
          quantidade: 10,
          nome: 'Kit 10 Toalha de Rosto Personalizada',
          base: 'Toalha Pequena Importação',
          apelidos: 'KIT-10-Pequena-imp;KIT-10-R-Personalizado-imp',
        },
      ],
      tokenGestor,
    )
    expect(r.status, JSON.stringify(r.json)).toBe(200)
    const [prec] = await listar('prec_produtos', "sku='LIVRE-IMRPS-Q10'")
    expect(prec.tipo).toBe('kit')
    expect(prec.qtd_por_kit).toBe(10)
    expect(prec.origem_id).toBe('')
    expect(prec.sku_por_canal).toHaveLength(2)
    const [kit] = await listar('prec_kits', `produto_pai='${prec.id}'`)
    expect(kit.itens).toEqual([
      { produto_id: basePequena.id, nome: 'Toalha Pequena Importação', qtd_efetiva: 10, custo_unitario: 2 },
    ])
  })

  it('produto com tema e modelo; fora do padrão com fabricação própria sem base', async () => {
    const r = await importar(
      [
        { linha: 4, tema: 'IMPGTA', tipo: 'IMBLV', modelo: 3, nome: 'GTA leve 3', base: 'Toalha Leve Importação', curva: 'a' },
        { linha: 5, sku_fora_padrao: 'imp-pet-comedouro', nome: 'Comedouro', classificacao: 'fabricacao_propria', custo: '3,5' },
        { linha: 6, sku_fora_padrao: 'IMPPANO-Q03', quantidade: 3, nome: 'Kit 3 pano', base: 'Toalha Pequena Importação' },
      ],
      tokenGestor,
    )
    expect(r.status, JSON.stringify(r.json)).toBe(200)
    expect(r.json.skus).toEqual(['IMPGTA-IMBLV-M03', 'IMP-PET-COMEDOURO', 'IMPPANO-Q03'])
    const [gta] = await listar('prec_produtos', "sku='IMPGTA-IMBLV-M03'")
    expect(gta.modelo_num).toBe(3)
    expect(gta.curva).toBe('A')
    const [pet] = await listar('prec_produtos', "sku='IMP-PET-COMEDOURO'")
    expect(pet.fora_padrao).toBe(true)
    expect(pet.tipo).toBe('fabricacao_propria')
    expect(pet.custo_aquisicao_unitario).toBe(3.5)
    const [pano] = await listar('prec_produtos', "sku='IMPPANO-Q03'")
    expect(pano.tipo).toBe('kit')
    expect(pano.fora_padrao).toBe(true)
  })

  it('uma linha com erro no meio do lote: nada é gravado e a resposta aponta a linha', async () => {
    const r = await importar(
      [
        { linha: 10, tema: 'LIVRE', tipo: 'IMRPS', quantidade: 12, nome: 'Kit 12', base: 'Toalha Pequena Importação' },
        { linha: 11, tema: 'LIVRE', tipo: 'IMBLV', quantidade: 10, nome: 'Kit 10 leve', base: 'Base que não existe' },
      ],
      tokenGestor,
    )
    expect(r.status).toBe(400)
    expect(r.json.linhas[0].erro).toBe('')
    expect(r.json.linhas[1].linha).toBe(11)
    expect(r.json.linhas[1].erro).toMatch(/Base que não existe/)
    expect(await listar('prec_produtos', "sku='LIVRE-IMRPS-Q12'")).toHaveLength(0)
  })

  it('tema inexistente → erro na linha e nenhum tema é criado', async () => {
    const r = await importar([{ linha: 2, tema: 'NAOEXISTE', tipo: 'IMBLV', modelo: 1, nome: 'x', base: 'Toalha Leve Importação' }], tokenGestor)
    expect(r.status).toBe(400)
    expect(r.json.linhas[0].erro).toMatch(/tema NAOEXISTE não está cadastrado/)
    expect(await listar('prod_temas', "codigo='NAOEXISTE'")).toHaveLength(0)
  })

  it('erros de regra: modelo inexistente, LIVRE com modelo, quantidade não cadastrada, SKU repetido', async () => {
    const r = await importar(
      [
        { linha: 2, tema: 'IMPGTA', tipo: 'IMBLV', modelo: 9, nome: 'a', base: 'Toalha Leve Importação' },
        { linha: 3, tema: 'LIVRE', tipo: 'IMBLV', modelo: 2, nome: 'b', base: 'Toalha Leve Importação' },
        { linha: 4, tema: 'LIVRE', tipo: 'IMBLV', quantidade: 7, nome: 'c', base: 'Toalha Leve Importação' },
        { linha: 5, tema: 'LIVRE', tipo: 'IMBLV', quantidade: 1, nome: 'd', base: 'Toalha Leve Importação' },
        { linha: 6, sku_fora_padrao: 'IMP-DUP', nome: 'e', base: 'Toalha Leve Importação' },
        { linha: 7, sku_fora_padrao: 'imp-dup', nome: 'f', base: 'Toalha Leve Importação' },
        { linha: 8, sku_fora_padrao: 'com espaco', nome: 'g', base: 'Toalha Leve Importação' },
      ],
      tokenGestor,
    )
    expect(r.status).toBe(400)
    const erros = r.json.linhas.map((l: any) => l.erro)
    expect(erros[0]).toMatch(/modelo 09 não está cadastrado/)
    expect(erros[1]).toMatch(/LIVRE não tem modelo/)
    expect(erros[2]).toMatch(/quantidade 7 não está cadastrada/)
    expect(erros[3]).toMatch(/Já existe um produto com o SKU LIVRE-IMBLV-Q01/)
    expect(erros[4]).toBe('')
    expect(erros[5]).toMatch(/repetido na planilha \(linha 6\)/)
    expect(erros[6]).toMatch(/sem espaço/)
  })

  it('simular: devolve os SKUs e os erros sem gravar nada', async () => {
    const r = await importar(
      [
        { linha: 2, tema: 'LIVRE', tipo: 'IMRPS', quantidade: 12, nome: 'Kit 12 rosto', base: 'Toalha Pequena Importação' },
        { linha: 3, tema: 'LIVRE', tipo: 'IMRPS', quantidade: 1, nome: 'Rosto unidade' },
      ],
      tokenGestor,
      true,
    )
    expect(r.status).toBe(200)
    expect(r.json.ok).toBe(false)
    expect(r.json.linhas[0]).toMatchObject({ linha: 2, sku: 'LIVRE-IMRPS-Q12', forma: 'kit', erro: '' })
    expect(r.json.linhas[1].erro).toMatch(/item de base/)
    expect(await listar('prec_produtos', "sku='LIVRE-IMRPS-Q12'")).toHaveLength(0)
  })
})
