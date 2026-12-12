/**
 * 0161 — Lucro por venda, registro diário (ETAPA 6, fase 1).
 *
 * - lucro_vendas: cada linha = um SKU de um pedido de um canal. Chega pela
 *   integração com a rotina do Bling (rota com chave) ou por planilha. O lucro
 *   é calculado e CONGELADO no servidor (hook pocketbase/hooks/lucro_vendas.js)
 *   a partir da precificação aprovada do produto no canal; vendas pendentes
 *   (SKU sem vínculo, sem preço, modalidade a escolher, canal desconhecido) são
 *   recalculadas quando a pendência é resolvida.
 * - integracao_chaves: chaves de acesso da integração (só o hash é guardado).
 * - prec_precificacoes.em_uso: qual modalidade aprovada vale para as vendas
 *   quando há mais de uma aprovada para o mesmo produto e canal.
 */
migrate(
  (app) => {
    const canais = app.findCollectionByNameOrId('prec_canais')
    const produtos = app.findCollectionByNameOrId('prec_produtos')
    const precificacoes = app.findCollectionByNameOrId('prec_precificacoes')
    const modalidades = app.findCollectionByNameOrId('prec_canal_modalidades')
    const users = app.findCollectionByNameOrId('users')

    const vendas = new Collection({
      type: 'base',
      name: 'lucro_vendas',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      // Gravação só pelas rotas do servidor (integração, importação, vínculo).
      createRule: null,
      updateRule: null,
      deleteRule: "@request.auth.role = 'admin'",
      fields: [
        { name: 'chave', type: 'text', required: true, max: 400 },
        { name: 'data_venda', type: 'date', required: true },
        { name: 'canal_nome', type: 'text', required: true, max: 120 },
        {
          name: 'canal',
          type: 'relation',
          maxSelect: 1,
          collectionId: canais.id,
          cascadeDelete: false,
        },
        { name: 'pedido', type: 'text', required: true, max: 120 },
        { name: 'sku_canal', type: 'text', required: true, max: 120 },
        { name: 'quantidade', type: 'number', required: true, min: 1, onlyInt: true },
        {
          name: 'produto',
          type: 'relation',
          maxSelect: 1,
          collectionId: produtos.id,
          cascadeDelete: false,
        },
        {
          name: 'precificacao',
          type: 'relation',
          maxSelect: 1,
          collectionId: precificacoes.id,
          cascadeDelete: false,
        },
        {
          name: 'modalidade',
          type: 'relation',
          maxSelect: 1,
          collectionId: modalidades.id,
          cascadeDelete: false,
        },
        { name: 'preco_unitario', type: 'number' },
        { name: 'lucro_unitario', type: 'number' },
        { name: 'lucro_total', type: 'number' },
        {
          name: 'situacao',
          type: 'select',
          required: true,
          maxSelect: 1,
          values: ['ok', 'sem_vinculo', 'sem_preco', 'escolher_modalidade', 'canal_desconhecido'],
        },
        {
          name: 'origem',
          type: 'select',
          required: true,
          maxSelect: 1,
          values: ['integracao', 'planilha'],
        },
        { name: 'calculado_em', type: 'date' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_lucro_vendas_chave ON lucro_vendas (chave)',
        'CREATE INDEX idx_lucro_vendas_data ON lucro_vendas (data_venda)',
        'CREATE INDEX idx_lucro_vendas_situacao ON lucro_vendas (situacao)',
        'CREATE INDEX idx_lucro_vendas_produto ON lucro_vendas (produto)',
        'CREATE INDEX idx_lucro_vendas_canal ON lucro_vendas (canal)',
      ],
    })
    app.save(vendas)

    const chaves = new Collection({
      type: 'base',
      name: 'integracao_chaves',
      listRule: "@request.auth.role = 'admin'",
      viewRule: "@request.auth.role = 'admin'",
      // Criar só pela rota (gera a chave e guarda só o hash).
      createRule: null,
      updateRule: "@request.auth.role = 'admin'",
      deleteRule: "@request.auth.role = 'admin'",
      fields: [
        { name: 'nome', type: 'text', required: true, max: 120 },
        { name: 'prefixo', type: 'text', required: true, max: 12 },
        { name: 'chave_hash', type: 'text', required: true, hidden: true, max: 128 },
        { name: 'ativo', type: 'bool' },
        { name: 'ultimo_uso', type: 'date' },
        {
          name: 'criado_por',
          type: 'relation',
          maxSelect: 1,
          collectionId: users.id,
          cascadeDelete: false,
        },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: ['CREATE UNIQUE INDEX idx_integracao_chaves_hash ON integracao_chaves (chave_hash)'],
    })
    app.save(chaves)

    precificacoes.fields.add(new BoolField({ name: 'em_uso', required: false }))
    app.save(precificacoes)
  },
  (app) => {
    const precificacoes = app.findCollectionByNameOrId('prec_precificacoes')
    precificacoes.fields.removeByName('em_uso')
    app.save(precificacoes)
    for (const nome of ['lucro_vendas', 'integracao_chaves']) {
      try {
        app.delete(app.findCollectionByNameOrId(nome))
      } catch (_) {}
    }
  },
)
