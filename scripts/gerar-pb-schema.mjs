#!/usr/bin/env node
// Gera o retrato do esquema do PocketBase de TESTE
// (pocketbase/tests/pb_schema.json) a partir da fonte de verdade do projeto:
// o espelho do banco em src/lib/pocketbase/schema.json.
//
// Por que existe: o retrato anterior era escrito à mão, com campos
// parcialmente adivinhados. Este script converte o espelho para o formato do
// "Export collections" do PocketBase (regras list/view/create/update/delete,
// campos com hidden, índices) — exatamente o formato que o setup de teste
// (pocketbase/tests/setup.ts) importa via PUT /api/collections/import.
//
// Uso:
//   node scripts/gerar-pb-schema.mjs
//
// Segurança:
//   - Lê APENAS o arquivo local do espelho e escreve APENAS o retrato de
//     teste. Não toca no banco ao vivo, não faz rede, não usa credenciais.
//   - Campos sensíveis (pin, token_sessao, pin_tentativas, pin_bloqueio_ate
//     na coleção funcionarios; chave_aparelho_hash em funcionarios_estacoes)
//     são gravados com hidden: true. O script FALHA (exit 1) com mensagem
//     clara se algum dos campos obrigatórios estiver ausente ou com
//     hidden=false no espelho.
//
// Detalhes da conversão (espelho -> formato PocketBase):
//   - apiRules{list,view,create,update,delete} -> *Rule (null = só superusuário).
//   - selectValues -> values (+ maxSelect 1 quando ausente).
//   - relation com collectionRef (nome) -> collectionId (id da coleção no
//     próprio retrato; ids são gerados de forma determinística a partir do
//     nome, então regenerar o arquivo nunca muda os ids).
//   - Coleção users: sem id explícito (o importador casa pelo nome com a
//     coleção de sistema do PocketBase) e recebe os campos de sistema de auth
//     (email/password/tokenKey/verified) que o espelho não registra.
//   - Índices que citam colunas ausentes na lista de campos do espelho são
//     DESCARTADOS com aviso (o PocketBase recusaria a importação).

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const RAIZ = fileURLToPath(new URL('../', import.meta.url))
const CAMINHO_FONTE = join(RAIZ, 'src', 'lib', 'pocketbase', 'schema.json')
const CAMINHO_DESTINO = join(RAIZ, 'pocketbase', 'tests', 'pb_schema.json')
const CAMINHO_HOOKS = join(RAIZ, 'pocketbase', 'hooks')
const CAMINHO_TESTES = join(RAIZ, 'pocketbase', 'tests')

const COLECAO_FUNCIONARIOS = 'funcionarios'
// Campos sensíveis que PRECISAM existir na coleção funcionarios do espelho.
const CAMPOS_SENSIVEIS_FUNCIONARIOS = ['pin', 'token_sessao', 'pin_tentativas', 'pin_bloqueio_ate']
// Campos sensíveis que PRECISAM existir na coleção funcionarios_estacoes do
// espelho (migração 0157: chave do aparelho autorizado, hash sha256).
const COLECAO_ESTACOES = 'funcionarios_estacoes'
const CAMPOS_SENSIVEIS_ESTACOES = ['chave_aparelho_hash']
// Campos sensíveis procurados por NOME em todas as coleções ("onde existir").
// 'chave_hash' não existe no banco (o campo real é chave_aparelho_hash, na
// coleção certa acima) — mantido aqui só como defesa se algum dia surgir.
const CAMPOS_SENSIVEIS_GLOBAIS = ['chave_hash']
// Qualquer campo com um destes nomes sai com hidden: true no retrato,
// independentemente da coleção (defesa extra contra vazamento).
const NOMES_SEMPRE_OCULTOS = new Set([
  ...CAMPOS_SENSIVEIS_FUNCIONARIOS,
  ...CAMPOS_SENSIVEIS_GLOBAIS,
  'chave_aparelho_hash',
  'token_diario',
])

// Coleções exigidas pelas suítes em pocketbase/tests/ (funcionarios-regressao,
// ponto-regressao, produtos-excluir-regressao) e pelos hooks do repositório.
// O gerador também FALHA se alguma coleção citada em pocketbase/hooks
// ($app.findCollectionByNameOrId/findRecordById/...) ou em pocketbase/tests
// ficar de fora do retrato (função extrairColecoesDeTexto, abaixo).
const COLECOES_OBRIGATORIAS_TESTES = [
  'users',
  'funcionarios',
  'funcionarios_estacoes',
  'funcionarios_pontos',
  'telegram_sessions',
  'prec_produtos',
  'prec_precificacoes',
  'prec_kits',
  'prec_triagem_grupos',
  'prec_matriz_classificacoes',
  'prec_perfis_tributarios',
  'produtos',
  'produtos_base',
  'backup_remocoes',
  'orcamento_itens',
  'kit_pedidos',
]

// Campos de sistema de coleção auth que o espelho não registra, mas o
// PocketBase exige para login por e-mail/senha (padrão da coleção users).
const CAMPOS_AUTH_SISTEMA = [
  { name: 'email', type: 'email', system: true, required: true },
  { name: 'password', type: 'password', system: true, hidden: true, required: true, min: 8 },
  {
    name: 'tokenKey',
    type: 'text',
    system: true,
    hidden: true,
    required: true,
    min: 50,
    autogeneratePattern: '[a-zA-Z0-9]{50}',
  },
  { name: 'verified', type: 'bool', system: true },
]

// A coleção users é de sistema no PocketBase: o importador a casa pelo nome,
// então as relações apontam para o id canônico dela.
const ID_COLECAO_USERS = 'pbc_3142635823'

// ---------------------------------------------------------------------------
// Ids determinísticos (regenerar o retrato nunca deve mudar um id).
// ---------------------------------------------------------------------------

function misturaFnv(texto, sal) {
  let h = (0x811c9dc5 ^ Math.imul(sal + 1, 0x9e3779b9)) >>> 0
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(36)
}

function idDeterministico(seed, tamanho, usados) {
  for (let tentativa = 0; tentativa < 100; tentativa++) {
    let id = ''
    for (let rodada = 0; id.length < tamanho; rodada++) {
      id += misturaFnv(`${seed}#${tentativa}#${rodada}`, rodada)
    }
    id = id.slice(0, tamanho)
    if (!/[a-z]/.test(id[0])) id = 'a' + id.slice(1)
    if (!usados.has(id)) {
      usados.add(id)
      return id
    }
  }
  throw new Error(`Não foi possível gerar id único para "${seed}".`)
}

// ---------------------------------------------------------------------------
// Conversão de campos e coleções.
// ---------------------------------------------------------------------------

function colunasDoIndice(sql) {
  const m = /ON\s+`?"?[A-Za-z0-9_]+`?"?\s*\(([^)]*)\)/i.exec(sql)
  if (!m) return []
  return m[1]
    .split(',')
    .map((p) => p.trim().replace(/[`"]/g, '').split(/\s+/)[0].toLowerCase())
    .filter(Boolean)
}

const CHAVES_CAMPO_PRESERVADAS = [
  'system',
  'required',
  'hidden',
  'presentable',
  'primaryKey',
  'min',
  'max',
  'pattern',
  'autogeneratePattern',
  'onlyInt',
  'maxSelect',
  'maxSize',
  'mimeTypes',
  'cascadeDelete',
  'autodateTriggers',
]

function mapearCampo(campo, nomeColecao, idPorColecao, avisos) {
  const onde = `coleção '${nomeColecao}', campo '${campo.name}'`
  const saida = { name: campo.name, type: campo.type }
  for (const chave of CHAVES_CAMPO_PRESERVADAS) {
    if (campo[chave] !== undefined) saida[chave] = campo[chave]
  }

  switch (campo.type) {
    case 'select': {
      saida.values = campo.values ?? campo.selectValues ?? []
      if (saida.maxSelect === undefined) saida.maxSelect = 1
      break
    }
    case 'relation': {
      const ref = campo.collectionRef || campo.collectionName || campo.collectionId
      const idRef = ref ? idPorColecao[ref] : undefined
      if (!idRef) {
        avisos.push(
          `${onde}: relação aponta para '${ref || '(vazio)'}', que não está no espelho — ` +
            'o campo vai sem collectionId e a importação pode falhar.',
        )
      } else {
        saida.collectionId = idRef
      }
      if (saida.maxSelect === undefined) {
        saida.maxSelect = 1
        saida.minSelect = campo.required ? 1 : 0
      }
      break
    }
    case 'file': {
      if (saida.maxSelect === undefined) saida.maxSelect = 1
      break
    }
    default:
      break
  }

  // Campos sensíveis saem SEMPRE ocultos (critério de segurança do retrato).
  if (NOMES_SEMPRE_OCULTOS.has(campo.name)) saida.hidden = true
  return saida
}

function regrasDaColecao(colecao) {
  const r = colecao.apiRules || {}
  return {
    listRule: r.list !== undefined ? r.list : (colecao.listRule ?? null),
    viewRule: r.view !== undefined ? r.view : (colecao.viewRule ?? null),
    createRule: r.create !== undefined ? r.create : (colecao.createRule ?? null),
    updateRule: r.update !== undefined ? r.update : (colecao.updateRule ?? null),
    deleteRule: r.delete !== undefined ? r.delete : (colecao.deleteRule ?? null),
  }
}

function converterColecao(colecao, idPorColecao, usadosIdsCampo, avisos) {
  const nome = colecao.name
  const gerada = { name: nome, type: colecao.type || 'base', ...regrasDaColecao(colecao) }

  if (colecao.type === 'auth') {
    const nomesExistentes = new Set((colecao.fields || []).map((f) => f.name))
    gerada.fields = []
    for (const campoSistema of CAMPOS_AUTH_SISTEMA) {
      if (!nomesExistentes.has(campoSistema.name)) gerada.fields.push({ ...campoSistema })
    }
  } else {
    gerada.fields = []
  }

  const nomesCampos = new Set()
  for (const campo of colecao.fields || []) {
    gerada.fields.push(mapearCampo(campo, nome, idPorColecao, avisos))
    nomesCampos.add(String(campo.name).toLowerCase())
  }

  // ids de campo por último (determinísticos, únicos dentro da coleção).
  for (const campo of gerada.fields) {
    if (!campo.id && colecao.type !== 'auth') {
      campo.id = idDeterministico(`field:${nome}:${campo.name}`, 10, usadosIdsCampo)
    }
  }

  // Índices: manter só os que citam colunas presentes no espelho (o PocketBase
  // recusaria a importação de índice sobre coluna inexistente).
  const indices = []
  for (const sql of colecao.indexes || []) {
    const colunas = colunasDoIndice(String(sql))
    const ausentes = colunas.filter((c) => !nomesCampos.has(c))
    if (ausentes.length > 0) {
      avisos.push(
        `coleção '${nome}': índice descartado porque cita coluna(s) ausente(s) no ` +
          `espelho (${ausentes.join(', ')}): ${sql}`,
      )
      continue
    }
    indices.push(sql)
  }
  if (indices.length > 0) gerada.indexes = indices

  return gerada
}

// ---------------------------------------------------------------------------
// Validações dos campos sensíveis (falham o script com mensagem clara).
// ---------------------------------------------------------------------------

function validarCamposSensiveis(colecoesFonte, erros) {
  const funcionarios = colecoesFonte.find((c) => c.name === COLECAO_FUNCIONARIOS)
  if (!funcionarios) {
    erros.push(
      `ERRO: a coleção '${COLECAO_FUNCIONARIOS}' não existe em src/lib/pocketbase/schema.json — ` +
        'não dá para gerar o retrato que os testes de funcionários/ponto exigem.',
    )
  } else {
    const campos = funcionarios.fields || []
    for (const nome of CAMPOS_SENSIVEIS_FUNCIONARIOS) {
      const campo = campos.find((f) => f.name === nome)
      if (!campo) {
        erros.push(
          `ERRO: campo sensível '${nome}' não existe na coleção '${COLECAO_FUNCIONARIOS}' em ` +
            'src/lib/pocketbase/schema.json. Atualize o espelho do banco antes de gerar o retrato.',
        )
      } else if (campo.hidden === false) {
        erros.push(
          `ERRO: campo sensível '${nome}' da coleção '${COLECAO_FUNCIONARIOS}' está com ` +
            'hidden=false no espelho — seria gravado visível no retrato.',
        )
      }
    }
  }

  const estacoes = colecoesFonte.find((c) => c.name === COLECAO_ESTACOES)
  if (!estacoes) {
    erros.push(
      `ERRO: a coleção '${COLECAO_ESTACOES}' não existe em src/lib/pocketbase/schema.json — ` +
        'não dá para gerar o retrato que os testes de ponto exigem.',
    )
  } else {
    const camposEst = estacoes.fields || []
    for (const nome of CAMPOS_SENSIVEIS_ESTACOES) {
      const campo = camposEst.find((f) => f.name === nome)
      if (!campo) {
        erros.push(
          `ERRO: campo sensível '${nome}' não existe na coleção '${COLECAO_ESTACOES}' em ` +
            'src/lib/pocketbase/schema.json. Atualize o espelho do banco antes de gerar o retrato.',
        )
      } else if (campo.hidden === false) {
        erros.push(
          `ERRO: campo sensível '${nome}' da coleção '${COLECAO_ESTACOES}' está com ` +
            'hidden=false no espelho — seria gravado visível no retrato.',
        )
      }
    }
  }

  let achouChaveHash = false
  for (const colecao of colecoesFonte) {
    for (const campo of colecao.fields || []) {
      if (!CAMPOS_SENSIVEIS_GLOBAIS.includes(campo.name)) continue
      achouChaveHash = true
      if (campo.hidden === false) {
        erros.push(
          `ERRO: campo sensível 'chave_hash' da coleção '${colecao.name}' está com ` +
            'hidden=false no espelho — seria gravado visível no retrato.',
        )
      }
    }
  }
  if (!achouChaveHash) {
    console.warn(
      "AVISO: campo sensível 'chave_hash' não existe em nenhuma coleção do espelho " +
        '(procurado por nome). Nada a marcar como oculto por esse nome; ' +
        "'chave_aparelho_hash' também sai oculto onde existir.",
    )
  }
}

function validarColecoesObrigatorias(colecoesFonte, erros) {
  const nomes = new Set(colecoesFonte.map((c) => c.name))
  for (const nome of COLECOES_OBRIGATORIAS_TESTES) {
    if (!nomes.has(nome)) {
      erros.push(
        `ERRO: coleção '${nome}' não existe no espelho (src/lib/pocketbase/schema.json), ` +
          'mas é necessária às suítes de teste em pocketbase/tests/.',
      )
    }
  }
}

// Verificação final no objeto gerado (o que será escrito no retrato).
function conferirRetratoGerado(colecoesGeradas, erros) {
  const porNome = new Map(colecoesGeradas.map((c) => [c.name, c]))
  const funcionarios = porNome.get(COLECAO_FUNCIONARIOS)
  for (const nome of CAMPOS_SENSIVEIS_FUNCIONARIOS) {
    const campo = (funcionarios?.fields || []).find((f) => f.name === nome)
    if (!campo || campo.hidden !== true) {
      erros.push(`ERRO interno: '${nome}' saiu sem hidden=true no retrato gerado.`)
    }
  }
  for (const colecao of colecoesGeradas) {
    for (const campo of colecao.fields || []) {
      if (CAMPOS_SENSIVEIS_GLOBAIS.includes(campo.name) && campo.hidden !== true) {
        erros.push(
          `ERRO interno: 'chave_hash' de '${colecao.name}' saiu sem hidden=true no retrato.`,
        )
      }
    }
  }
  const estacoes = porNome.get(COLECAO_ESTACOES)
  for (const nome of CAMPOS_SENSIVEIS_ESTACOES) {
    const campo = (estacoes?.fields || []).find((f) => f.name === nome)
    if (!campo || campo.hidden !== true) {
      erros.push(
        `ERRO interno: '${nome}' de '${COLECAO_ESTACOES}' saiu sem hidden=true no retrato.`,
      )
    }
  }
}

// ---------------------------------------------------------------------------

function extrairCitacoesDeColecao(diretorio) {
  // Varre recursivamente pocketbase/hooks e pocketbase/tests e junta o texto
  // de todos os arquivos .js/.ts. Nomes de coleção citados em strings
  // ('nome' ou "nome") e que existam no espelho viram OBRIGATÓRIOS no retrato —
  // o gerador falha se algum deles ficar de fora.
  let texto = ''
  const visitar = (pasta) => {
    for (const entrada of readdirSync(pasta, { withFileTypes: true })) {
      const caminho = join(pasta, entrada.name)
      if (entrada.isDirectory()) {
        visitar(caminho)
      } else if (/\.(js|ts)$/.test(entrada.name)) {
        texto += readFileSync(caminho, 'utf8')
      }
    }
  }
  visitar(diretorio)
  return texto
}

function validarColecoesCitadas(colecoesFonte, erros, nomesNoRetrato) {
  const nomesNoEspelho = colecoesFonte.map((c) => c.name)
  for (const pasta of [CAMINHO_HOOKS, CAMINHO_TESTES]) {
    if (!existsSync(pasta)) continue
    const citadas = extrairCitacoesDeColecao(pasta)
    for (const nome of nomesNoEspelho) {
      const citada = citadas.includes(`'${nome}'`) || citadas.includes(`"${nome}"`)
      if (citada && !nomesNoRetrato.has(nome)) {
        erros.push(
          `ERRO: a coleção '${nome}' é citada em ${pasta.replace(RAIZ, '')} mas ficou fora do ` +
            'retrato — inclua-a no espelho (a fonte de verdade) para que ela seja gerada.',
        )
      }
    }
  }
}

function principal() {
  let fonte
  try {
    fonte = JSON.parse(readFileSync(CAMINHO_FONTE, 'utf8'))
  } catch (err) {
    console.error(`ERRO: não consegui ler o espelho ${CAMINHO_FONTE}: ${err.message}`)
    process.exit(1)
  }

  const colecoesFonte = Array.isArray(fonte.collections) ? fonte.collections : []
  if (colecoesFonte.length === 0) {
    console.error('ERRO: o espelho não tem nenhuma coleção em "collections".')
    process.exit(1)
  }

  const erros = []
  const avisos = []
  validarCamposSensiveis(colecoesFonte, erros)
  validarColecoesObrigatorias(colecoesFonte, erros)
  if (erros.length > 0) {
    for (const e of erros) console.error(e)
    console.error(`\nERRO: ${erros.length} problema(s) no espelho — retrato NÃO foi gerado.`)
    process.exit(1)
  }

  // ids de coleção: determinísticos por nome; users casa pelo nome no import.
  const idPorColecao = {}
  const usadosIdsColecao = new Set()
  for (const colecao of colecoesFonte) {
    if (colecao.type === 'auth') {
      idPorColecao[colecao.name] = ID_COLECAO_USERS
      continue
    }
    idPorColecao[colecao.name] = idDeterministico(
      `collection:${colecao.name}`,
      15,
      usadosIdsColecao,
    )
  }

  const usadosIdsCampo = new Set()
  const colecoesGeradas = colecoesFonte.map((colecao) =>
    converterColecao(colecao, idPorColecao, usadosIdsCampo, avisos),
  )

  // A coleção users é de sistema (id canônico do PocketBase) e já está no
  // retrato mesmo que o espelho não a traga — não é "coleção faltante".
  const nomesNoRetrato = new Set(colecoesGeradas.map((c) => c.name))

  conferirRetratoGerado(colecoesGeradas, erros)
  validarColecoesCitadas(colecoesFonte, erros, nomesNoRetrato)
  if (erros.length > 0) {
    for (const e of erros) console.error(e)
    console.error('\nERRO: retrato gerado não passou na conferência — nada foi escrito.')
    process.exit(1)
  }
  const conteudo = JSON.stringify({ collections: colecoesGeradas }, null, 2) + '\n'
  writeFileSync(CAMINHO_DESTINO, conteudo, 'utf8')

  for (const aviso of avisos) console.warn(`AVISO: ${aviso}`)
  console.log(`OK: ${CAMINHO_DESTINO} regenerado a partir de ${CAMINHO_FONTE}.`)
  console.log(`     ${colecoesGeradas.length} coleções; ${avisos.length} aviso(s).`)
  console.log(
    `     Campos sensíveis com hidden=true: ` +
      [
        ...CAMPOS_SENSIVEIS_FUNCIONARIOS.map((n) => `${COLECAO_FUNCIONARIOS}.${n}`),
        ...CAMPOS_SENSIVEIS_ESTACOES.map((n) => `${COLECAO_ESTACOES}.${n}`),
      ].join(', ') +
      (CAMPOS_SENSIVEIS_GLOBAIS.some((n) =>
        colecoesGeradas.some((c) => (c.fields || []).some((f) => f.name === n)),
      )
        ? `, ${CAMPOS_SENSIVEIS_GLOBAIS.join(', ')} (onde existirem)`
        : '') +
      '.',
  )
}

principal()
