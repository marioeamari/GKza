// Lucro por venda, registro diário — ETAPA 6, fase 1 (migration 0161).
//
// lucro_vendas (onRecordCreate / onRecordUpdate, eventos de modelo: valem para
// qualquer gravação, inclusive pelas rotas): a cada venda nova, e a cada
// regravação de venda que ainda não está "ok", o servidor procura
//   canal   → prec_canais pelo nome (sem diferenciar maiúsculas);
//   produto → sku do produto; senão apelido (sku_por_canal) do próprio canal;
//             senão apelido de "todos" os canais;
//   preço   → precificação APROVADA do produto no canal; se houver mais de uma,
//             a marcada como em_uso (exatamente uma). Se a modalidade em uso
//             ficou desatualizada, espera a reaprovação dela (ou outra escolha);
// e CONGELA preço, lucro unitário (resultado.lucro_liquido) e lucro total.
// Venda "ok" nunca é recalculada. Situações pendentes: canal_desconhecido,
// sem_vinculo, sem_preco, escolher_modalidade.
//
// Recálculo automático das pendentes:
//   - ao aprovar/alterar uma precificação (produto + canal dela);
//   - ao cadastrar um produto ou alterar os apelidos dele (vendas sem vínculo).
//
// Rotas:
//   POST /backend/v1/integracao/vendas   — chave no cabeçalho X-Integracao-Chave
//        (rotina do Bling). Corpo { vendas: [{ data_venda, canal, pedido, sku,
//        quantidade }] }, 1 a 500. Repetidas (canal+pedido+sku) são ignoradas.
//   POST /backend/v1/lucro/importar      — admin/gestor, mesmo corpo (planilha).
//   POST /backend/v1/lucro/vincular      — admin/gestor { canal, sku_canal,
//        produto, todos_canais } → grava o apelido e recalcula.
//   POST /backend/v1/lucro/modalidade    — admin/gestor { precificacao } →
//        marca em_uso (só uma por produto+canal) e recalcula.
//   POST /backend/v1/lucro/recalcular    — admin/gestor, recalcula pendentes.
//   POST /backend/v1/integracao/chaves   — admin { nome } → gera a chave (mostrada
//        uma única vez; o banco guarda só o sha256).
//
// IMPORTANTÍSSIMO (JSVM): sem require e sem código de topo compartilhado — a
// lógica está COPIADA em cada callback (gerada pelo mesmo trecho). JSON com
// JSON.parse(record.getString(campo)). Filtros sempre parametrizados.
// Testes: pocketbase/tests/lucro-vendas.test.ts.

onRecordCreate((e) => {
  // ---- cálculo do lucro (cópia idêntica nos callbacks de lucro_vendas) ----
  function minusculo(t) {
    return String(t == null ? '' : t)
      .trim()
      .toLowerCase()
  }
  function arred(n) {
    return Math.round((Number(n) || 0) * 100) / 100
  }
  function lerJson(r, campo) {
    try {
      return JSON.parse(r.getString(campo) || 'null')
    } catch (_) {
      return null
    }
  }
  function acharCanal(app, nome) {
    const alvo = minusculo(nome)
    if (!alvo) return null
    try {
      const lista = app.findRecordsByFilter('prec_canais', '', '', 0, 0)
      for (let i = 0; i < lista.length; i++) {
        if (minusculo(lista[i].getString('nome')) === alvo) return lista[i]
      }
    } catch (_) {}
    return null
  }
  function codigosDoApelido(texto) {
    const partes = String(texto || '').split(/[,;]/)
    const saida = []
    for (let i = 0; i < partes.length; i++) {
      const c = minusculo(partes[i])
      if (c) saida.push(c)
    }
    return saida
  }
  // 1) sku do produto; 2) apelido do próprio canal; 3) apelido "todos".
  function acharProduto(app, sku, canal) {
    const alvo = minusculo(sku)
    if (!alvo) return null
    try {
      const porSku = app.findRecordsByFilter('prec_produtos', 'sku ~ {:s}', '', 50, 0, { s: sku })
      for (let i = 0; i < porSku.length; i++) {
        if (minusculo(porSku[i].getString('sku')) === alvo) return porSku[i]
      }
    } catch (_) {}
    let candidatos = []
    try {
      candidatos = app.findRecordsByFilter('prec_produtos', 'sku_por_canal ~ {:s}', '', 200, 0, {
        s: sku,
      })
    } catch (_) {
      candidatos = []
    }
    const canalId = minusculo(canal.id)
    const canalNome = minusculo(canal.getString('nome'))
    let global = null
    for (let i = 0; i < candidatos.length; i++) {
      const lista = lerJson(candidatos[i], 'sku_por_canal')
      if (!Array.isArray(lista)) continue
      for (let k = 0; k < lista.length; k++) {
        const ap = lista[k] || {}
        if (codigosDoApelido(ap.sku_externo).indexOf(alvo) === -1) continue
        const c = minusculo(ap.canal)
        if (c === canalId || c === canalNome) return candidatos[i]
        if ((c === '' || c === 'todos' || c === 'global') && !global) global = candidatos[i]
      }
    }
    return global
  }
  function lucroDoResultado(prec) {
    const res = lerJson(prec, 'resultado') || {}
    const v =
      res.lucro_liquido != null
        ? res.lucro_liquido
        : res.renda_liquida != null
          ? res.renda_liquida
          : res.lucro
    return arred(v)
  }
  // Preenche produto, precificação, valores e situação. Não grava (o hook grava).
  function calcularVenda(app, rec) {
    rec.set('produto', '')
    rec.set('precificacao', '')
    rec.set('modalidade', '')
    rec.set('preco_unitario', 0)
    rec.set('lucro_unitario', 0)
    rec.set('lucro_total', 0)
    rec.set('calculado_em', new Date().toISOString())
    const canal = acharCanal(app, rec.getString('canal_nome'))
    if (!canal) {
      rec.set('canal', '')
      rec.set('situacao', 'canal_desconhecido')
      return
    }
    rec.set('canal', canal.id)
    const produto = acharProduto(app, rec.getString('sku_canal'), canal)
    if (!produto) {
      rec.set('situacao', 'sem_vinculo')
      return
    }
    rec.set('produto', produto.id)
    let aprovadas = []
    try {
      aprovadas = app.findRecordsByFilter(
        'prec_precificacoes',
        "produto = {:p} && canal = {:c} && status = 'aprovada'",
        '-aprovado_em',
        0,
        0,
        { p: produto.id, c: canal.id },
      )
    } catch (_) {
      aprovadas = []
    }
    if (aprovadas.length === 0) {
      rec.set('situacao', 'sem_preco')
      return
    }
    // A modalidade é fixa por produto no canal: vale a da precificação marcada
    // "em uso", mesmo que ela tenha ficado desatualizada (custo ou taxa mudou).
    // Assim a venda nunca passa sozinha para o lucro de outra modalidade.
    let marcadas = []
    try {
      marcadas = app.findRecordsByFilter(
        'prec_precificacoes',
        "produto = {:p} && canal = {:c} && em_uso = true && status != 'rascunho'",
        '',
        0,
        0,
        { p: produto.id, c: canal.id },
      )
    } catch (_) {
      marcadas = []
    }
    const marcadasAprovadas = marcadas.filter((m) => m.getString('status') === 'aprovada')
    if (marcadasAprovadas.length > 0) marcadas = marcadasAprovadas
    const modalidades = marcadas.map((m) => m.getString('modalidade'))
    const candidatas =
      marcadas.length > 0
        ? aprovadas.filter((a) => modalidades.indexOf(a.getString('modalidade')) !== -1)
        : aprovadas
    const emUso = candidatas.filter((a) => a.getBool('em_uso'))
    let escolhida = null
    if (emUso.length === 1) escolhida = emUso[0]
    else if (candidatas.length === 1) escolhida = candidatas[0]
    if (!escolhida) {
      rec.set('situacao', 'escolher_modalidade')
      return
    }
    const lucroUnit = lucroDoResultado(escolhida)
    rec.set('precificacao', escolhida.id)
    rec.set('modalidade', escolhida.getString('modalidade'))
    rec.set('preco_unitario', arred(escolhida.getFloat('preco_aprovado')))
    rec.set('lucro_unitario', lucroUnit)
    rec.set('lucro_total', arred(lucroUnit * rec.getInt('quantidade')))
    rec.set('situacao', 'ok')
  }
  // ---- fim do cálculo ----

  calcularVenda(e.app, e.record)
  e.next()
}, 'lucro_vendas')

onRecordUpdate((e) => {
  // ---- cálculo do lucro (cópia idêntica nos callbacks de lucro_vendas) ----
  function minusculo(t) {
    return String(t == null ? '' : t)
      .trim()
      .toLowerCase()
  }
  function arred(n) {
    return Math.round((Number(n) || 0) * 100) / 100
  }
  function lerJson(r, campo) {
    try {
      return JSON.parse(r.getString(campo) || 'null')
    } catch (_) {
      return null
    }
  }
  function acharCanal(app, nome) {
    const alvo = minusculo(nome)
    if (!alvo) return null
    try {
      const lista = app.findRecordsByFilter('prec_canais', '', '', 0, 0)
      for (let i = 0; i < lista.length; i++) {
        if (minusculo(lista[i].getString('nome')) === alvo) return lista[i]
      }
    } catch (_) {}
    return null
  }
  function codigosDoApelido(texto) {
    const partes = String(texto || '').split(/[,;]/)
    const saida = []
    for (let i = 0; i < partes.length; i++) {
      const c = minusculo(partes[i])
      if (c) saida.push(c)
    }
    return saida
  }
  // 1) sku do produto; 2) apelido do próprio canal; 3) apelido "todos".
  function acharProduto(app, sku, canal) {
    const alvo = minusculo(sku)
    if (!alvo) return null
    try {
      const porSku = app.findRecordsByFilter('prec_produtos', 'sku ~ {:s}', '', 50, 0, { s: sku })
      for (let i = 0; i < porSku.length; i++) {
        if (minusculo(porSku[i].getString('sku')) === alvo) return porSku[i]
      }
    } catch (_) {}
    let candidatos = []
    try {
      candidatos = app.findRecordsByFilter('prec_produtos', 'sku_por_canal ~ {:s}', '', 200, 0, {
        s: sku,
      })
    } catch (_) {
      candidatos = []
    }
    const canalId = minusculo(canal.id)
    const canalNome = minusculo(canal.getString('nome'))
    let global = null
    for (let i = 0; i < candidatos.length; i++) {
      const lista = lerJson(candidatos[i], 'sku_por_canal')
      if (!Array.isArray(lista)) continue
      for (let k = 0; k < lista.length; k++) {
        const ap = lista[k] || {}
        if (codigosDoApelido(ap.sku_externo).indexOf(alvo) === -1) continue
        const c = minusculo(ap.canal)
        if (c === canalId || c === canalNome) return candidatos[i]
        if ((c === '' || c === 'todos' || c === 'global') && !global) global = candidatos[i]
      }
    }
    return global
  }
  function lucroDoResultado(prec) {
    const res = lerJson(prec, 'resultado') || {}
    const v =
      res.lucro_liquido != null
        ? res.lucro_liquido
        : res.renda_liquida != null
          ? res.renda_liquida
          : res.lucro
    return arred(v)
  }
  // Preenche produto, precificação, valores e situação. Não grava (o hook grava).
  function calcularVenda(app, rec) {
    rec.set('produto', '')
    rec.set('precificacao', '')
    rec.set('modalidade', '')
    rec.set('preco_unitario', 0)
    rec.set('lucro_unitario', 0)
    rec.set('lucro_total', 0)
    rec.set('calculado_em', new Date().toISOString())
    const canal = acharCanal(app, rec.getString('canal_nome'))
    if (!canal) {
      rec.set('canal', '')
      rec.set('situacao', 'canal_desconhecido')
      return
    }
    rec.set('canal', canal.id)
    const produto = acharProduto(app, rec.getString('sku_canal'), canal)
    if (!produto) {
      rec.set('situacao', 'sem_vinculo')
      return
    }
    rec.set('produto', produto.id)
    let aprovadas = []
    try {
      aprovadas = app.findRecordsByFilter(
        'prec_precificacoes',
        "produto = {:p} && canal = {:c} && status = 'aprovada'",
        '-aprovado_em',
        0,
        0,
        { p: produto.id, c: canal.id },
      )
    } catch (_) {
      aprovadas = []
    }
    if (aprovadas.length === 0) {
      rec.set('situacao', 'sem_preco')
      return
    }
    // A modalidade é fixa por produto no canal: vale a da precificação marcada
    // "em uso", mesmo que ela tenha ficado desatualizada (custo ou taxa mudou).
    // Assim a venda nunca passa sozinha para o lucro de outra modalidade.
    let marcadas = []
    try {
      marcadas = app.findRecordsByFilter(
        'prec_precificacoes',
        "produto = {:p} && canal = {:c} && em_uso = true && status != 'rascunho'",
        '',
        0,
        0,
        { p: produto.id, c: canal.id },
      )
    } catch (_) {
      marcadas = []
    }
    const marcadasAprovadas = marcadas.filter((m) => m.getString('status') === 'aprovada')
    if (marcadasAprovadas.length > 0) marcadas = marcadasAprovadas
    const modalidades = marcadas.map((m) => m.getString('modalidade'))
    const candidatas =
      marcadas.length > 0
        ? aprovadas.filter((a) => modalidades.indexOf(a.getString('modalidade')) !== -1)
        : aprovadas
    const emUso = candidatas.filter((a) => a.getBool('em_uso'))
    let escolhida = null
    if (emUso.length === 1) escolhida = emUso[0]
    else if (candidatas.length === 1) escolhida = candidatas[0]
    if (!escolhida) {
      rec.set('situacao', 'escolher_modalidade')
      return
    }
    const lucroUnit = lucroDoResultado(escolhida)
    rec.set('precificacao', escolhida.id)
    rec.set('modalidade', escolhida.getString('modalidade'))
    rec.set('preco_unitario', arred(escolhida.getFloat('preco_aprovado')))
    rec.set('lucro_unitario', lucroUnit)
    rec.set('lucro_total', arred(lucroUnit * rec.getInt('quantidade')))
    rec.set('situacao', 'ok')
  }
  // ---- fim do cálculo ----

  const original = e.record.original()
  if (original && original.getString('situacao') === 'ok') {
    // Venda já calculada: valores congelados.
    e.next()
    return
  }
  calcularVenda(e.app, e.record)
  e.next()
}, 'lucro_vendas')

onRecordAfterUpdateSuccess((e) => {
  // ---- recálculo de vendas pendentes (cópia idêntica nos callbacks) ----
  // Regrava as vendas que casam com o filtro e ainda não estão "ok": o hook de
  // lucro_vendas recalcula cada uma. Devolve quantas ficaram "ok".
  function recalcularPendentes(app, filtroExtra, params) {
    let filtro = "situacao != 'ok'"
    if (filtroExtra) filtro += ' && (' + filtroExtra + ')'
    let lista = []
    try {
      lista = app.findRecordsByFilter('lucro_vendas', filtro, 'data_venda', 5000, 0, params || {})
    } catch (_) {
      lista = []
    }
    let resolvidas = 0
    for (let i = 0; i < lista.length; i++) {
      lista[i].set('calculado_em', new Date().toISOString())
      app.save(lista[i])
      if (lista[i].getString('situacao') === 'ok') resolvidas++
    }
    return { revisadas: lista.length, resolvidas: resolvidas }
  }
  // ---- fim do recálculo ----

  const produto = e.record.getString('produto')
  const canal = e.record.getString('canal')
  if (produto && canal)
    recalcularPendentes(e.app, 'produto = {:p} && canal = {:c}', { p: produto, c: canal })
  e.next()
}, 'prec_precificacoes')

onRecordAfterCreateSuccess((e) => {
  // ---- recálculo de vendas pendentes (cópia idêntica nos callbacks) ----
  // Regrava as vendas que casam com o filtro e ainda não estão "ok": o hook de
  // lucro_vendas recalcula cada uma. Devolve quantas ficaram "ok".
  function recalcularPendentes(app, filtroExtra, params) {
    let filtro = "situacao != 'ok'"
    if (filtroExtra) filtro += ' && (' + filtroExtra + ')'
    let lista = []
    try {
      lista = app.findRecordsByFilter('lucro_vendas', filtro, 'data_venda', 5000, 0, params || {})
    } catch (_) {
      lista = []
    }
    let resolvidas = 0
    for (let i = 0; i < lista.length; i++) {
      lista[i].set('calculado_em', new Date().toISOString())
      app.save(lista[i])
      if (lista[i].getString('situacao') === 'ok') resolvidas++
    }
    return { revisadas: lista.length, resolvidas: resolvidas }
  }
  // ---- fim do recálculo ----

  const produto = e.record.getString('produto')
  const canal = e.record.getString('canal')
  if (produto && canal && e.record.getString('status') === 'aprovada') {
    recalcularPendentes(e.app, 'produto = {:p} && canal = {:c}', { p: produto, c: canal })
  }
  e.next()
}, 'prec_precificacoes')

onRecordAfterUpdateSuccess((e) => {
  // ---- recálculo de vendas pendentes (cópia idêntica nos callbacks) ----
  // Regrava as vendas que casam com o filtro e ainda não estão "ok": o hook de
  // lucro_vendas recalcula cada uma. Devolve quantas ficaram "ok".
  function recalcularPendentes(app, filtroExtra, params) {
    let filtro = "situacao != 'ok'"
    if (filtroExtra) filtro += ' && (' + filtroExtra + ')'
    let lista = []
    try {
      lista = app.findRecordsByFilter('lucro_vendas', filtro, 'data_venda', 5000, 0, params || {})
    } catch (_) {
      lista = []
    }
    let resolvidas = 0
    for (let i = 0; i < lista.length; i++) {
      lista[i].set('calculado_em', new Date().toISOString())
      app.save(lista[i])
      if (lista[i].getString('situacao') === 'ok') resolvidas++
    }
    return { revisadas: lista.length, resolvidas: resolvidas }
  }
  // ---- fim do recálculo ----

  const antes = e.record.original() ? e.record.original().getString('sku_por_canal') : ''
  const agora = e.record.getString('sku_por_canal')
  if (
    antes !== agora ||
    (e.record.original() && e.record.original().getString('sku') !== e.record.getString('sku'))
  ) {
    recalcularPendentes(e.app, "situacao = 'sem_vinculo'", {})
  }
  e.next()
}, 'prec_produtos')

// Venda que chegou antes do cadastro: o produto novo já resolve o vínculo.
onRecordAfterCreateSuccess((e) => {
  // ---- recálculo de vendas pendentes (cópia idêntica nos callbacks) ----
  // Regrava as vendas que casam com o filtro e ainda não estão "ok": o hook de
  // lucro_vendas recalcula cada uma. Devolve quantas ficaram "ok".
  function recalcularPendentes(app, filtroExtra, params) {
    let filtro = "situacao != 'ok'"
    if (filtroExtra) filtro += ' && (' + filtroExtra + ')'
    let lista = []
    try {
      lista = app.findRecordsByFilter('lucro_vendas', filtro, 'data_venda', 5000, 0, params || {})
    } catch (_) {
      lista = []
    }
    let resolvidas = 0
    for (let i = 0; i < lista.length; i++) {
      lista[i].set('calculado_em', new Date().toISOString())
      app.save(lista[i])
      if (lista[i].getString('situacao') === 'ok') resolvidas++
    }
    return { revisadas: lista.length, resolvidas: resolvidas }
  }
  // ---- fim do recálculo ----

  recalcularPendentes(e.app, "situacao = 'sem_vinculo'", {})
  e.next()
}, 'prec_produtos')

routerAdd('POST', '/backend/v1/integracao/vendas', (e) => {
  // ---- gravação de vendas (cópia idêntica na integração e na importação) ----
  function textoLimpo(v, max) {
    const t = String(v == null ? '' : v).trim()
    return t.length > max ? '' : t
  }
  function dataValida(v) {
    const t = String(v == null ? '' : v)
      .trim()
      .slice(0, 10)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return ''
    const d = new Date(t + 'T12:00:00Z')
    return isNaN(d.getTime()) ? '' : t
  }
  function gravarVendas(app, vendas, origem) {
    const col = app.findCollectionByNameOrId('lucro_vendas')
    const resultado = {
      recebidas: vendas.length,
      novas: 0,
      repetidas: 0,
      pendentes: 0,
      invalidas: [],
    }
    const vistas = {}
    app.runInTransaction((tx) => {
      for (let i = 0; i < vendas.length; i++) {
        const v = vendas[i] || {}
        const data = dataValida(v.data_venda)
        const canal = textoLimpo(v.canal, 120)
        const pedido = textoLimpo(v.pedido, 120)
        const sku = textoLimpo(v.sku, 120)
        const qtd = Number(v.quantidade)
        if (!data || !canal || !pedido || !sku || !(qtd >= 1) || Math.floor(qtd) !== qtd) {
          resultado.invalidas.push({
            indice: i,
            erro: 'Dados incompletos (data AAAA-MM-DD, canal, pedido, sku e quantidade inteira >= 1).',
          })
          continue
        }
        const chave = canal.toLowerCase() + '|' + pedido + '|' + sku.toLowerCase()
        if (vistas[chave]) {
          resultado.repetidas++
          continue
        }
        vistas[chave] = true
        let existe = null
        try {
          existe = tx.findFirstRecordByFilter('lucro_vendas', 'chave = {:c}', { c: chave })
        } catch (_) {
          existe = null
        }
        if (existe) {
          resultado.repetidas++
          continue
        }
        const r = new Record(col)
        r.set('chave', chave)
        r.set('data_venda', data + ' 12:00:00.000Z')
        r.set('canal_nome', canal)
        r.set('pedido', pedido)
        r.set('sku_canal', sku)
        r.set('quantidade', qtd)
        r.set('origem', origem)
        r.set('situacao', 'sem_vinculo')
        tx.save(r)
        resultado.novas++
        if (r.getString('situacao') !== 'ok') resultado.pendentes++
      }
    })
    return resultado
  }
  // ---- fim da gravação ----

  const chave = String(e.request.header.get('X-Integracao-Chave') || '').trim()
  if (!chave) return e.json(401, { error: 'Chave de integração ausente.' })
  let registro = null
  try {
    registro = $app.findFirstRecordByFilter(
      'integracao_chaves',
      'chave_hash = {:h} && ativo = true',
      { h: $security.sha256(chave) },
    )
  } catch (_) {
    registro = null
  }
  if (!registro) return e.json(401, { error: 'Chave de integração inválida ou desativada.' })
  const corpo = e.requestInfo().body || {}
  const vendas = Array.isArray(corpo.vendas) ? corpo.vendas : null
  if (!vendas || vendas.length === 0) return e.json(400, { error: 'Envie ao menos uma venda.' })
  if (vendas.length > 500) return e.json(400, { error: 'Máximo de 500 vendas por chamada.' })
  const resultado = gravarVendas($app, vendas, 'integracao')
  try {
    registro.set('ultimo_uso', new Date().toISOString())
    $app.save(registro)
  } catch (_) {}
  return e.json(200, resultado)
})

routerAdd(
  'POST',
  '/backend/v1/lucro/importar',
  (e) => {
    // ---- gravação de vendas (cópia idêntica na integração e na importação) ----
    function textoLimpo(v, max) {
      const t = String(v == null ? '' : v).trim()
      return t.length > max ? '' : t
    }
    function dataValida(v) {
      const t = String(v == null ? '' : v)
        .trim()
        .slice(0, 10)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return ''
      const d = new Date(t + 'T12:00:00Z')
      return isNaN(d.getTime()) ? '' : t
    }
    function gravarVendas(app, vendas, origem) {
      const col = app.findCollectionByNameOrId('lucro_vendas')
      const resultado = {
        recebidas: vendas.length,
        novas: 0,
        repetidas: 0,
        pendentes: 0,
        invalidas: [],
      }
      const vistas = {}
      app.runInTransaction((tx) => {
        for (let i = 0; i < vendas.length; i++) {
          const v = vendas[i] || {}
          const data = dataValida(v.data_venda)
          const canal = textoLimpo(v.canal, 120)
          const pedido = textoLimpo(v.pedido, 120)
          const sku = textoLimpo(v.sku, 120)
          const qtd = Number(v.quantidade)
          if (!data || !canal || !pedido || !sku || !(qtd >= 1) || Math.floor(qtd) !== qtd) {
            resultado.invalidas.push({
              indice: i,
              erro: 'Dados incompletos (data AAAA-MM-DD, canal, pedido, sku e quantidade inteira >= 1).',
            })
            continue
          }
          const chave = canal.toLowerCase() + '|' + pedido + '|' + sku.toLowerCase()
          if (vistas[chave]) {
            resultado.repetidas++
            continue
          }
          vistas[chave] = true
          let existe = null
          try {
            existe = tx.findFirstRecordByFilter('lucro_vendas', 'chave = {:c}', { c: chave })
          } catch (_) {
            existe = null
          }
          if (existe) {
            resultado.repetidas++
            continue
          }
          const r = new Record(col)
          r.set('chave', chave)
          r.set('data_venda', data + ' 12:00:00.000Z')
          r.set('canal_nome', canal)
          r.set('pedido', pedido)
          r.set('sku_canal', sku)
          r.set('quantidade', qtd)
          r.set('origem', origem)
          r.set('situacao', 'sem_vinculo')
          tx.save(r)
          resultado.novas++
          if (r.getString('situacao') !== 'ok') resultado.pendentes++
        }
      })
      return resultado
    }
    // ---- fim da gravação ----

    const role = e.auth ? e.auth.getString('role') : ''
    if (role !== 'admin' && role !== 'gestor') {
      return e.json(403, { error: 'Apenas admin ou gestor.' })
    }
    const corpo = e.requestInfo().body || {}
    const vendas = Array.isArray(corpo.vendas) ? corpo.vendas : null
    if (!vendas || vendas.length === 0) return e.json(400, { error: 'Envie ao menos uma venda.' })
    if (vendas.length > 500) return e.json(400, { error: 'Máximo de 500 vendas por chamada.' })
    return e.json(200, gravarVendas($app, vendas, 'planilha'))
  },
  $apis.requireAuth(),
)

routerAdd(
  'POST',
  '/backend/v1/lucro/vincular',
  (e) => {
    // ---- recálculo de vendas pendentes (cópia idêntica nos callbacks) ----
    // Regrava as vendas que casam com o filtro e ainda não estão "ok": o hook de
    // lucro_vendas recalcula cada uma. Devolve quantas ficaram "ok".
    function recalcularPendentes(app, filtroExtra, params) {
      let filtro = "situacao != 'ok'"
      if (filtroExtra) filtro += ' && (' + filtroExtra + ')'
      let lista = []
      try {
        lista = app.findRecordsByFilter('lucro_vendas', filtro, 'data_venda', 5000, 0, params || {})
      } catch (_) {
        lista = []
      }
      let resolvidas = 0
      for (let i = 0; i < lista.length; i++) {
        lista[i].set('calculado_em', new Date().toISOString())
        app.save(lista[i])
        if (lista[i].getString('situacao') === 'ok') resolvidas++
      }
      return { revisadas: lista.length, resolvidas: resolvidas }
    }
    // ---- fim do recálculo ----

    const role = e.auth ? e.auth.getString('role') : ''
    if (role !== 'admin' && role !== 'gestor') {
      return e.json(403, { error: 'Apenas admin ou gestor.' })
    }
    const corpo = e.requestInfo().body || {}
    const sku = String(corpo.sku_canal || '').trim()
    const canalId = String(corpo.canal || '').trim()
    const todos = corpo.todos_canais === true
    if (!sku || !corpo.produto || (!todos && !canalId)) {
      return e.json(400, { error: 'Informe o código do canal, o canal e o produto.' })
    }
    let produto = null
    try {
      produto = $app.findRecordById('prec_produtos', String(corpo.produto))
    } catch (_) {
      produto = null
    }
    if (!produto) return e.json(400, { error: 'Produto não encontrado.' })
    const destino = todos ? 'todos' : canalId
    const alvo = sku.toLowerCase()
    // Um código de canal só pode apontar para um produto (no mesmo canal ou em "todos").
    let candidatos = []
    try {
      candidatos = $app.findRecordsByFilter(
        'prec_produtos',
        'sku_por_canal ~ {:s} && id != {:id}',
        '',
        200,
        0,
        { s: sku, id: produto.id },
      )
    } catch (_) {
      candidatos = []
    }
    for (let i = 0; i < candidatos.length; i++) {
      let lista = []
      try {
        lista = JSON.parse(candidatos[i].getString('sku_por_canal') || '[]') || []
      } catch (_) {
        lista = []
      }
      for (let k = 0; k < lista.length; k++) {
        const ap = lista[k] || {}
        const codigos = String(ap.sku_externo || '')
          .split(/[,;]/)
          .map((c) => c.trim().toLowerCase())
        if (codigos.indexOf(alvo) === -1) continue
        const c = String(ap.canal || '')
          .trim()
          .toLowerCase()
        const global = c === '' || c === 'todos' || c === 'global'
        if (global || todos || c === canalId.toLowerCase()) {
          return e.json(400, {
            error:
              'O código ' +
              sku +
              ' já está vinculado ao produto ' +
              candidatos[i].getString('sku') +
              '.',
          })
        }
      }
    }
    let atuais = []
    try {
      atuais = JSON.parse(produto.getString('sku_por_canal') || '[]') || []
    } catch (_) {
      atuais = []
    }
    if (!Array.isArray(atuais)) atuais = []
    let jaTem = false
    for (let k = 0; k < atuais.length; k++) {
      const ap = atuais[k] || {}
      if (
        String(ap.sku_externo || '')
          .trim()
          .toLowerCase() === alvo &&
        String(ap.canal || '') === destino
      )
        jaTem = true
    }
    function pendentesDoCodigo() {
      try {
        return $app.findRecordsByFilter(
          'lucro_vendas',
          "situacao != 'ok' && sku_canal = {:s}",
          '',
          0,
          0,
          { s: sku },
        ).length
      } catch (_) {
        return 0
      }
    }
    const antes = pendentesDoCodigo()
    if (!jaTem) atuais.push({ canal: destino, sku_externo: sku })
    produto.set('sku_por_canal', atuais)
    // Gravar o produto já dispara o recálculo das vendas sem vínculo (hook de
    // prec_produtos); o recálculo abaixo cobre o caso de o apelido já existir.
    $app.save(produto)
    recalcularPendentes($app, 'sku_canal = {:s}', { s: sku })
    const depois = pendentesDoCodigo()
    return e.json(200, { vinculado: true, revisadas: antes, resolvidas: antes - depois })
  },
  $apis.requireAuth(),
)

routerAdd(
  'POST',
  '/backend/v1/lucro/modalidade',
  (e) => {
    // ---- recálculo de vendas pendentes (cópia idêntica nos callbacks) ----
    // Regrava as vendas que casam com o filtro e ainda não estão "ok": o hook de
    // lucro_vendas recalcula cada uma. Devolve quantas ficaram "ok".
    function recalcularPendentes(app, filtroExtra, params) {
      let filtro = "situacao != 'ok'"
      if (filtroExtra) filtro += ' && (' + filtroExtra + ')'
      let lista = []
      try {
        lista = app.findRecordsByFilter('lucro_vendas', filtro, 'data_venda', 5000, 0, params || {})
      } catch (_) {
        lista = []
      }
      let resolvidas = 0
      for (let i = 0; i < lista.length; i++) {
        lista[i].set('calculado_em', new Date().toISOString())
        app.save(lista[i])
        if (lista[i].getString('situacao') === 'ok') resolvidas++
      }
      return { revisadas: lista.length, resolvidas: resolvidas }
    }
    // ---- fim do recálculo ----

    const role = e.auth ? e.auth.getString('role') : ''
    if (role !== 'admin' && role !== 'gestor') {
      return e.json(403, { error: 'Apenas admin ou gestor.' })
    }
    const corpo = e.requestInfo().body || {}
    let prec = null
    try {
      prec = $app.findRecordById('prec_precificacoes', String(corpo.precificacao || ''))
    } catch (_) {
      prec = null
    }
    if (!prec) return e.json(400, { error: 'Precificação não encontrada.' })
    if (prec.getString('status') !== 'aprovada')
      return e.json(400, { error: 'Só uma precificação aprovada pode ficar em uso.' })
    const produto = prec.getString('produto')
    const canal = prec.getString('canal')
    function pendentesDoProduto() {
      try {
        return $app.findRecordsByFilter(
          'lucro_vendas',
          "situacao != 'ok' && produto = {:p} && canal = {:c}",
          '',
          0,
          0,
          { p: produto, c: canal },
        ).length
      } catch (_) {
        return 0
      }
    }
    const antes = pendentesDoProduto()
    // Gravar a precificação já dispara o recálculo (hook de prec_precificacoes).
    $app.runInTransaction((tx) => {
      const irmas = tx.findRecordsByFilter(
        'prec_precificacoes',
        'produto = {:p} && canal = {:c} && id != {:id} && em_uso = true',
        '',
        0,
        0,
        { p: produto, c: canal, id: prec.id },
      )
      for (let i = 0; i < irmas.length; i++) {
        irmas[i].set('em_uso', false)
        tx.save(irmas[i])
      }
      const atual = tx.findRecordById('prec_precificacoes', prec.id)
      atual.set('em_uso', true)
      tx.save(atual)
    })
    recalcularPendentes($app, 'produto = {:p} && canal = {:c}', { p: produto, c: canal })
    const depois = pendentesDoProduto()
    return e.json(200, { em_uso: prec.id, revisadas: antes, resolvidas: antes - depois })
  },
  $apis.requireAuth(),
)

routerAdd(
  'POST',
  '/backend/v1/lucro/recalcular',
  (e) => {
    // ---- recálculo de vendas pendentes (cópia idêntica nos callbacks) ----
    // Regrava as vendas que casam com o filtro e ainda não estão "ok": o hook de
    // lucro_vendas recalcula cada uma. Devolve quantas ficaram "ok".
    function recalcularPendentes(app, filtroExtra, params) {
      let filtro = "situacao != 'ok'"
      if (filtroExtra) filtro += ' && (' + filtroExtra + ')'
      let lista = []
      try {
        lista = app.findRecordsByFilter('lucro_vendas', filtro, 'data_venda', 5000, 0, params || {})
      } catch (_) {
        lista = []
      }
      let resolvidas = 0
      for (let i = 0; i < lista.length; i++) {
        lista[i].set('calculado_em', new Date().toISOString())
        app.save(lista[i])
        if (lista[i].getString('situacao') === 'ok') resolvidas++
      }
      return { revisadas: lista.length, resolvidas: resolvidas }
    }
    // ---- fim do recálculo ----

    const role = e.auth ? e.auth.getString('role') : ''
    if (role !== 'admin' && role !== 'gestor') {
      return e.json(403, { error: 'Apenas admin ou gestor.' })
    }
    return e.json(200, recalcularPendentes($app, '', {}))
  },
  $apis.requireAuth(),
)

routerAdd(
  'POST',
  '/backend/v1/integracao/chaves',
  (e) => {
    const role = e.auth ? e.auth.getString('role') : ''
    if (role !== 'admin') return e.json(403, { error: 'Apenas admin.' })
    const corpo = e.requestInfo().body || {}
    const nome = String(corpo.nome || '').trim() || 'Integração'
    const chave = 'gkz_' + $security.randomString(40)
    const col = $app.findCollectionByNameOrId('integracao_chaves')
    const r = new Record(col)
    r.set('nome', nome.slice(0, 120))
    r.set('prefixo', chave.slice(0, 10))
    r.set('chave_hash', $security.sha256(chave))
    r.set('ativo', true)
    r.set('criado_por', e.auth.id)
    $app.save(r)
    return e.json(200, {
      id: r.id,
      nome: r.getString('nome'),
      prefixo: r.getString('prefixo'),
      chave: chave,
    })
  },
  $apis.requireAuth(),
)
