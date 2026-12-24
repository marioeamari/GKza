/**
 * 0162 — contas.saldo_desde ("Saldo a partir de").
 *
 * Dia em que o saldo inicial passa a valer: lançamentos anteriores ficam no histórico
 * e não mexem no saldo. Só acrescenta o campo, vazio; vazio = soma tudo, como antes.
 */
migrate(
  (app) => {
    const contas = app.findCollectionByNameOrId('contas')
    if (contas.fields.getByName('saldo_desde')) return
    contas.fields.add(new DateField({ name: 'saldo_desde', required: false }))
    app.save(contas)
  },
  (app) => {
    const contas = app.findCollectionByNameOrId('contas')
    contas.fields.removeByName('saldo_desde')
    app.save(contas)
  },
)
