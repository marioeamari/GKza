// Bloco 7 (ETAPA 2 — desempenho): índices que ainda faltam.
// - funcionarios_pontos: índice composto (funcionario, data) — as consultas de ponto
//   filtram pelos dois campos juntos; hoje só existem índices separados (idx_fponto_func,
//   idx_fponto_data, criados na 0105).
// - telegram_registros_pendentes (status): JÁ EXISTE (idx_tel_reg_pend_status, da 0014)
//   — não recriar.
// - Os demais índices pedidos na ETAPA 2 (prec_produtos origem_id/status/sku,
//   despesas_ocorrencias.competencia, prec_matriz_classificacoes.produto) já existem.
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('funcionarios_pontos')

    const jaExiste = col.indexes.some(
      (idx) => typeof idx === 'string' && /idx_fponto_funcionario_data/i.test(idx),
    )

    if (!jaExiste) {
      try {
        col.removeIndex('idx_fponto_funcionario_data')
      } catch (_) {}

      col.addIndex('idx_fponto_funcionario_data', false, 'funcionario, data', '')
      app.save(col)
    }
  },
  (app) => {
    const col = app.findCollectionByNameOrId('funcionarios_pontos')
    try {
      col.removeIndex('idx_fponto_funcionario_data')
    } catch (_) {}
    app.save(col)
  },
)
