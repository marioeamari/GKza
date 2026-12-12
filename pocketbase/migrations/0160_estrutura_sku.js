/**
 * 0160 — Estrutura nova de produtos e SKU automático (ETAPA 5, fase 1).
 *
 * SKU = TEMA-TIPO[-Mnn][-Qnn]. O formato é fixo; as quatro partes são
 * cadastros livres do usuário (tela "Códigos do SKU"):
 *   - prod_temas        (codigo 2–8 A-Z/0-9; o tema LIVRE nasce aqui)
 *   - prod_tipos        (codigo 4–5 letras; 7 tipos iniciais)
 *   - prod_modelos      (por tema: numero 1–99, nome, imagem da arte)
 *   - prod_quantidades  (tamanhos de pacote aceitos no tema LIVRE)
 * prec_produtos ganha: tema, tipo_produto, modelo_num, curva, fora_padrao.
 *
 * A regra do SKU e as travas ficam em pocketbase/hooks/sku_produtos.js.
 * Testes: pocketbase/tests/produtos-sku.test.ts e sku-cadastros.test.ts.
 */
migrate(
  (app) => {
    const REGRA_LER = "@request.auth.id != ''"
    const REGRA_EDITAR = "@request.auth.role = 'admin' || @request.auth.role = 'gestor'"
    const REGRA_EXCLUIR = "@request.auth.role = 'admin'"

    // ---------------- prod_temas ----------------
    const temas = new Collection({
      type: 'base',
      name: 'prod_temas',
      listRule: REGRA_LER,
      viewRule: REGRA_LER,
      createRule: REGRA_EDITAR,
      updateRule: REGRA_EDITAR,
      deleteRule: REGRA_EXCLUIR,
      fields: [
        {
          name: 'codigo',
          type: 'text',
          required: true,
          min: 2,
          max: 8,
          pattern: '^[A-Z0-9]{2,8}$',
        },
        { name: 'nome', type: 'text', required: true, max: 120 },
        { name: 'ativo', type: 'bool' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: ['CREATE UNIQUE INDEX idx_prod_temas_codigo ON prod_temas (codigo)'],
    })
    app.save(temas)

    // ---------------- prod_tipos ----------------
    const tipos = new Collection({
      type: 'base',
      name: 'prod_tipos',
      listRule: REGRA_LER,
      viewRule: REGRA_LER,
      createRule: REGRA_EDITAR,
      updateRule: REGRA_EDITAR,
      deleteRule: REGRA_EXCLUIR,
      fields: [
        { name: 'codigo', type: 'text', required: true, min: 4, max: 5, pattern: '^[A-Z]{4,5}$' },
        { name: 'nome', type: 'text', required: true, max: 120 },
        { name: 'peca', type: 'select', required: true, maxSelect: 1, values: ['rosto', 'banho'] },
        {
          name: 'origem',
          type: 'select',
          required: true,
          maxSelect: 1,
          values: ['fornecedor', 'catalogo', 'personalizado'],
        },
        { name: 'gramatura_gm2', type: 'number', min: 0, onlyInt: true },
        { name: 'tem_modelo', type: 'bool' },
        { name: 'exige_arte_cliente', type: 'bool' },
        { name: 'ativo', type: 'bool' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: ['CREATE UNIQUE INDEX idx_prod_tipos_codigo ON prod_tipos (codigo)'],
    })
    app.save(tipos)

    // ---------------- prod_modelos ----------------
    const modelos = new Collection({
      type: 'base',
      name: 'prod_modelos',
      listRule: REGRA_LER,
      viewRule: REGRA_LER,
      createRule: REGRA_EDITAR,
      updateRule: REGRA_EDITAR,
      deleteRule: REGRA_EXCLUIR,
      fields: [
        {
          name: 'tema',
          type: 'relation',
          required: true,
          maxSelect: 1,
          collectionId: temas.id,
          cascadeDelete: false,
        },
        { name: 'numero', type: 'number', required: true, min: 1, max: 99, onlyInt: true },
        { name: 'nome', type: 'text', required: true, max: 120 },
        {
          name: 'imagem',
          type: 'file',
          maxSelect: 1,
          maxSize: 5242880,
          mimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
        },
        { name: 'ativo', type: 'bool' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: ['CREATE UNIQUE INDEX idx_prod_modelos_tema_numero ON prod_modelos (tema, numero)'],
    })
    app.save(modelos)

    // ---------------- prod_quantidades ----------------
    const quantidades = new Collection({
      type: 'base',
      name: 'prod_quantidades',
      listRule: REGRA_LER,
      viewRule: REGRA_LER,
      createRule: REGRA_EDITAR,
      updateRule: REGRA_EDITAR,
      deleteRule: REGRA_EXCLUIR,
      fields: [
        { name: 'numero', type: 'number', required: true, min: 1, max: 99, onlyInt: true },
        { name: 'ativo', type: 'bool' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: ['CREATE UNIQUE INDEX idx_prod_quantidades_numero ON prod_quantidades (numero)'],
    })
    app.save(quantidades)

    // ---------------- prec_produtos: campos novos ----------------
    const prec = app.findCollectionByNameOrId('prec_produtos')
    prec.fields.add(
      new RelationField({
        name: 'tema',
        required: false,
        maxSelect: 1,
        collectionId: temas.id,
        cascadeDelete: false,
      }),
    )
    prec.fields.add(
      new RelationField({
        name: 'tipo_produto',
        required: false,
        maxSelect: 1,
        collectionId: tipos.id,
        cascadeDelete: false,
      }),
    )
    prec.fields.add(
      new NumberField({ name: 'modelo_num', required: false, min: 1, max: 99, onlyInt: true }),
    )
    prec.fields.add(
      new SelectField({ name: 'curva', required: false, maxSelect: 1, values: ['A', 'B', 'C'] }),
    )
    prec.fields.add(new BoolField({ name: 'fora_padrao', required: false }))
    // SKU único só quando preenchido (índice UNIQUE trata vazios como duplicados).
    prec.indexes = (prec.indexes || []).filter(
      (sql) =>
        String(sql).indexOf('idx_prec_produtos_sku_unico ') === -1 &&
        String(sql).indexOf('idx_prec_produtos_tema ') === -1 &&
        String(sql).indexOf('idx_prec_produtos_tipo_produto ') === -1,
    )
    prec.indexes.push(
      "CREATE UNIQUE INDEX idx_prec_produtos_sku_unico ON prec_produtos (sku) WHERE sku != ''",
    )
    prec.indexes.push('CREATE INDEX idx_prec_produtos_tema ON prec_produtos (tema)')
    prec.indexes.push('CREATE INDEX idx_prec_produtos_tipo_produto ON prec_produtos (tipo_produto)')
    app.save(prec)

    // ---------------- dados iniciais ----------------
    const livre = new Record(temas)
    livre.set('codigo', 'LIVRE')
    livre.set('nome', 'Genérico sem tema')
    livre.set('ativo', true)
    app.save(livre)

    const tiposIniciais = [
      ['RLEVE', 'Rosto pronta do fornecedor', 'rosto', 'fornecedor', 0, true, false],
      ['RPERS', 'Rosto personalizada (arte do cliente)', 'rosto', 'personalizado', 0, false, true],
      ['BLEVE', 'Banho pronta do fornecedor', 'banho', 'fornecedor', 200, true, false],
      ['BPESA', 'Banho modelo de catálogo', 'banho', 'catalogo', 280, true, false],
      [
        'BPERS',
        'Banho personalizada (arte do cliente)',
        'banho',
        'personalizado',
        280,
        false,
        true,
      ],
      ['BISA', 'Banho Isa (lisa)', 'banho', 'fornecedor', 0, false, false],
      ['BALUR', 'Banho Allure (lisa)', 'banho', 'fornecedor', 0, false, false],
    ]
    for (let i = 0; i < tiposIniciais.length; i++) {
      const t = tiposIniciais[i]
      const r = new Record(tipos)
      r.set('codigo', t[0])
      r.set('nome', t[1])
      r.set('peca', t[2])
      r.set('origem', t[3])
      if (t[4]) r.set('gramatura_gm2', t[4])
      r.set('tem_modelo', t[5])
      r.set('exige_arte_cliente', t[6])
      r.set('ativo', true)
      app.save(r)
    }

    const qtds = [1, 2, 3, 4, 5, 6, 10, 12, 15, 20, 25, 30, 35, 40, 45, 50]
    for (let i = 0; i < qtds.length; i++) {
      const r = new Record(quantidades)
      r.set('numero', qtds[i])
      r.set('ativo', true)
      app.save(r)
    }
  },
  (app) => {
    const prec = app.findCollectionByNameOrId('prec_produtos')
    const nomes = ['tema', 'tipo_produto', 'modelo_num', 'curva', 'fora_padrao']
    for (let i = 0; i < nomes.length; i++) prec.fields.removeByName(nomes[i])
    prec.indexes = (prec.indexes || []).filter(
      (sql) =>
        String(sql).indexOf('idx_prec_produtos_sku_unico ') === -1 &&
        String(sql).indexOf('idx_prec_produtos_tema ') === -1 &&
        String(sql).indexOf('idx_prec_produtos_tipo_produto ') === -1,
    )
    app.save(prec)
    const colecoes = ['prod_modelos', 'prod_quantidades', 'prod_tipos', 'prod_temas']
    for (let i = 0; i < colecoes.length; i++) {
      try {
        app.delete(app.findCollectionByNameOrId(colecoes[i]))
      } catch (_) {}
    }
  },
)
