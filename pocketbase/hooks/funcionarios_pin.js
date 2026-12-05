// Hash do PIN do funcionário — ETAPA pré-4 (spec do usuário).
//
// REGRA GRAVADA AQUI: sempre que o PIN de um funcionário for DEFINIDO ou
// TROCADO (tela de Funcionários, via API), o banco guarda SOMENTE
// sha256(id + ':' + pin) — nunca o PIN em texto puro. Hooks com $app leem o
// campo normalmente mesmo hidden (migration 0158). O login do ponto
// (pocketbase/hooks/ponto_api.js) compara o hash do PIN digitado com o hash
// salvo — o PIN nunca sai em resposta de API.
//
// IMPORTANTÍSSIMO (JSVM): callbacks rodam em pool separado — TODA a lógica
// vive inline no callback (sem require de __hooks, sem declarações de topo
// compartilhadas). Body lido com e.requestInfo().body || {} (e.readBody não
// existe no JSVM).
//
// Como distinguir "PIN definido/trocado" de "qualquer outro update": a tela
// de Funcionários envia pin SOMENTE quando o usuário digitou um novo; quando
// deixa em branco o campo nem vai no corpo (e, por compatibilidade, um
// pin: '' no corpo também é tratado como "sem troca"). Então:
//   - create com pin não vazio  → grava hash
//   - update com pin não vazio  → grava hash (troca)
//   - pin vazio / ausente       → mantém o valor atual (não zera o PIN)
onRecordCreateRequest((e) => {
  let pin = ''
  try {
    const body = (e.requestInfo() && e.requestInfo().body) || {}
    pin = String(body.pin || '').trim()
  } catch (_) {
    pin = ''
  }
  if (!pin) pin = String((e.record && e.record.getString('pin')) || '').trim()
  if (pin) {
    // Em create o id já existe no record antes do save.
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
  if (pin) {
    // TROCA de PIN vinda da tela: grava o hash; o id do registro é o do
    // funcionário existente.
    e.record.set('pin', $security.sha256(e.record.id + ':' + pin))
  }
  // pin vazio/ausente no corpo: mantém o que está no banco (não zera o PIN).
  e.next()
}, 'funcionarios')
