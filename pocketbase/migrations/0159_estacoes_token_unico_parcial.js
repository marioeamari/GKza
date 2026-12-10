/**
 * 0159 — Estações de ponto: índice único do token legado só vale para token preenchido.
 *
 * Desde a 0157 a estação não recebe mais `token` (o aparelho é autorizado por
 * chave própria). O índice `idx_fest_token` era UNIQUE sobre a coluna inteira,
 * então a SEGUNDA estação criada sem token colidia com a primeira (dois
 * valores vazios) e a criação falhava. O índice passa a ser parcial:
 * só tokens preenchidos precisam ser únicos.
 *
 * Teste de regressão: pocketbase/tests/ponto-pausas-regressao.test.ts
 * ("duas estações novas sem token podem ser criadas").
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('funcionarios_estacoes')
    col.indexes = (col.indexes || []).filter((sql) => String(sql).indexOf('idx_fest_token ') === -1)
    col.indexes.push(
      "CREATE UNIQUE INDEX idx_fest_token ON funcionarios_estacoes (token) WHERE token != ''",
    )
    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('funcionarios_estacoes')
    col.indexes = (col.indexes || []).filter((sql) => String(sql).indexOf('idx_fest_token ') === -1)
    col.indexes.push('CREATE UNIQUE INDEX idx_fest_token ON funcionarios_estacoes (token)')
    app.save(col)
  },
)
