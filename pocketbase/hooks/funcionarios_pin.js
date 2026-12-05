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
