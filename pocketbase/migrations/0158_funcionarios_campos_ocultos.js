/**
 * 0158 — Funcionários: PIN com hash + campos sensíveis ocultos (ETAPA pré-4).
 *
 * Em `funcionarios`:
 *  - hidden: true nos campos pin, token_sessao, pin_tentativas e
 *    pin_bloqueio_ate — não saem em NENHUMA resposta de API (list/view);
 *    hooks com $app continuam lendo/gravando normalmente.
 *  - PINs existentes convertidos para hash: pin = sha256(id + ':' + pin).
 *    Depois da conversão NÃO existe mais PIN em texto puro no banco.
 *    O hook de criação/atualização de funcionários grava o hash quando o PIN
 *    é definido ou trocado (pocketbase/hooks/funcionarios_pin.js), e o login do
 *    ponto (pocketbase/hooks/ponto_api.js) compara o hash do PIN digitado com
 *    o hash salvo.
 *
 * Regras de acesso da coleção continuam as vigentes (0154): nenhum vazio.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('funcionarios')

    // ---------- 1. Campos sensíveis ficam hidden ----------
    const campos = ['pin', 'token_sessao', 'pin_tentativas', 'pin_bloqueio_ate']
    for (let i = 0; i < campos.length; i++) {
      const f = col.fields.getByName(campos[i])
      if (f) {
        f.hidden = true
      }
    }
    app.save(col)

    // ---------- 2. Converter PINs existentes para hash ----------
    let pagina = 1
    let processados = 0
    // Paginado até o fim: nenhum registro fica sem converter.
    for (;;) {
      const lote = app.findRecordsByFilter(
        'funcionarios',
        'pin != {:v}',
        '',
        500,
        (pagina - 1) * 500,
        {
          v: '',
        },
      )
      if (!lote || lote.length === 0) break
      for (let i = 0; i < lote.length; i++) {
        const rec = lote[i]
        const pinAtual = rec.getString('pin') || ''
        if (!pinAtual) continue
        // Idempotente: se já é hash (64 hex), não converte de novo.
        if (/^[0-9a-f]{64}$/.test(pinAtual)) {
          processados++
          continue
        }
        rec.set('pin', $security.sha256(rec.id + ':' + pinAtual))
        rec.set('pin_tentativas', 0)
        rec.set('pin_bloqueio_ate', '')
        app.save(rec)
        processados++
      }
      if (lote.length < 500) break
      pagina++
    }
  },
  (app) => {
    // Down: devolve hidden=false (não é possível desfazer o hash — o texto
    // original do PIN não existe mais, por isso o down só reverte o hidden).
    const col = app.findCollectionByNameOrId('funcionarios')
    const campos = ['pin', 'token_sessao', 'pin_tentativas', 'pin_bloqueio_ate']
    for (let i = 0; i < campos.length; i++) {
      const f = col.fields.getByName(campos[i])
      if (f) {
        f.hidden = false
      }
    }
    app.save(col)
  },
)
