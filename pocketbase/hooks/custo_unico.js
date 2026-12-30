// Custo único: o custo do item de base vale em todos os lugares (30/12/2026).
//
// Mudou o custo em produtos_base (Composição → Produtos Base / Insumos, ou a
// ficha do fornecedor) → na mesma transação:
//   produtos_base → produtos e prec_produtos (custo de compra da revenda e
//   linhas da composição com aquele insumo) → prec_kits (itens) → combos.
// Quando o custo final de um produto muda, as precificações APROVADAS dele
// ficam "desatualizada" (o lucro guardado nelas foi feito com o custo antigo).
//
// O passado não muda: lucro_vendas (lucro congelado), producao_produtos (custo
// do dia da compra) e orçamentos já feitos guardam o próprio valor.
//
// POST /backend/v1/custos/sincronizar — admin/gestor { simular?: boolean }:
// acerta o que já estava defasado antes deste hook e devolve
// { produtos: [{ sku, nome, antes, depois, precos }] }. simular = desfaz tudo.
//
// IMPORTANTÍSSIMO (JSVM): sem código de topo compartilhado; as cópias marcadas
// são idênticas. Mudou calcularCustoBaseProduto (src/lib/precificacao/calculo.ts)?
// Mudar custoDe aqui também: o teste compara os dois.
// Testes: pocketbase/tests/custo-unico.test.ts.

onRecordUpdate((e) => {
  // ---- custo do item de base nos produtos (cópia idêntica nos callbacks) ----
  // Grava só o que está diferente. Cada gravação aciona os hooks acima.
  function aplicarBase(app, base) {
    const custo = base.getFloat('custo_unitario')
    function lerLista(r, campo) {
      try {
        const v = JSON.parse(r.getString(campo) || '[]')
        return Array.isArray(v) ? v : []
      } catch (_) {
        return []
      }
    }
    function difere(a) {
      return Math.abs((Number(a) || 0) - custo) > 0.00001
    }
    function trocarNasLinhas(r) {
      const linhas = lerLista(r, 'composicao')
      let mudou = false
      for (let i = 0; i < linhas.length; i++) {
        const l = linhas[i] || {}
        if (l.insumo_id !== base.id || !difere(l.custo_unitario)) continue
        l.custo_unitario = custo
        mudou = true
      }
      if (mudou) r.set('composicao', linhas)
      return mudou
    }
    const filtro = 'base_origem = {:b} || composicao ~ {:b}'
    const compostos = app.findRecordsByFilter('produtos', filtro, '', 0, 0, { b: base.id })
    for (let i = 0; i < compostos.length; i++) {
      const p = compostos[i]
      let mudou = trocarNasLinhas(p)
      if (
        p.getString('classificacao') === 'revenda' &&
        p.getString('base_origem') === base.id &&
        difere(p.getFloat('custo_aquisicao'))
      ) {
        p.set('custo_aquisicao', custo)
        mudou = true
      }
      if (mudou) app.save(p)
    }
    const produtos = app.findRecordsByFilter('prec_produtos', filtro, '', 0, 0, { b: base.id })
    for (let i = 0; i < produtos.length; i++) {
      const p = produtos[i]
      let mudou = trocarNasLinhas(p)
      if (
        p.getString('tipo') === 'revenda' &&
        p.getString('base_origem') === base.id &&
        difere(p.getFloat('custo_aquisicao_unitario'))
      ) {
        p.set('custo_aquisicao_unitario', custo)
        mudou = true
      }
      if (mudou) app.save(p)
    }
    const kits = app.findRecordsByFilter('prec_kits', 'itens ~ {:b}', '', 0, 0, { b: base.id })
    for (let i = 0; i < kits.length; i++) {
      const itens = lerLista(kits[i], 'itens')
      let mudou = false
      for (let k = 0; k < itens.length; k++) {
        if (itens[k].produto_id !== base.id || !difere(itens[k].custo_unitario)) continue
        itens[k].custo_unitario = custo
        mudou = true
      }
      if (!mudou) continue
      kits[i].set('itens', itens)
      app.save(kits[i])
    }
  }
  // ---- fim do custo do item de base ----

  const mudou =
    e.record.getFloat('custo_unitario') !== e.record.original().getFloat('custo_unitario')
  if (!mudou) {
    e.next()
    return
  }
  const appOriginal = e.app
  e.app.runInTransaction((tx) => {
    e.app = tx
    e.next()
    aplicarBase(tx, e.record)
  })
  e.app = appOriginal
}, 'produtos_base')

// Composto: custo da composição e total sempre de acordo com as linhas.
onRecordUpdate((e) => {
  const rec = e.record
  const antes = rec.original()
  const campos = ['composicao', 'custo_aquisicao']
  if (campos.some((c) => rec.getString(c) !== antes.getString(c))) {
    let linhas = []
    try {
      linhas = JSON.parse(rec.getString('composicao') || '[]') || []
    } catch (_) {
      linhas = []
    }
    let soma = 0
    let perdaNaLinha = false
    let embalagem = false
    for (let i = 0; i < linhas.length; i++) {
      const l = linhas[i] || {}
      const perda = Number(l.perda_pct) || 0
      if (perda > 0) perdaNaLinha = true
      soma += (Number(l.qtd) || 0) * (1 + perda / 100) * (Number(l.custo_unitario) || 0)
      const t = [l.categoria_custo, l.categoria_nome, l.descricao].join(' ').toLowerCase()
      if (/embalagem|saco pl[aá]stico/.test(t)) embalagem = true
    }
    const global = perdaNaLinha ? 1 : 1 + rec.getFloat('perda_pct') / 100
    const revenda = rec.getString('classificacao') === 'revenda'
    let compra = revenda || linhas.length === 0 ? rec.getFloat('custo_aquisicao') : 0
    if (revenda && linhas.length === 0) compra = compra * global
    const arred = (v) => Math.round((v + Number.EPSILON) * 100) / 100
    rec.set('custo_composicao', arred(soma * global))
    rec.set(
      'custo_total',
      arred(
        compra +
          arred(soma * global) +
          (embalagem ? 0 : rec.getFloat('custo_embalagem')) +
          rec.getFloat('custo_etiqueta'),
      ),
    )
  }
  e.next()
}, 'produtos')

onRecordUpdate((e) => {
  // ---- custo do produto (cópia idêntica nos callbacks; igual a calcularCustoBaseProduto) ----
  function lerLista(r, campo) {
    try {
      const v = JSON.parse(r.getString(campo) || '[]')
      return Array.isArray(v) ? v : []
    } catch (_) {
      return []
    }
  }
  function n(v) {
    return Number(v) || 0
  }
  function arred(v) {
    return Math.round((v + Number.EPSILON) * 100) / 100
  }
  function kitDe(app, produtoId) {
    try {
      return app.findFirstRecordByFilter('prec_kits', 'produto_pai = {:p}', { p: produtoId })
    } catch (_) {
      return null
    }
  }
  function custoDe(app, prod, kitInformado) {
    const tipo = prod.getString('tipo')
    const linhas = lerLista(prod, 'composicao')
    const compra = prod.getFloat('custo_aquisicao_unitario')
    let direto = 0
    let perdaNaLinha = false
    function somarLinhas() {
      for (let i = 0; i < linhas.length; i++) {
        const l = linhas[i] || {}
        if (n(l.perda_pct) > 0) perdaNaLinha = true
        direto += n(l.qtd) * (1 + n(l.perda_pct) / 100) * n(l.custo_unitario)
      }
    }
    if (tipo === 'kit' || tipo === 'combo') {
      const kit = kitInformado || kitDe(app, prod.id)
      const itens = kit ? lerLista(kit, 'itens') : []
      for (let i = 0; i < itens.length; i++) {
        const it = itens[i] || {}
        if (n(it.perda_pct) > 0) perdaNaLinha = true
        direto += (n(it.qtd_efetiva) || 1) * (1 + n(it.perda_pct) / 100) * n(it.custo_unitario)
      }
      somarLinhas()
      const extras = kit ? lerLista(kit, 'custos_adicionais') : []
      for (let i = 0; i < extras.length; i++) direto += n((extras[i] || {}).valor)
    } else if (tipo === 'fabricacao_propria') {
      if (linhas.length > 0) somarLinhas()
      else direto = compra
    } else {
      // Revenda: a compra entra uma vez só, pelo campo ou por uma linha espelho.
      const espelho = linhas.some((l) => {
        const t = [l.descricao, l.categoria_custo, l.categoria_nome].map((x) =>
          String(x || '').toLowerCase(),
        )
        const igual =
          compra > 0 &&
          Math.abs(n(l.custo_unitario) - compra) < 0.001 &&
          Math.abs(n(l.qtd) * (1 + n(l.perda_pct) / 100) - 1) < 0.001
        return (
          igual ||
          t[0].indexOf('compra do produto') !== -1 ||
          t.some(
            (x) =>
              x.indexOf('aquisi') !== -1 ||
              x.indexOf('matéria-prima') !== -1 ||
              x.indexOf('materia-prima') !== -1,
          )
        )
      })
      if (!espelho) direto = compra
      somarLinhas()
      const despesas = lerLista(prod, 'despesas_compra')
      for (let i = 0; i < despesas.length; i++) direto += n((despesas[i] || {}).valor)
    }
    if (!perdaNaLinha) direto = direto * (1 + n(prod.getFloat('perda_pct')) / 100)
    const temEmbalagem = linhas.some((l) => {
      const cat = (
        String(l.categoria_custo || '') +
        ' ' +
        String(l.categoria_nome || '')
      ).toLowerCase()
      const d = String(l.descricao || '').toLowerCase()
      return (
        cat.indexOf('embalagem') !== -1 ||
        d.indexOf('embalagem') !== -1 ||
        d.indexOf('saco plastico') !== -1 ||
        d.indexOf('saco plástico') !== -1
      )
    })
    return arred(
      direto +
        (temEmbalagem ? 0 : prod.getFloat('custo_adicional_embalagem')) +
        prod.getFloat('custo_etiqueta'),
    )
  }
  // ---- fim do custo do produto ----
  // ---- repasse do custo (cópia idêntica nos callbacks) ----
  // O custo do produto mudou: o preço aprovado dele pede nova aprovação e os
  // kits e combos que o têm como item recebem o custo novo (o hook de prec_kits
  // segue a corrente). Rascunhos, vendas e orçamentos já feitos não mudam.
  function repassar(app, prod, custo) {
    const aprovadas = app.findRecordsByFilter(
      'prec_precificacoes',
      "produto = {:p} && status = 'aprovada'",
      '',
      0,
      0,
      { p: prod.id },
    )
    for (let i = 0; i < aprovadas.length; i++) {
      aprovadas[i].set('status', 'desatualizada')
      app.save(aprovadas[i])
    }
    const kits = app.findRecordsByFilter('prec_kits', 'itens ~ {:p}', '', 0, 0, { p: prod.id })
    for (let i = 0; i < kits.length; i++) {
      if (kits[i].getString('produto_pai') === prod.id) continue
      const itens = lerLista(kits[i], 'itens')
      let mudou = false
      for (let k = 0; k < itens.length; k++) {
        if (itens[k].produto_id !== prod.id || arred(n(itens[k].custo_unitario)) === custo) continue
        itens[k].custo_unitario = custo
        mudou = true
      }
      if (!mudou) continue
      kits[i].set('itens', itens)
      app.save(kits[i])
    }
  }
  // ---- fim do repasse ----

  const antes = custoDe(e.app, e.record.original())
  const depois = custoDe(e.app, e.record)
  if (antes === depois) {
    e.next()
    return
  }
  const appOriginal = e.app
  e.app.runInTransaction((tx) => {
    e.app = tx
    e.next()
    repassar(tx, e.record, depois)
  })
  e.app = appOriginal
}, 'prec_produtos')

onRecordUpdate((e) => {
  // ---- custo do produto (cópia idêntica nos callbacks; igual a calcularCustoBaseProduto) ----
  function lerLista(r, campo) {
    try {
      const v = JSON.parse(r.getString(campo) || '[]')
      return Array.isArray(v) ? v : []
    } catch (_) {
      return []
    }
  }
  function n(v) {
    return Number(v) || 0
  }
  function arred(v) {
    return Math.round((v + Number.EPSILON) * 100) / 100
  }
  function kitDe(app, produtoId) {
    try {
      return app.findFirstRecordByFilter('prec_kits', 'produto_pai = {:p}', { p: produtoId })
    } catch (_) {
      return null
    }
  }
  function custoDe(app, prod, kitInformado) {
    const tipo = prod.getString('tipo')
    const linhas = lerLista(prod, 'composicao')
    const compra = prod.getFloat('custo_aquisicao_unitario')
    let direto = 0
    let perdaNaLinha = false
    function somarLinhas() {
      for (let i = 0; i < linhas.length; i++) {
        const l = linhas[i] || {}
        if (n(l.perda_pct) > 0) perdaNaLinha = true
        direto += n(l.qtd) * (1 + n(l.perda_pct) / 100) * n(l.custo_unitario)
      }
    }
    if (tipo === 'kit' || tipo === 'combo') {
      const kit = kitInformado || kitDe(app, prod.id)
      const itens = kit ? lerLista(kit, 'itens') : []
      for (let i = 0; i < itens.length; i++) {
        const it = itens[i] || {}
        if (n(it.perda_pct) > 0) perdaNaLinha = true
        direto += (n(it.qtd_efetiva) || 1) * (1 + n(it.perda_pct) / 100) * n(it.custo_unitario)
      }
      somarLinhas()
      const extras = kit ? lerLista(kit, 'custos_adicionais') : []
      for (let i = 0; i < extras.length; i++) direto += n((extras[i] || {}).valor)
    } else if (tipo === 'fabricacao_propria') {
      if (linhas.length > 0) somarLinhas()
      else direto = compra
    } else {
      // Revenda: a compra entra uma vez só, pelo campo ou por uma linha espelho.
      const espelho = linhas.some((l) => {
        const t = [l.descricao, l.categoria_custo, l.categoria_nome].map((x) =>
          String(x || '').toLowerCase(),
        )
        const igual =
          compra > 0 &&
          Math.abs(n(l.custo_unitario) - compra) < 0.001 &&
          Math.abs(n(l.qtd) * (1 + n(l.perda_pct) / 100) - 1) < 0.001
        return (
          igual ||
          t[0].indexOf('compra do produto') !== -1 ||
          t.some(
            (x) =>
              x.indexOf('aquisi') !== -1 ||
              x.indexOf('matéria-prima') !== -1 ||
              x.indexOf('materia-prima') !== -1,
          )
        )
      })
      if (!espelho) direto = compra
      somarLinhas()
      const despesas = lerLista(prod, 'despesas_compra')
      for (let i = 0; i < despesas.length; i++) direto += n((despesas[i] || {}).valor)
    }
    if (!perdaNaLinha) direto = direto * (1 + n(prod.getFloat('perda_pct')) / 100)
    const temEmbalagem = linhas.some((l) => {
      const cat = (
        String(l.categoria_custo || '') +
        ' ' +
        String(l.categoria_nome || '')
      ).toLowerCase()
      const d = String(l.descricao || '').toLowerCase()
      return (
        cat.indexOf('embalagem') !== -1 ||
        d.indexOf('embalagem') !== -1 ||
        d.indexOf('saco plastico') !== -1 ||
        d.indexOf('saco plástico') !== -1
      )
    })
    return arred(
      direto +
        (temEmbalagem ? 0 : prod.getFloat('custo_adicional_embalagem')) +
        prod.getFloat('custo_etiqueta'),
    )
  }
  // ---- fim do custo do produto ----
  // ---- repasse do custo (cópia idêntica nos callbacks) ----
  // O custo do produto mudou: o preço aprovado dele pede nova aprovação e os
  // kits e combos que o têm como item recebem o custo novo (o hook de prec_kits
  // segue a corrente). Rascunhos, vendas e orçamentos já feitos não mudam.
  function repassar(app, prod, custo) {
    const aprovadas = app.findRecordsByFilter(
      'prec_precificacoes',
      "produto = {:p} && status = 'aprovada'",
      '',
      0,
      0,
      { p: prod.id },
    )
    for (let i = 0; i < aprovadas.length; i++) {
      aprovadas[i].set('status', 'desatualizada')
      app.save(aprovadas[i])
    }
    const kits = app.findRecordsByFilter('prec_kits', 'itens ~ {:p}', '', 0, 0, { p: prod.id })
    for (let i = 0; i < kits.length; i++) {
      if (kits[i].getString('produto_pai') === prod.id) continue
      const itens = lerLista(kits[i], 'itens')
      let mudou = false
      for (let k = 0; k < itens.length; k++) {
        if (itens[k].produto_id !== prod.id || arred(n(itens[k].custo_unitario)) === custo) continue
        itens[k].custo_unitario = custo
        mudou = true
      }
      if (!mudou) continue
      kits[i].set('itens', itens)
      app.save(kits[i])
    }
  }
  // ---- fim do repasse ----

  let pai = null
  try {
    pai = e.app.findRecordById('prec_produtos', e.record.getString('produto_pai'))
  } catch (_) {
    pai = null
  }
  const antes = pai ? custoDe(e.app, pai, e.record.original()) : 0
  const depois = pai ? custoDe(e.app, pai, e.record) : 0
  if (antes === depois) {
    e.next()
    return
  }
  const appOriginal = e.app
  e.app.runInTransaction((tx) => {
    e.app = tx
    e.next()
    repassar(tx, pai, depois)
  })
  e.app = appOriginal
}, 'prec_kits')

routerAdd(
  'POST',
  '/backend/v1/custos/sincronizar',
  (e) => {
    // ---- custo do produto (cópia idêntica nos callbacks; igual a calcularCustoBaseProduto) ----
    function lerLista(r, campo) {
      try {
        const v = JSON.parse(r.getString(campo) || '[]')
        return Array.isArray(v) ? v : []
      } catch (_) {
        return []
      }
    }
    function n(v) {
      return Number(v) || 0
    }
    function arred(v) {
      return Math.round((v + Number.EPSILON) * 100) / 100
    }
    function kitDe(app, produtoId) {
      try {
        return app.findFirstRecordByFilter('prec_kits', 'produto_pai = {:p}', { p: produtoId })
      } catch (_) {
        return null
      }
    }
    function custoDe(app, prod, kitInformado) {
      const tipo = prod.getString('tipo')
      const linhas = lerLista(prod, 'composicao')
      const compra = prod.getFloat('custo_aquisicao_unitario')
      let direto = 0
      let perdaNaLinha = false
      function somarLinhas() {
        for (let i = 0; i < linhas.length; i++) {
          const l = linhas[i] || {}
          if (n(l.perda_pct) > 0) perdaNaLinha = true
          direto += n(l.qtd) * (1 + n(l.perda_pct) / 100) * n(l.custo_unitario)
        }
      }
      if (tipo === 'kit' || tipo === 'combo') {
        const kit = kitInformado || kitDe(app, prod.id)
        const itens = kit ? lerLista(kit, 'itens') : []
        for (let i = 0; i < itens.length; i++) {
          const it = itens[i] || {}
          if (n(it.perda_pct) > 0) perdaNaLinha = true
          direto += (n(it.qtd_efetiva) || 1) * (1 + n(it.perda_pct) / 100) * n(it.custo_unitario)
        }
        somarLinhas()
        const extras = kit ? lerLista(kit, 'custos_adicionais') : []
        for (let i = 0; i < extras.length; i++) direto += n((extras[i] || {}).valor)
      } else if (tipo === 'fabricacao_propria') {
        if (linhas.length > 0) somarLinhas()
        else direto = compra
      } else {
        // Revenda: a compra entra uma vez só, pelo campo ou por uma linha espelho.
        const espelho = linhas.some((l) => {
          const t = [l.descricao, l.categoria_custo, l.categoria_nome].map((x) =>
            String(x || '').toLowerCase(),
          )
          const igual =
            compra > 0 &&
            Math.abs(n(l.custo_unitario) - compra) < 0.001 &&
            Math.abs(n(l.qtd) * (1 + n(l.perda_pct) / 100) - 1) < 0.001
          return (
            igual ||
            t[0].indexOf('compra do produto') !== -1 ||
            t.some(
              (x) =>
                x.indexOf('aquisi') !== -1 ||
                x.indexOf('matéria-prima') !== -1 ||
                x.indexOf('materia-prima') !== -1,
            )
          )
        })
        if (!espelho) direto = compra
        somarLinhas()
        const despesas = lerLista(prod, 'despesas_compra')
        for (let i = 0; i < despesas.length; i++) direto += n((despesas[i] || {}).valor)
      }
      if (!perdaNaLinha) direto = direto * (1 + n(prod.getFloat('perda_pct')) / 100)
      const temEmbalagem = linhas.some((l) => {
        const cat = (
          String(l.categoria_custo || '') +
          ' ' +
          String(l.categoria_nome || '')
        ).toLowerCase()
        const d = String(l.descricao || '').toLowerCase()
        return (
          cat.indexOf('embalagem') !== -1 ||
          d.indexOf('embalagem') !== -1 ||
          d.indexOf('saco plastico') !== -1 ||
          d.indexOf('saco plástico') !== -1
        )
      })
      return arred(
        direto +
          (temEmbalagem ? 0 : prod.getFloat('custo_adicional_embalagem')) +
          prod.getFloat('custo_etiqueta'),
      )
    }
    // ---- fim do custo do produto ----
    // ---- custo do item de base nos produtos (cópia idêntica nos callbacks) ----
    // Grava só o que está diferente. Cada gravação aciona os hooks acima.
    function aplicarBase(app, base) {
      const custo = base.getFloat('custo_unitario')
      function lerLista(r, campo) {
        try {
          const v = JSON.parse(r.getString(campo) || '[]')
          return Array.isArray(v) ? v : []
        } catch (_) {
          return []
        }
      }
      function difere(a) {
        return Math.abs((Number(a) || 0) - custo) > 0.00001
      }
      function trocarNasLinhas(r) {
        const linhas = lerLista(r, 'composicao')
        let mudou = false
        for (let i = 0; i < linhas.length; i++) {
          const l = linhas[i] || {}
          if (l.insumo_id !== base.id || !difere(l.custo_unitario)) continue
          l.custo_unitario = custo
          mudou = true
        }
        if (mudou) r.set('composicao', linhas)
        return mudou
      }
      const filtro = 'base_origem = {:b} || composicao ~ {:b}'
      const compostos = app.findRecordsByFilter('produtos', filtro, '', 0, 0, { b: base.id })
      for (let i = 0; i < compostos.length; i++) {
        const p = compostos[i]
        let mudou = trocarNasLinhas(p)
        if (
          p.getString('classificacao') === 'revenda' &&
          p.getString('base_origem') === base.id &&
          difere(p.getFloat('custo_aquisicao'))
        ) {
          p.set('custo_aquisicao', custo)
          mudou = true
        }
        if (mudou) app.save(p)
      }
      const produtos = app.findRecordsByFilter('prec_produtos', filtro, '', 0, 0, { b: base.id })
      for (let i = 0; i < produtos.length; i++) {
        const p = produtos[i]
        let mudou = trocarNasLinhas(p)
        if (
          p.getString('tipo') === 'revenda' &&
          p.getString('base_origem') === base.id &&
          difere(p.getFloat('custo_aquisicao_unitario'))
        ) {
          p.set('custo_aquisicao_unitario', custo)
          mudou = true
        }
        if (mudou) app.save(p)
      }
      const kits = app.findRecordsByFilter('prec_kits', 'itens ~ {:b}', '', 0, 0, { b: base.id })
      for (let i = 0; i < kits.length; i++) {
        const itens = lerLista(kits[i], 'itens')
        let mudou = false
        for (let k = 0; k < itens.length; k++) {
          if (itens[k].produto_id !== base.id || !difere(itens[k].custo_unitario)) continue
          itens[k].custo_unitario = custo
          mudou = true
        }
        if (!mudou) continue
        kits[i].set('itens', itens)
        app.save(kits[i])
      }
    }
    // ---- fim do custo do item de base ----

    const role = e.auth ? e.auth.getString('role') : ''
    if (role !== 'admin' && role !== 'gestor') {
      return e.json(403, { error: 'Apenas admin ou gestor.' })
    }
    const simular = (e.requestInfo().body || {}).simular === true
    const DESFAZER = 'simulacao-de-custos'
    const produtos = []
    try {
      $app.runInTransaction((tx) => {
        const antes = {}
        const aprovadas = {}
        const lista = tx.findRecordsByFilter('prec_produtos', "status != 'inativo'", 'sku', 0, 0)
        for (let i = 0; i < lista.length; i++) antes[lista[i].id] = custoDe(tx, lista[i])
        const precs = tx.findRecordsByFilter('prec_precificacoes', "status = 'aprovada'", '', 0, 0)
        for (let i = 0; i < precs.length; i++) {
          const p = precs[i].getString('produto')
          aprovadas[p] = (aprovadas[p] || 0) + 1
        }

        const bases = tx.findRecordsByFilter('produtos_base', '', '', 0, 0)
        for (let i = 0; i < bases.length; i++) aplicarBase(tx, bases[i])

        // Itens de kit que são produtos (não itens de base). Combos podem
        // conter kits: repete até nada mudar.
        for (let volta = 0; volta < 5; volta++) {
          let mudouAlgum = false
          const kits = tx.findRecordsByFilter('prec_kits', '', '', 0, 0)
          for (let i = 0; i < kits.length; i++) {
            const itens = lerLista(kits[i], 'itens')
            let mudou = false
            for (let k = 0; k < itens.length; k++) {
              let prod = null
              try {
                prod = tx.findRecordById('prec_produtos', String(itens[k].produto_id || ''))
              } catch (_) {
                continue
              }
              const custo = custoDe(tx, prod)
              if (arred(n(itens[k].custo_unitario)) === custo) continue
              itens[k].custo_unitario = custo
              mudou = true
            }
            if (!mudou) continue
            kits[i].set('itens', itens)
            tx.save(kits[i])
            mudouAlgum = true
          }
          if (!mudouAlgum) break
        }

        for (let i = 0; i < lista.length; i++) {
          const atual = tx.findRecordById('prec_produtos', lista[i].id)
          const depois = custoDe(tx, atual)
          if (depois === antes[atual.id]) continue
          produtos.push({
            sku: atual.getString('sku'),
            nome: atual.getString('nome'),
            antes: antes[atual.id],
            depois: depois,
            precos: aprovadas[atual.id] || 0,
          })
        }
        if (simular) throw new Error(DESFAZER)
      })
    } catch (err) {
      if (!simular || String((err && err.message) || err).indexOf(DESFAZER) === -1) throw err
    }
    return e.json(200, { simulado: simular, produtos: produtos })
  },
  $apis.requireAuth(),
)
