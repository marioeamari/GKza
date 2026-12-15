// Hash do PIN do funcionário — ETAPA pré-4 (spec do usuário).
//
// REGRA GRAVADA AQUI: sempre que o PIN de um funcionário for DEFINIDO ou
// TROCADO (tela de Funcionários, via API), o banco guarda SOMENTE
// sha256(id + ':' + pin) — nunca o PIN em texto puro. Hooks com $app leem o
// campo normalmente mesmo hidden (migration 0158). O login do ponto
// (pocketbase/hooks/ponto_api.js) compara o hash do PIN digitado com o hash
// salvo — o PIN nunca sai em resposta de API.
//
// CORREÇÃO (create): no onRecordCreateRequest o e.record.id ainda está vazio
// antes do save. Se o id estiver vazio, define-se um id aqui (mesmo formato de
// id do PocketBase: 15 caracteres minúsculos/dígitos) e só então calcula-se o
// hash. Assim o hash gravado é sha256(id + ':' + pin), igual ao do login.
//
// PIN já no formato de hash (64 hex) vindo do corpo é IGNORADO: não é
// re-hasheado nem gravado. No create ele vira vazio; no update mantém o
// valor atual do banco.
//
// IMPORTANTÍSSIMO (JSVM): callbacks rodam em pool separado — TODA a lógica
// vive inline no callback (sem require de __hooks, sem declarações de topo
// compartilhadas). Body lido com e.requestInfo().body || {} (e.readBody não
// existe no JSVM).
//
// Regras de troca:
//   - create com pin não vazio (texto puro) → grava hash com o id definido
//   - update com pin não vazio (texto puro) → grava hash (troca)
//   - pin vazio / ausente / formato de hash → mantém o valor atual do banco
//
// ATENÇÃO (bug de dez/2026): desde a migration 0158 o campo pin é HIDDEN, e o
// PocketBase APAGA campos hidden do corpo de quem NÃO é superusuário antes de
// chamar estes hooks (apis/record_crud.go → recordDataFromRequest). Ou seja:
// pela tela (usuário admin/gestor do app) o pin NUNCA chega aqui — os dois
// hooks abaixo só valem para o superusuário (painel do PocketBase).
// A TELA define o PIN pela rota POST /backend/v1/ponto/funcionario-pin (logo
// abaixo), que grava o hash com $app.save.

// POST /backend/v1/ponto/funcionario-pin — define/troca o PIN de um
// funcionário pela tela de Funcionários.
// Só usuário logado com role admin ou gestor (ou superusuário); os outros 403.
// Corpo: { funcionario_id, pin }. PIN: 4 a 8 números (a estação só aceita
// números, até 8). Grava SÓ sha256(id + ':' + pin), zera as tentativas e o
// bloqueio (trocar o PIN libera o colaborador bloqueado). Nunca devolve o PIN
// nem o hash, e nada é registrado em log.
routerAdd('POST', '/backend/v1/ponto/funcionario-pin', (e) => {
  const auth = e.auth
  const ehSuper = e.hasSuperuserAuth()
  const role = auth && !ehSuper ? auth.getString('role') : ''
  if (!auth || !auth.id || (!ehSuper && role !== 'admin' && role !== 'gestor')) {
    return e.json(403, { error: 'Apenas admin ou gestor pode definir o PIN.' })
  }

  let body = {}
  try {
    body = e.requestInfo().body || {}
  } catch (_) {
    body = {}
  }
  const funcionarioId = String(body.funcionario_id || '').trim()
  const pin = String(body.pin || '').trim()

  if (!funcionarioId) {
    return e.json(400, { error: 'Informe o funcionário.' })
  }
  if (!/^[0-9]{4,8}$/.test(pin)) {
    return e.json(400, { error: 'O PIN deve ter de 4 a 8 números.' })
  }

  let funcionario = null
  try {
    funcionario = $app.findRecordById('funcionarios', funcionarioId)
  } catch (_) {
    return e.json(404, { error: 'Funcionário não encontrado.' })
  }

  funcionario.set('pin', $security.sha256(funcionario.id + ':' + pin))
  funcionario.set('pin_tentativas', 0)
  funcionario.set('pin_bloqueio_ate', '')
  try {
    $app.save(funcionario)
  } catch (_) {
    return e.json(500, { error: 'Falha ao gravar o PIN.' })
  }

  return e.json(200, { ok: true })
})

onRecordCreateRequest((e) => {
  if (!e.record.id) {
    e.record.set(
      'id',
      $security.randomStringWithAlphabet(15, 'abcdefghijklmnopqrstuvwxyz0123456789'),
    )
  }
  let pin = ''
  try {
    const body = (e.requestInfo() && e.requestInfo().body) || {}
    pin = String(body.pin || '').trim()
  } catch (_) {
    pin = ''
  }
  if (!pin) pin = String((e.record && e.record.getString('pin')) || '').trim()
  // Já é hash (64 hexadecimais) → ignorado, nunca hasheado de novo.
  if (/^[a-f0-9]{64}$/i.test(pin)) {
    e.record.set('pin', '')
  } else if (pin) {
    e.record.set('pin', $security.sha256(e.record.id + ':' + pin))
  }
  e.next()
}, 'funcionarios')

onRecordUpdateRequest((e) => {
  let pin = ''
  try {
    const body = (e.requestInfo() && e.requestInfo().body) || {}
    pin = String(body.pin || '').trim()
  } catch (_) {
    pin = ''
  }
  if (pin && !/^[a-f0-9]{64}$/i.test(pin)) {
    // TROCA de PIN vinda da tela: grava o hash com o id do funcionário existente.
    e.record.set('pin', $security.sha256(e.record.id + ':' + pin))
  } else {
    // pin vazio/ausente/formato de hash: mantém o que está no banco.
    let atual = ''
    try {
      atual = $app.findRecordById('funcionarios', e.record.id).getString('pin') || ''
    } catch (_) {
      atual = ''
    }
    e.record.set('pin', atual)
  }
  e.next()
}, 'funcionarios')
