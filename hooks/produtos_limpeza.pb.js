// Exportação e limpeza de produtos (ETAPA 4 — uso único, limpeza total).
//
// GET  /backend/v1/produtos/exportar — só admin. Devolve quatro listas para a
//      planilha de backup: produtos, compostos, cenarios e kits.
// POST /backend/v1/produtos/limpar-sobras — só admin. Em UMA transação, com
//      backup em backup_remocoes (motivo "limpeza_total") antes de apagar:
//      remove registros de `produtos` sem nenhum prec_produtos com origem_id
//      igual ao seu id, e prec_triagem_grupos com menos de 2 membros.
//      NUNCA apaga produtos_base.
//
// IMPORTANTÍSSIMO (JSVM): cada callback de routerAdd roda em pool separado —
// TODA a lógica vive inline no callback. Campos JSON são lidos com
// JSON.parse(record.getString(campo) || 'null') (record.get() devolve bytes).
// Leituras paginadas até o fim, sempre com filtro parametrizado.

// GET /backend/v1/produtos/exportar
routerAdd(
  'GET',
  '/backend/v1/produtos/exportar',
  (e) => {
    const auth = e.auth
    const role = auth ? auth.get('role') : ''
    if (role !== 'admin') {
      return e.json(403, { error: 'Apenas admin pode exportar produtos.' })
    }

    function lerTudo(colecao) {
      const saida = []
      const tamanho = 500
      let pagina = 1
      for (;;) {
        let lote = []
        try {
          lote = $app.findRecordsByFilter(colecao, '', '', tamanho, (pagina - 1) * tamanho, {})
        } catch (_) {
          lote = []
        }
        if (!lote || lote.length === 0) break
        for (let i = 0; i < lote.length; i++) saida.push(lote[i])
        if (lote.length < tamanho) break
        pagina++
      }
      return saida
    }

    function lerJson(rec, campo) {
      try {
        return JSON.parse(rec.getString(campo) || 'null')
      } catch (_) {
        return null
      }
    }

    const bases = {}
    const basesLista = lerTudo('produtos_base')
    for (let i = 0; i < basesLista.length; i++) {
      bases[basesLista[i].id] = basesLista[i].getString('nome') || ''
    }

    const canais = {}
    const canaisLista = lerTudo('prec_canais')
    for (let i = 0; i < canaisLista.length; i++) {
      canais[canaisLista[i].id] = canaisLista[i].getString('nome') || ''
    }

    const precs = lerTudo('prec_produtos')
    const skuPorId = {}
    for (let i = 0; i < precs.length; i++) {
      skuPorId[precs[i].id] = precs[i].getString('sku') || ''
    }
    const produtos = []
    for (let i = 0; i < precs.length; i++) {
      const p = precs[i]
      const baseId = p.getString('base_origem') || ''
      produtos.push({
        id: p.id,
        sku: p.getString('sku') || '',
        nome: p.getString('nome') || '',
        tipo: p.getString('tipo') || '',
        status: p.getString('status') || '',
        categoria: p.getString('categoria') || '',
        marca: p.getString('marca') || '',
        custo_aquisicao_unitario: p.get('custo_aquisicao_unitario'),
        qtd_por_kit: p.get('qtd_por_kit'),
        sku_por_canal: lerJson(p, 'sku_por_canal'),
        origem_id: p.getString('origem_id') || '',
        base_origem: baseId,
        base_nome: bases[baseId] || '',
      })
    }

    const compostos = []
    const origens = lerTudo('produtos')
    for (let i = 0; i < origens.length; i++) {
      const o = origens[i]
      compostos.push({
        id: o.id,
        sku: o.getString('sku') || '',
        nome: o.getString('nome') || '',
        classificacao: o.getString('classificacao') || '',
        custo_total: o.get('custo_total'),
        base_origem: o.getString('base_origem') || '',
      })
    }

    const cenarios = []
    const cens = lerTudo('prec_precificacoes')
    for (let i = 0; i < cens.length; i++) {
      const c = cens[i]
      cenarios.push({
        sku: skuPorId[c.getString('produto')] || '',
        canal: canais[c.getString('canal')] || '',
        modalidade: c.getString('modalidade') || '',
        status: c.getString('status') || '',
        preco_aprovado: c.get('preco_aprovado'),
        aprovado_em: c.getString('aprovado_em') || '',
      })
    }

    const kits = []
    const kitsLista = lerTudo('prec_kits')
    for (let i = 0; i < kitsLista.length; i++) {
      const k = kitsLista[i]
      kits.push({
        sku_produto_pai: skuPorId[k.getString('produto_pai')] || '',
        itens: lerJson(k, 'itens'),
      })
    }

    return e.json(200, {
      produtos: produtos,
      compostos: compostos,
      cenarios: cenarios,
      kits: kits,
    })
  },
  $apis.requireAuth(),
)

// POST /backend/v1/produtos/limpar-sobras
routerAdd(
  'POST',
  '/backend/v1/produtos/limpar-sobras',
  (e) => {
    const auth = e.auth
    const role = auth ? auth.get('role') : ''
    if (role !== 'admin') {
      return e.json(403, { error: 'Apenas admin pode limpar sobras.' })
    }

    function lerTudo(app, colecao) {
      const saida = []
      const tamanho = 500
      let pagina = 1
      for (;;) {
        let lote = []
        try {
          lote = app.findRecordsByFilter(colecao, '', '', tamanho, (pagina - 1) * tamanho, {})
        } catch (_) {
          lote = []
        }
        if (!lote || lote.length === 0) break
        for (let i = 0; i < lote.length; i++) saida.push(lote[i])
        if (lote.length < tamanho) break
        pagina++
      }
      return saida
    }

    function lerJson(rec, campo) {
      try {
        return JSON.parse(rec.getString(campo) || 'null')
      } catch (_) {
        return null
      }
    }

    function gravarBackup(tx, colecao, rec) {
      const bkp = new Record($app.findCollectionByNameOrId('backup_remocoes'))
      bkp.set('origem_colecao', colecao)
      bkp.set('registro_id', rec.id)
      bkp.set('motivo', 'limpeza_total')
      let dados = { id: rec.id }
      try {
        dados = rec.publicExport()
      } catch (_) {}
      bkp.set('dados_json', JSON.stringify(dados))
      tx.save(bkp)
    }

    let produtosRemovidos = 0
    let gruposRemovidos = 0
    try {
      $app.runInTransaction(function (tx) {
        const precs = lerTudo(tx, 'prec_produtos')
        const comEspelho = {}
        for (let i = 0; i < precs.length; i++) {
          const o = precs[i].getString('origem_id') || ''
          if (o) comEspelho[o] = true
        }

        const origens = lerTudo(tx, 'produtos')
        for (let i = 0; i < origens.length; i++) {
          const p = origens[i]
          if (comEspelho[p.id]) continue
          gravarBackup(tx, 'produtos', p)
          tx.delete(p)
          produtosRemovidos++
        }

        const grupos = lerTudo(tx, 'prec_triagem_grupos')
        for (let i = 0; i < grupos.length; i++) {
          const g = grupos[i]
          const membros = lerJson(g, 'membros')
          const quantidade = Array.isArray(membros) ? membros.length : 0
          if (quantidade >= 2) continue
          gravarBackup(tx, 'prec_triagem_grupos', g)
          tx.delete(g)
          gruposRemovidos++
        }
      })
    } catch (_) {
      return e.json(500, { error: 'Falha ao limpar sobras. Nada foi apagado.' })
    }

    return e.json(200, {
      produtos_removidos: produtosRemovidos,
      grupos_removidos: gruposRemovidos,
    })
  },
  $apis.requireAuth(),
)
