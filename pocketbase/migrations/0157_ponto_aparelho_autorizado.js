/**
 * 0157 — Ponto: aparelho físico autorizado por chave (ETAPA — substitui QR/token diário).
 *
 * Em `funcionarios_estacoes`:
 *  - NOVOS campos:
 *      chave_aparelho_hash  (text, hidden: true) — sha256 da chave do aparelho;
 *                             nunca devolvida em resposta (hidden só sai para superuser).
 *      aparelho_descricao   (text) — descrição do aparelho autorizado.
 *      aparelho_autorizado_em (date) — quando a chave atual foi autorizada.
 *      aparelho_ultimo_uso  (date) — último login com sucesso nesta estação.
 *  - Campos fora de uso (não apagados nesta etapa): token, token_diario,
 *    token_diario_validade — required: false e hidden: true.
 *
 * As regras de acesso da coleção continuam as atuais (só usuário logado).
 * Índice novo: idx_fest_chave_aparelho (chave_aparelho_hash) — a busca das rotas
 * /backend/v1/ponto/* usa este índice (nunca listar estações para comparar no código).
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('funcionarios_estacoes')

    if (!col.fields.getByName('chave_aparelho_hash')) {
      col.fields.add(
        new TextField({
          name: 'chave_aparelho_hash',
          required: false,
          hidden: true,
        }),
      )
    }
    if (!col.fields.getByName('aparelho_descricao')) {
      col.fields.add(
        new TextField({
          name: 'aparelho_descricao',
          required: false,
        }),
      )
    }
    if (!col.fields.getByName('aparelho_autorizado_em')) {
      col.fields.add(
        new DateField({
          name: 'aparelho_autorizado_em',
          required: false,
        }),
      )
    }
    if (!col.fields.getByName('aparelho_ultimo_uso')) {
      col.fields.add(
        new DateField({
          name: 'aparelho_ultimo_uso',
          required: false,
        }),
      )
    }

    // Campos legados deixam de ser usados: sem required e hidden.
    const token = col.fields.getByName('token')
    if (token) {
      token.required = false
      token.hidden = true
    }
    const tokenDiario = col.fields.getByName('token_diario')
    if (tokenDiario) {
      tokenDiario.required = false
      tokenDiario.hidden = true
    }
    const tokenDiarioValidade = col.fields.getByName('token_diario_validade')
    if (tokenDiarioValidade) {
      tokenDiarioValidade.hidden = true
    }

    // Índice da busca de estação por chave do aparelho.
    let temIdx = false
    try {
      temIdx = (col.indexes || []).some(
        (idx) => typeof idx === 'string' && /idx_fest_chave_aparelho/i.test(idx),
      )
    } catch (_) {
      temIdx = false
    }
    if (!temIdx) {
      col.addIndex('idx_fest_chave_aparelho', false, 'chave_aparelho_hash', '')
    }

    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('funcionarios_estacoes')
    try {
      col.removeIndex('idx_fest_chave_aparelho')
    } catch (_) {}
    const toRemove = [
      'chave_aparelho_hash',
      'aparelho_descricao',
      'aparelho_autorizado_em',
      'aparelho_ultimo_uso',
    ]
    for (let i = 0; i < toRemove.length; i++) {
      const f = col.fields.getByName(toRemove[i])
      if (f) col.fields.removeById(f.id)
    }
    // Campos legados voltam como estavam (token required; token_diario não).
    const token = col.fields.getByName('token')
    if (token) {
      token.required = true
      token.hidden = false
    }
    const tokenDiario = col.fields.getByName('token_diario')
    if (tokenDiario) {
      tokenDiario.required = false
      tokenDiario.hidden = false
    }
    const tokenDiarioValidade = col.fields.getByName('token_diario_validade')
    if (tokenDiarioValidade) {
      tokenDiarioValidade.hidden = false
    }
    app.save(col)
  },
)
