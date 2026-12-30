/**
 * 0163 — corte a laser e chapas decorativas nos orçamentos.
 *
 * Só cria duas coleções novas; nada do que existe muda.
 * O custo fica fora de orcamento_itens de propósito: aquela coleção é lida pelo
 * link público do cliente. Estas aqui só abrem para quem fez login.
 */
migrate(
  (app) => {
    const logado = "@request.auth.id != ''"
    const escreve = "@request.auth.id != '' && @request.auth.role != 'visualizador'"
    const datas = [
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
      { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
    ]
    app.save(
      new Collection({
        name: 'laser_config',
        type: 'base',
        listRule: logado,
        viewRule: logado,
        createRule: escreve,
        updateRule: escreve,
        deleteRule: null,
        fields: [
          { name: 'chave', type: 'text', required: true, max: 40 },
          { name: 'valores', type: 'json', maxSize: 200000 },
          ...datas,
        ],
        indexes: ['CREATE UNIQUE INDEX idx_laser_config_chave ON laser_config (chave)'],
      }),
    )
    app.save(
      new Collection({
        name: 'orcamento_itens_laser',
        type: 'base',
        listRule: logado,
        viewRule: logado,
        createRule: escreve,
        updateRule: escreve,
        deleteRule: escreve,
        fields: [
          {
            name: 'item',
            type: 'relation',
            required: true,
            collectionId: app.findCollectionByNameOrId('orcamento_itens').id,
            cascadeDelete: true,
            maxSelect: 1,
          },
          { name: 'dados', type: 'json', maxSize: 200000 },
          { name: 'custo_unitario', type: 'number', min: 0 },
          ...datas,
        ],
        indexes: [
          'CREATE UNIQUE INDEX idx_orcamento_itens_laser_item ON orcamento_itens_laser (item)',
        ],
      }),
    )
  },
  (app) => {
    app.delete(app.findCollectionByNameOrId('orcamento_itens_laser'))
    app.delete(app.findCollectionByNameOrId('laser_config'))
  },
)
