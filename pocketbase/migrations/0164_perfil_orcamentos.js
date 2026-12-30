/**
 * 0164 — perfil "Orçamentos" e conserto do Criar usuário.
 *
 * Quem tem role = 'orcamentos' só alcança os orçamentos que criou, os canais (leitura) e a
 * tabela do laser (leitura). Toda outra coleção passa a recusar esse perfil; para os demais
 * perfis nada muda. As rotas /backend/* são barradas no hook perfil_orcamentos.js.
 *
 * users.createRule: a 0154 fechou para todos, inclusive o admin, e o botão Criar usuário
 * parou de funcionar. Volta a valer para admin; o cadastro anônimo continua fechado.
 */
migrate(
  (app) => {
    const NAO = "@request.auth.role != 'orcamentos'"
    const LOGADO = "@request.auth.id != ''"
    const dono = (campo) =>
      `(${LOGADO} && (${NAO} || ${campo} = @request.auth.id))`
    const fechar = (regra) => (regra ? `(${regra}) && ${NAO}` : regra)
    const REGRAS = ['listRule', 'viewRule', 'createRule', 'updateRule', 'deleteRule']

    const users = app.findCollectionByNameOrId('users')
    const papel = users.fields.getByName('role')
    papel.values = ['admin', 'gestor', 'financeiro', 'visualizador', 'orcamentos']
    users.listRule = dono('id')
    users.viewRule = dono('id')
    users.createRule = "@request.auth.role = 'admin'"
    app.save(users)

    const orc = app.findCollectionByNameOrId('orcamentos')
    if (!orc.fields.getByName('criado_por')) {
      orc.fields.add(
        new RelationField({
          name: 'criado_por',
          required: false,
          collectionId: users.id,
          cascadeDelete: false,
          maxSelect: 1,
        }),
      )
      app.save(orc)
    }

    const CAMPO_DONO = {
      orcamentos: 'criado_por',
      orcamento_itens: 'orcamento.criado_por',
      orcamento_itens_laser: 'item.orcamento.criado_por',
    }
    const PAI = { orcamento_itens: 'orcamento', orcamento_itens_laser: 'item' }
    const SO_LEITURA = ['prec_canais', 'laser_config']

    for (const c of app.findAllCollections()) {
      if (c.system || c.name === 'users') continue
      const nome = c.name
      const col = app.findCollectionByNameOrId(nome)
      for (const r of REGRAS) {
        const atual = col[r]
        if (!atual || String(atual).indexOf("'orcamentos'") >= 0) continue
        const regra = String(atual)
        if (CAMPO_DONO[nome]) {
          // criado_por é gravado pelo servidor depois desta conferência
          if (nome === 'orcamentos' && r === 'createRule') continue
          let nova = regra.split(LOGADO).join(dono(CAMPO_DONO[nome]))
          if (r === 'updateRule' && PAI[nome])
            nova = `(${nova}) && (${NAO} || @request.body.${PAI[nome]}:changed = false)`
          col[r] = nova
        } else if (SO_LEITURA.indexOf(nome) >= 0 && (r === 'listRule' || r === 'viewRule')) {
          continue
        } else {
          col[r] = fechar(regra)
        }
      }
      app.save(col)
    }
  },
  (app) => {
    // Sem volta automática: reabrir regras de acesso exige decisão. Só desativa o perfil.
    app.db().newQuery("UPDATE users SET active = 0 WHERE role = 'orcamentos'").execute()
  },
)
