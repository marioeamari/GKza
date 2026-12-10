// API pública do ponto — estação e login do colaborador.
// Validação de aparelho: cabeçalho X-Estacao-Chave (hash sha256 em
// funcionarios_estacoes.chave_aparelho_hash com ativa = true). Sem chave válida,
// 401 com codigo 'aparelho_nao_autorizado' ANTES de qualquer outra verificação.
// O antigo QR/token/token_diario foi descontinuado (migration 0157).
// IMPORTANTÍSSIMO (JSVM): callbacks de routerAdd rodam em pool separado —
// TODA a lógica vive 100% inline no callback (sem require de __hooks, sem
// declarações de topo compartilhadas). Duplicação entre callbacks é esperada.

// POST /backend/v1/ponto/estacao — lista de colaboradores ativos da estação
// (tela inicial). A chave do aparelho identifica a estação; body.token é ignorado.
routerAdd('POST', '/backend/v1/ponto/estacao', (e) => {
  // ---------- helpers (inline) ----------
  function estacaoPorChave(chave) {
    const chaveTrim = (chave || '').trim()
    if (!chaveTrim) return null
    try {
      return $app.findFirstRecordByFilter(
        'funcionarios_estacoes',
        'chave_aparelho_hash = {:h} && ativa = true',
        { h: $security.sha256(chaveTrim) },
      )
    } catch (_) {
      return null
    }
  }
  // ---------- fim helpers ----------

  // 1. Aparelho autorizado — antes de qualquer outra verificação.
  const rawChave = e.request.header.get('X-Estacao-Chave') || ''
  const estacao = estacaoPorChave(rawChave)
  if (!estacao) {
    return e.json(401, {
      error: 'Este aparelho não está autorizado para registrar ponto.',
      codigo: 'aparelho_nao_autorizado',
    })
  }

  const hoje = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10)

  // Colaboradores ativos com o estado do ponto de hoje (grade da tela).
  let funcionarios = []
  try {
    funcionarios = $app.findRecordsByFilter('funcionarios', 'ativo = true', 'nome', 200, 0)
  } catch (_) {
    funcionarios = []
  }

  const lista = []
  for (let i = 0; i < funcionarios.length; i++) {
    const f = funcionarios[i]

    let pontos = []
    try {
      pontos = $app.findRecordsByFilter(
        'funcionarios_pontos',
        'funcionario = {:f} && data = {:d}',
        '-created',
        10,
        0,
        { f: f.id, d: hoje },
      )
    } catch (_) {
      pontos = []
    }

    // Estado do dia: primeiro registro = entrada; último = saída.
    let entrada = ''
    let saida = ''
    for (let j = 0; j < pontos.length; j++) {
      const ent = pontos[j].getString('entrada') || ''
      const sai = pontos[j].getString('saida') || ''
      if (ent && !entrada) entrada = ent
      if (sai) saida = sai
    }

    lista.push({
      id: f.id,
      nome: f.getString('nome'),
      funcoes: f.get('funcoes') || [],
      entrada: entrada,
      saida: saida,
      pausas: pontos.length > 0 ? pontos[pontos.length - 1].get('pausas') || [] : [],
    })
  }

  return e.json(200, lista)
})

// POST /backend/v1/ponto/login — PIN do colaborador.
// Depois do PIN correto, atualiza aparelho_ultimo_uso da estação
// (só aqui, para não gravar a cada consulta).
routerAdd('POST', '/backend/v1/ponto/login', (e) => {
  // ---------- helpers (inline) ----------
  function estacaoPorChave(chave) {
    const chaveTrim = (chave || '').trim()
    if (!chaveTrim) return null
    try {
      return $app.findFirstRecordByFilter(
        'funcionarios_estacoes',
        'chave_aparelho_hash = {:h} && ativa = true',
        { h: $security.sha256(chaveTrim) },
      )
    } catch (_) {
      return null
    }
  }
  // ---------- fim helpers ----------

  // 1. Aparelho autorizado — antes de qualquer outra verificação.
  const rawChave = e.request.header.get('X-Estacao-Chave') || ''
  const estacao = estacaoPorChave(rawChave)
  if (!estacao) {
    return e.json(401, {
      error: 'Este aparelho não está autorizado para registrar ponto.',
      codigo: 'aparelho_nao_autorizado',
    })
  }

  let body = {}
  try {
    body = e.requestInfo().body || {}
  } catch (_) {
    body = {}
  }
  // body.token é ignorado — a autenticação do aparelho é só o cabeçalho.

  const funcionarioId = String(body.funcionario_id || '').trim()
  const pin = String(body.pin || '').trim()

  if (!funcionarioId || !pin) {
    return e.json(400, { error: 'Informe o colaborador e o PIN.' })
  }

  let funcionario = null
  try {
    funcionario = $app.findRecordById('funcionarios', funcionarioId)
  } catch (_) {
    return e.json(404, { error: 'Colaborador não encontrado.' })
  }

  if (!funcionario.getBool('ativo')) {
    return e.json(403, { error: 'Colaborador inativo.' })
  }

  // Bloqueio por tentativas: 5 erros = 15 minutos (campos pin_tentativas /
  // pin_bloqueio_ate). Comportamento mantido da migração 0155.
  const agoraIso = new Date().toISOString()
  // O PocketBase devolve datas como "AAAA-MM-DD HH:MM:SS.sssZ" (com espaço),
  // e toISOString() usa "T". Comparar os textos falha no mesmo dia (' ' < 'T')
  // e o bloqueio nunca valia. Comparar como instante (milissegundos).
  const bloqueioAte = funcionario.getString('pin_bloqueio_ate') || ''
  const bloqueioMs = bloqueioAte ? new Date(bloqueioAte.replace(' ', 'T')).getTime() : 0
  if (bloqueioMs && bloqueioMs > Date.now()) {
    const minutos = Math.max(1, Math.ceil((bloqueioMs - Date.now()) / 60000))
    return e.json(423, {
      error: 'Muitas tentativas. Tente novamente mais tarde.',
      codigo: 'pin_bloqueado',
      minutos_restantes: minutos,
    })
  }

  // PIN é comparado por HASH (migration 0158): o banco guarda
  // sha256(id + ':' + pin) — nunca o PIN em texto puro.
  const pinCorreto = funcionario.getString('pin') || ''
  const pinDigitadoHash = $security.sha256(funcionario.id + ':' + pin)
  if (pinDigitadoHash !== pinCorreto) {
    const tentativas = (funcionario.getInt('pin_tentativas') || 0) + 1
    funcionario.set('pin_tentativas', tentativas)
    if (tentativas >= 5) {
      const bloqueio = new Date(Date.now() + 15 * 60 * 1000).toISOString()
      funcionario.set('pin_bloqueio_ate', bloqueio)
      funcionario.set('pin_tentativas', 0)
    }
    try {
      $app.save(funcionario)
    } catch (_) {}
    return e.json(401, { error: 'PIN incorreto.' })
  }

  // PIN correto — zera tentativas e abre a sessão.
  funcionario.set('pin_tentativas', 0)
  funcionario.set('pin_bloqueio_ate', '')
  const tokenSessao = 'ponto_' + $security.randomString(48)
  funcionario.set('token_sessao', tokenSessao)

  try {
    $app.save(funcionario)
  } catch (err) {
    return e.json(500, { error: 'Falha ao abrir a sessão.' })
  }

  // Atualiza o último uso do aparelho (só no login).
  try {
    estacao.set('aparelho_ultimo_uso', agoraIso)
    $app.save(estacao)
  } catch (_) {}

  return e.json(200, {
    token: tokenSessao,
    funcionario: {
      id: funcionario.id,
      nome: funcionario.getString('nome'),
      funcoes: funcionario.get('funcoes') || [],
    },
    estacao: {
      id: estacao.id,
      nome: estacao.getString('nome'),
      local_descricao: estacao.getString('local_descricao') || '',
    },
  })
})
