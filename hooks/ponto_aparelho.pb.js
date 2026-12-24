// Ponto — aparelho físico autorizado (ETAPA — substitui QR/token diário).
// Rotas de gestão da chave do aparelho e logout do colaborador.
// IMPORTANTÍSSIMO (JSVM): cada callback de routerAdd roda em pool separado —
// TODA a lógica vive 100% inline no callback (sem require de __hooks e sem
// declarações de topo compartilhadas). Duplicação entre callbacks é esperada.
//
// Segurança: a chave em texto puro existe SÓ na resposta de /aparelho-autorizar.
// No banco grava-se apenas $security.sha256(chave), em campo hidden.
// Nenhum log imprime chave, hash, PIN ou token_sessao.

// POST /backend/v1/ponto/aparelho-autorizar
// Só usuário logado com role admin ou gestor (os outros recebem 403).
// Corpo: { estacao_id, descricao }. Devolve { chave } UMA única vez.
routerAdd(
  'POST',
  '/backend/v1/ponto/aparelho-autorizar',
  (e) => {
    const auth = e.auth
    const role = auth ? auth.get('role') : ''
    if (!auth || !auth.id || (role !== 'admin' && role !== 'gestor')) {
      return e.json(403, { error: 'Apenas admin ou gestor pode autorizar um aparelho.' })
    }

    const info = e.requestInfo()
    const body = (info && info.body) || {}
    const estacaoId = String(body.estacao_id || '').trim()
    const descricao = String(body.descricao || '').trim()

    if (!estacaoId) {
      return e.json(400, { error: 'Informe a estação (estacao_id).' })
    }

    let estacao = null
    try {
      estacao = $app.findRecordById('funcionarios_estacoes', estacaoId)
    } catch (_) {
      return e.json(404, { error: 'Estação não encontrada.' })
    }

    // Chave aleatória de 64 caracteres; no banco vai SÓ o hash.
    const chave = $security.randomString(64)
    const agora = new Date().toISOString()

    estacao.set('chave_aparelho_hash', $security.sha256(chave))
    estacao.set('aparelho_descricao', descricao)
    estacao.set('aparelho_autorizado_em', agora)
    estacao.set('aparelho_ultimo_uso', '')
    estacao.set('ativa', true)

    try {
      $app.save(estacao)
    } catch (err) {
      return e.json(500, { error: 'Falha ao autorizar o aparelho.' })
    }

    // A chave em texto puro volta SÓ aqui e nunca mais em nenhuma rota.
    return e.json(200, {
      chave: chave,
      estacao_id: estacao.id,
      descricao: descricao,
      autorizado_em: agora,
    })
  },
  $apis.requireAuth(),
)

// POST /backend/v1/ponto/aparelho-revogar
// Só usuário logado com role admin ou gestor. Corpo: { estacao_id }.
// Limpa a chave autorizada: o aparelho deixa de funcionar na hora.
routerAdd(
  'POST',
  '/backend/v1/ponto/aparelho-revogar',
  (e) => {
    const auth = e.auth
    const role = auth ? auth.get('role') : ''
    if (!auth || !auth.id || (role !== 'admin' && role !== 'gestor')) {
      return e.json(403, { error: 'Apenas admin ou gestor pode revogar um aparelho.' })
    }

    const info = e.requestInfo()
    const body = (info && info.body) || {}
    const estacaoId = String(body.estacao_id || '').trim()

    if (!estacaoId) {
      return e.json(400, { error: 'Informe a estação (estacao_id).' })
    }

    let estacao = null
    try {
      estacao = $app.findRecordById('funcionarios_estacoes', estacaoId)
    } catch (_) {
      return e.json(404, { error: 'Estação não encontrada.' })
    }

    estacao.set('chave_aparelho_hash', '')
    estacao.set('aparelho_descricao', '')
    estacao.set('aparelho_autorizado_em', '')

    try {
      $app.save(estacao)
    } catch (err) {
      return e.json(500, { error: 'Falha ao revogar o aparelho.' })
    }

    return e.json(200, { ok: true, estacao_id: estacao.id })
  },
  $apis.requireAuth(),
)

// POST /backend/v1/ponto/logout
// Exige X-Estacao-Chave válida E X-Ponto-Token válido. Limpa token_sessao
// do funcionário autenticado pelo token (logout na tela do ponto).
routerAdd('POST', '/backend/v1/ponto/logout', (e) => {
  // 1. Aparelho autorizado — 401 antes de qualquer outra verificação.
  const headers = e.requestInfo().headers || {}
  const rawChave = headers['x_estacao_chave'] || headers['X-Estacao-Chave'] || ''
  const chave = Array.isArray(rawChave) ? String(rawChave[0] || '') : String(rawChave || '')
  const chaveTrim = chave.trim()

  if (!chaveTrim) {
    return e.json(401, {
      error: 'Este aparelho não está autorizado para registrar ponto.',
      codigo: 'aparelho_nao_autorizado',
    })
  }

  const hash = $security.sha256(chaveTrim)
  let estacao = null
  try {
    estacao = $app.findFirstRecordByFilter(
      'funcionarios_estacoes',
      'chave_aparelho_hash = {:h} && ativa = true',
      { h: hash },
    )
  } catch (_) {
    estacao = null
  }

  if (!estacao) {
    return e.json(401, {
      error: 'Este aparelho não está autorizado para registrar ponto.',
      codigo: 'aparelho_nao_autorizado',
    })
  }

  // 2. Token de sessão do colaborador.
  const rawToken = headers['x_ponto_token'] || headers['X-Ponto-Token'] || ''
  const pontoToken = Array.isArray(rawToken) ? String(rawToken[0] || '') : String(rawToken || '')
  const tokenTrim = pontoToken.trim()

  if (!tokenTrim) {
    return e.json(401, { error: 'Sessão do colaborador não encontrada.' })
  }

  let funcionario = null
  try {
    funcionario = $app.findFirstRecordByFilter('funcionarios', 'token_sessao = {:t}', {
      t: tokenTrim,
    })
  } catch (_) {
    funcionario = null
  }

  if (!funcionario) {
    return e.json(401, { error: 'Sessão do colaborador inválida.' })
  }

  funcionario.set('token_sessao', '')
  try {
    $app.save(funcionario)
  } catch (err) {
    return e.json(500, { error: 'Falha ao encerrar a sessão.' })
  }

  return e.json(200, { ok: true })
})
