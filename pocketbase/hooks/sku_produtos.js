// Regra do SKU e travas dos "Códigos do SKU" — ETAPA 5 (migration 0160).
//
// SKU = TEMA-TIPO[-Mnn][-Qnn], montado SEMPRE no servidor (o sku que vier do
// navegador é ignorado nos produtos do padrão). Mesma regra, só para prévia,
// em src/lib/skuProduto.ts — mantenha as duas iguais.
//
// prec_produtos (onRecordCreateRequest / onRecordUpdateRequest):
//   - fora_padrao = true  → tema, tipo e modelo vazios; o sku digitado é
//     convertido para maiúsculas, sem acento, e tem que bater com
//     ^[A-Z0-9]+(-[A-Z0-9]+)*$. Só admin ou gestor marcam/desmarcam.
//   - com tema e tipo     → TEMA-TIPO; "-M" + modelo (2 dígitos) só se o tipo
//     tem modelo e o tema não é LIVRE (o modelo tem que existir em
//     prod_modelos daquele tema); "-Q" + qtd_por_kit (2 dígitos) só no tema
//     LIVRE (a quantidade tem que existir em prod_quantidades; vazio = 1).
//   - sem tema e sem tipo e fora_padrao = false → produto antigo: sku intocado.
//   - Tema, tipo, modelo e quantidade desativados não podem ser escolhidos;
//     produtos que já os usam continuam editáveis.
//   - sku repetido → 400 "Já existe um produto com o SKU X."
//   - Espelho: com origem_id, o registro de `produtos` recebe o mesmo sku.
//
// prod_temas / prod_tipos / prod_modelos / prod_quantidades
// (onRecordCreateRequest / onRecordUpdateRequest / onRecordDeleteRequest):
//   - Códigos convertidos para maiúsculas na criação/edição.
//   - Com produto usando: o código (tema/tipo), tem_modelo (tipo), tema e
//     numero (modelo) e numero (quantidade) não mudam e o registro não pode
//     ser excluído — pode ser desativado; nome e demais campos podem mudar.
//   - O tema LIVRE nunca é excluído, desativado nem tem o código trocado.
//
// IMPORTANTÍSSIMO (JSVM): cada callback roda em pool separado — sem require
// e sem declarações de topo compartilhadas. A lógica está COPIADA em cada
// callback (gerada pelo mesmo trecho): alterar todas as cópias juntas.
// Filtros sempre parametrizados.

onRecordCreateRequest((e) => {
  // ---- regra do SKU (cópia idêntica nos dois callbacks; ver cabeçalho) ----
  const SEM_ACENTO = {
    Á: 'A',
    À: 'A',
    Â: 'A',
    Ã: 'A',
    Ä: 'A',
    É: 'E',
    È: 'E',
    Ê: 'E',
    Ë: 'E',
    Í: 'I',
    Ì: 'I',
    Î: 'I',
    Ï: 'I',
    Ó: 'O',
    Ò: 'O',
    Ô: 'O',
    Õ: 'O',
    Ö: 'O',
    Ú: 'U',
    Ù: 'U',
    Û: 'U',
    Ü: 'U',
    Ç: 'C',
    Ñ: 'N',
  }
  function normalizar(txt) {
    const maiusc = String(txt || '')
      .trim()
      .toUpperCase()
    let saida = ''
    for (let i = 0; i < maiusc.length; i++) {
      const ch = maiusc.charAt(i)
      saida += SEM_ACENTO[ch] || ch
    }
    return saida
  }
  function doisDigitos(n) {
    const v = Math.floor(Number(n) || 0)
    return v < 10 ? '0' + v : String(v)
  }
  function buscar(colecao, id) {
    if (!id) return null
    try {
      return $app.findRecordById(colecao, id)
    } catch (_) {
      return null
    }
  }
  function primeiro(colecao, filtro, params) {
    try {
      return $app.findFirstRecordByFilter(colecao, filtro, params)
    } catch (_) {
      return null
    }
  }
  function papelPermiteForaPadrao(ev) {
    if (ev.hasSuperuserAuth && ev.hasSuperuserAuth()) return true
    const auth = ev.auth
    const role = auth ? auth.getString('role') : ''
    return role === 'admin' || role === 'gestor'
  }
  // Devolve null quando está tudo certo (e grava o sku em rec) ou a mensagem de erro.
  function aplicarRegraSku(rec, ev, criando, original) {
    const foraPadrao = rec.getBool('fora_padrao')
    const mudouForaPadrao = criando ? foraPadrao : foraPadrao !== original.getBool('fora_padrao')
    if (mudouForaPadrao && !papelPermiteForaPadrao(ev)) {
      return { status: 403, msg: 'Só admin ou gestor podem marcar produto fora do padrão.' }
    }
    if (foraPadrao) {
      if (rec.getString('tema') || rec.getString('tipo_produto') || rec.getInt('modelo_num')) {
        return { status: 400, msg: 'Produto fora do padrão não tem tema, tipo nem modelo.' }
      }
      const sku = normalizar(rec.getString('sku'))
      if (!/^[A-Z0-9]+(-[A-Z0-9]+)*$/.test(sku)) {
        return {
          status: 400,
          msg: 'SKU fora do padrão inválido: use só letras, números e hífen, sem espaço (ex.: PANOAT-Q03).',
        }
      }
      rec.set('sku', sku)
    } else {
      const temaId = rec.getString('tema')
      const tipoId = rec.getString('tipo_produto')
      if (!temaId && !tipoId) {
        // Produto antigo, sem estrutura nova: o sku não é mexido.
        return null
      }
      if (!temaId || !tipoId) return { status: 400, msg: 'Informe o tema e o tipo do produto.' }
      const tema = buscar('prod_temas', temaId)
      const tipo = buscar('prod_tipos', tipoId)
      if (!tema) return { status: 400, msg: 'Tema não encontrado.' }
      if (!tipo) return { status: 400, msg: 'Tipo não encontrado.' }
      const conferirAtivo =
        criando ||
        temaId !== original.getString('tema') ||
        tipoId !== original.getString('tipo_produto')
      if (conferirAtivo && !tema.getBool('ativo'))
        return { status: 400, msg: 'O tema ' + tema.getString('codigo') + ' está desativado.' }
      if (conferirAtivo && !tipo.getBool('ativo'))
        return { status: 400, msg: 'O tipo ' + tipo.getString('codigo') + ' está desativado.' }
      const ehLivre = tema.getString('codigo') === 'LIVRE'
      const usaModelo = tipo.getBool('tem_modelo') && !ehLivre
      const modeloNum = rec.getInt('modelo_num')
      let sku = tema.getString('codigo') + '-' + tipo.getString('codigo')
      if (usaModelo) {
        if (!modeloNum)
          return {
            status: 400,
            msg: 'O tipo ' + tipo.getString('codigo') + ' exige o número do modelo.',
          }
        const modelo = primeiro('prod_modelos', 'tema = {:tema} && numero = {:numero}', {
          tema: temaId,
          numero: modeloNum,
        })
        if (!modelo) {
          return {
            status: 400,
            msg:
              'O modelo ' +
              doisDigitos(modeloNum) +
              ' não está cadastrado no tema ' +
              tema.getString('codigo') +
              '.',
          }
        }
        const mudouModelo =
          criando ||
          modeloNum !== original.getInt('modelo_num') ||
          temaId !== original.getString('tema')
        if (mudouModelo && !modelo.getBool('ativo'))
          return { status: 400, msg: 'O modelo ' + doisDigitos(modeloNum) + ' está desativado.' }
        sku += '-M' + doisDigitos(modeloNum)
      } else if (modeloNum) {
        return {
          status: 400,
          msg: ehLivre
            ? 'Produto do tema LIVRE não tem modelo.'
            : 'O tipo ' + tipo.getString('codigo') + ' não usa modelo.',
        }
      }
      if (ehLivre) {
        let qtd = rec.getInt('qtd_por_kit')
        if (!qtd) {
          qtd = 1
          rec.set('qtd_por_kit', 1)
        }
        const q = primeiro('prod_quantidades', 'numero = {:numero}', { numero: qtd })
        if (!q) return { status: 400, msg: 'A quantidade ' + qtd + ' não está cadastrada.' }
        const mudouQtd = criando || qtd !== original.getInt('qtd_por_kit')
        if (mudouQtd && !q.getBool('ativo'))
          return { status: 400, msg: 'A quantidade ' + qtd + ' está desativada.' }
        sku += '-Q' + doisDigitos(qtd)
      }
      rec.set('sku', sku)
    }
    const outro = primeiro('prec_produtos', 'sku = {:sku} && id != {:id}', {
      sku: rec.getString('sku'),
      id: rec.id || '',
    })
    if (outro)
      return { status: 400, msg: 'Já existe um produto com o SKU ' + rec.getString('sku') + '.' }
    return null
  }
  function espelharSku(rec) {
    const origem = rec.getString('origem_id')
    if (!origem) return
    const prod = buscar('produtos', origem)
    if (!prod || prod.getString('sku') === rec.getString('sku')) return
    prod.set('sku', rec.getString('sku'))
    $app.save(prod)
  }
  // ---- fim da regra do SKU ----

  const erro = aplicarRegraSku(e.record, e, true, null)
  if (erro) {
    if (erro.status === 403) throw new ForbiddenError(erro.msg)
    throw new BadRequestError(erro.msg)
  }
  e.next()
  espelharSku(e.record)
}, 'prec_produtos')

onRecordUpdateRequest((e) => {
  // ---- regra do SKU (cópia idêntica nos dois callbacks; ver cabeçalho) ----
  const SEM_ACENTO = {
    Á: 'A',
    À: 'A',
    Â: 'A',
    Ã: 'A',
    Ä: 'A',
    É: 'E',
    È: 'E',
    Ê: 'E',
    Ë: 'E',
    Í: 'I',
    Ì: 'I',
    Î: 'I',
    Ï: 'I',
    Ó: 'O',
    Ò: 'O',
    Ô: 'O',
    Õ: 'O',
    Ö: 'O',
    Ú: 'U',
    Ù: 'U',
    Û: 'U',
    Ü: 'U',
    Ç: 'C',
    Ñ: 'N',
  }
  function normalizar(txt) {
    const maiusc = String(txt || '')
      .trim()
      .toUpperCase()
    let saida = ''
    for (let i = 0; i < maiusc.length; i++) {
      const ch = maiusc.charAt(i)
      saida += SEM_ACENTO[ch] || ch
    }
    return saida
  }
  function doisDigitos(n) {
    const v = Math.floor(Number(n) || 0)
    return v < 10 ? '0' + v : String(v)
  }
  function buscar(colecao, id) {
    if (!id) return null
    try {
      return $app.findRecordById(colecao, id)
    } catch (_) {
      return null
    }
  }
  function primeiro(colecao, filtro, params) {
    try {
      return $app.findFirstRecordByFilter(colecao, filtro, params)
    } catch (_) {
      return null
    }
  }
  function papelPermiteForaPadrao(ev) {
    if (ev.hasSuperuserAuth && ev.hasSuperuserAuth()) return true
    const auth = ev.auth
    const role = auth ? auth.getString('role') : ''
    return role === 'admin' || role === 'gestor'
  }
  // Devolve null quando está tudo certo (e grava o sku em rec) ou a mensagem de erro.
  function aplicarRegraSku(rec, ev, criando, original) {
    const foraPadrao = rec.getBool('fora_padrao')
    const mudouForaPadrao = criando ? foraPadrao : foraPadrao !== original.getBool('fora_padrao')
    if (mudouForaPadrao && !papelPermiteForaPadrao(ev)) {
      return { status: 403, msg: 'Só admin ou gestor podem marcar produto fora do padrão.' }
    }
    if (foraPadrao) {
      if (rec.getString('tema') || rec.getString('tipo_produto') || rec.getInt('modelo_num')) {
        return { status: 400, msg: 'Produto fora do padrão não tem tema, tipo nem modelo.' }
      }
      const sku = normalizar(rec.getString('sku'))
      if (!/^[A-Z0-9]+(-[A-Z0-9]+)*$/.test(sku)) {
        return {
          status: 400,
          msg: 'SKU fora do padrão inválido: use só letras, números e hífen, sem espaço (ex.: PANOAT-Q03).',
        }
      }
      rec.set('sku', sku)
    } else {
      const temaId = rec.getString('tema')
      const tipoId = rec.getString('tipo_produto')
      if (!temaId && !tipoId) {
        // Produto antigo, sem estrutura nova: o sku não é mexido.
        return null
      }
      if (!temaId || !tipoId) return { status: 400, msg: 'Informe o tema e o tipo do produto.' }
      const tema = buscar('prod_temas', temaId)
      const tipo = buscar('prod_tipos', tipoId)
      if (!tema) return { status: 400, msg: 'Tema não encontrado.' }
      if (!tipo) return { status: 400, msg: 'Tipo não encontrado.' }
      const conferirAtivo =
        criando ||
        temaId !== original.getString('tema') ||
        tipoId !== original.getString('tipo_produto')
      if (conferirAtivo && !tema.getBool('ativo'))
        return { status: 400, msg: 'O tema ' + tema.getString('codigo') + ' está desativado.' }
      if (conferirAtivo && !tipo.getBool('ativo'))
        return { status: 400, msg: 'O tipo ' + tipo.getString('codigo') + ' está desativado.' }
      const ehLivre = tema.getString('codigo') === 'LIVRE'
      const usaModelo = tipo.getBool('tem_modelo') && !ehLivre
      const modeloNum = rec.getInt('modelo_num')
      let sku = tema.getString('codigo') + '-' + tipo.getString('codigo')
      if (usaModelo) {
        if (!modeloNum)
          return {
            status: 400,
            msg: 'O tipo ' + tipo.getString('codigo') + ' exige o número do modelo.',
          }
        const modelo = primeiro('prod_modelos', 'tema = {:tema} && numero = {:numero}', {
          tema: temaId,
          numero: modeloNum,
        })
        if (!modelo) {
          return {
            status: 400,
            msg:
              'O modelo ' +
              doisDigitos(modeloNum) +
              ' não está cadastrado no tema ' +
              tema.getString('codigo') +
              '.',
          }
        }
        const mudouModelo =
          criando ||
          modeloNum !== original.getInt('modelo_num') ||
          temaId !== original.getString('tema')
        if (mudouModelo && !modelo.getBool('ativo'))
          return { status: 400, msg: 'O modelo ' + doisDigitos(modeloNum) + ' está desativado.' }
        sku += '-M' + doisDigitos(modeloNum)
      } else if (modeloNum) {
        return {
          status: 400,
          msg: ehLivre
            ? 'Produto do tema LIVRE não tem modelo.'
            : 'O tipo ' + tipo.getString('codigo') + ' não usa modelo.',
        }
      }
      if (ehLivre) {
        let qtd = rec.getInt('qtd_por_kit')
        if (!qtd) {
          qtd = 1
          rec.set('qtd_por_kit', 1)
        }
        const q = primeiro('prod_quantidades', 'numero = {:numero}', { numero: qtd })
        if (!q) return { status: 400, msg: 'A quantidade ' + qtd + ' não está cadastrada.' }
        const mudouQtd = criando || qtd !== original.getInt('qtd_por_kit')
        if (mudouQtd && !q.getBool('ativo'))
          return { status: 400, msg: 'A quantidade ' + qtd + ' está desativada.' }
        sku += '-Q' + doisDigitos(qtd)
      }
      rec.set('sku', sku)
    }
    const outro = primeiro('prec_produtos', 'sku = {:sku} && id != {:id}', {
      sku: rec.getString('sku'),
      id: rec.id || '',
    })
    if (outro)
      return { status: 400, msg: 'Já existe um produto com o SKU ' + rec.getString('sku') + '.' }
    return null
  }
  function espelharSku(rec) {
    const origem = rec.getString('origem_id')
    if (!origem) return
    const prod = buscar('produtos', origem)
    if (!prod || prod.getString('sku') === rec.getString('sku')) return
    prod.set('sku', rec.getString('sku'))
    $app.save(prod)
  }
  // ---- fim da regra do SKU ----

  const erro = aplicarRegraSku(e.record, e, false, e.record.original())
  if (erro) {
    if (erro.status === 403) throw new ForbiddenError(erro.msg)
    throw new BadRequestError(erro.msg)
  }
  e.next()
  espelharSku(e.record)
}, 'prec_produtos')

onRecordCreateRequest((e) => {
  e.record.set(
    'codigo',
    String(e.record.getString('codigo') || '')
      .trim()
      .toUpperCase(),
  )
  e.next()
}, 'prod_temas')

onRecordCreateRequest((e) => {
  e.record.set(
    'codigo',
    String(e.record.getString('codigo') || '')
      .trim()
      .toUpperCase(),
  )
  e.next()
}, 'prod_tipos')

onRecordUpdateRequest((e) => {
  // ---- travas dos códigos do SKU (cópia idêntica nos callbacks; ver cabeçalho) ----
  function contar(filtro, params) {
    try {
      return $app.findRecordsByFilter('prec_produtos', filtro, '', 0, 0, params).length
    } catch (_) {
      return 0
    }
  }
  function usoDoRegistro(colecao, rec) {
    if (colecao === 'prod_temas') return contar('tema = {:id}', { id: rec.id })
    if (colecao === 'prod_tipos') return contar('tipo_produto = {:id}', { id: rec.id })
    if (colecao === 'prod_modelos') {
      return contar('tema = {:tema} && modelo_num = {:numero}', {
        tema: rec.getString('tema'),
        numero: rec.getInt('numero'),
      })
    }
    if (colecao === 'prod_quantidades') {
      let livre = null
      try {
        livre = $app.findFirstRecordByFilter('prod_temas', "codigo = 'LIVRE'")
      } catch (_) {
        livre = null
      }
      if (!livre) return 0
      const n = rec.getInt('numero')
      if (n === 1)
        return contar('tema = {:tema} && (qtd_por_kit = 1 || qtd_por_kit = 0)', { tema: livre.id })
      return contar('tema = {:tema} && qtd_por_kit = {:n}', { tema: livre.id, n: n })
    }
    return 0
  }
  function rotulo(colecao, rec) {
    if (colecao === 'prod_temas') return 'O tema ' + rec.getString('codigo')
    if (colecao === 'prod_tipos') return 'O tipo ' + rec.getString('codigo')
    if (colecao === 'prod_modelos') return 'O modelo ' + rec.getInt('numero')
    return 'A quantidade ' + rec.getInt('numero')
  }
  function emProdutos(n) {
    return n === 1 ? '1 produto' : n + ' produtos'
  }
  // ---- fim das travas ----

  const colecao = 'prod_temas'
  const rec = e.record
  const orig = rec.original()
  rec.set(
    'codigo',
    String(rec.getString('codigo') || '')
      .trim()
      .toUpperCase(),
  )
  if (orig.getString('codigo') === 'LIVRE') {
    if (rec.getString('codigo') !== 'LIVRE')
      throw new BadRequestError('O código do tema LIVRE não pode ser alterado.')
    if (!rec.getBool('ativo')) throw new BadRequestError('O tema LIVRE não pode ser desativado.')
  }
  const travados = ['codigo']
  let mudou = false
  for (let i = 0; i < travados.length; i++) {
    if (String(rec.get(travados[i])) !== String(orig.get(travados[i]))) mudou = true
  }
  if (mudou) {
    const n = usoDoRegistro(colecao, orig)
    if (n > 0) {
      throw new BadRequestError(
        rotulo(colecao, orig) + ' já está em ' + emProdutos(n) + ' e não pode ser alterado.',
      )
    }
  }
  e.next()
}, 'prod_temas')

onRecordDeleteRequest((e) => {
  // ---- travas dos códigos do SKU (cópia idêntica nos callbacks; ver cabeçalho) ----
  function contar(filtro, params) {
    try {
      return $app.findRecordsByFilter('prec_produtos', filtro, '', 0, 0, params).length
    } catch (_) {
      return 0
    }
  }
  function usoDoRegistro(colecao, rec) {
    if (colecao === 'prod_temas') return contar('tema = {:id}', { id: rec.id })
    if (colecao === 'prod_tipos') return contar('tipo_produto = {:id}', { id: rec.id })
    if (colecao === 'prod_modelos') {
      return contar('tema = {:tema} && modelo_num = {:numero}', {
        tema: rec.getString('tema'),
        numero: rec.getInt('numero'),
      })
    }
    if (colecao === 'prod_quantidades') {
      let livre = null
      try {
        livre = $app.findFirstRecordByFilter('prod_temas', "codigo = 'LIVRE'")
      } catch (_) {
        livre = null
      }
      if (!livre) return 0
      const n = rec.getInt('numero')
      if (n === 1)
        return contar('tema = {:tema} && (qtd_por_kit = 1 || qtd_por_kit = 0)', { tema: livre.id })
      return contar('tema = {:tema} && qtd_por_kit = {:n}', { tema: livre.id, n: n })
    }
    return 0
  }
  function rotulo(colecao, rec) {
    if (colecao === 'prod_temas') return 'O tema ' + rec.getString('codigo')
    if (colecao === 'prod_tipos') return 'O tipo ' + rec.getString('codigo')
    if (colecao === 'prod_modelos') return 'O modelo ' + rec.getInt('numero')
    return 'A quantidade ' + rec.getInt('numero')
  }
  function emProdutos(n) {
    return n === 1 ? '1 produto' : n + ' produtos'
  }
  // ---- fim das travas ----

  const colecao = 'prod_temas'
  if (colecao === 'prod_temas' && e.record.getString('codigo') === 'LIVRE') {
    throw new BadRequestError('O tema LIVRE não pode ser excluído.')
  }
  const n = usoDoRegistro(colecao, e.record)
  if (n > 0) {
    throw new BadRequestError(
      rotulo(colecao, e.record) +
        ' já está em ' +
        emProdutos(n) +
        ' e não pode ser excluído. Desative em vez de excluir.',
    )
  }
  e.next()
}, 'prod_temas')

onRecordUpdateRequest((e) => {
  // ---- travas dos códigos do SKU (cópia idêntica nos callbacks; ver cabeçalho) ----
  function contar(filtro, params) {
    try {
      return $app.findRecordsByFilter('prec_produtos', filtro, '', 0, 0, params).length
    } catch (_) {
      return 0
    }
  }
  function usoDoRegistro(colecao, rec) {
    if (colecao === 'prod_temas') return contar('tema = {:id}', { id: rec.id })
    if (colecao === 'prod_tipos') return contar('tipo_produto = {:id}', { id: rec.id })
    if (colecao === 'prod_modelos') {
      return contar('tema = {:tema} && modelo_num = {:numero}', {
        tema: rec.getString('tema'),
        numero: rec.getInt('numero'),
      })
    }
    if (colecao === 'prod_quantidades') {
      let livre = null
      try {
        livre = $app.findFirstRecordByFilter('prod_temas', "codigo = 'LIVRE'")
      } catch (_) {
        livre = null
      }
      if (!livre) return 0
      const n = rec.getInt('numero')
      if (n === 1)
        return contar('tema = {:tema} && (qtd_por_kit = 1 || qtd_por_kit = 0)', { tema: livre.id })
      return contar('tema = {:tema} && qtd_por_kit = {:n}', { tema: livre.id, n: n })
    }
    return 0
  }
  function rotulo(colecao, rec) {
    if (colecao === 'prod_temas') return 'O tema ' + rec.getString('codigo')
    if (colecao === 'prod_tipos') return 'O tipo ' + rec.getString('codigo')
    if (colecao === 'prod_modelos') return 'O modelo ' + rec.getInt('numero')
    return 'A quantidade ' + rec.getInt('numero')
  }
  function emProdutos(n) {
    return n === 1 ? '1 produto' : n + ' produtos'
  }
  // ---- fim das travas ----

  const colecao = 'prod_tipos'
  const rec = e.record
  const orig = rec.original()
  rec.set(
    'codigo',
    String(rec.getString('codigo') || '')
      .trim()
      .toUpperCase(),
  )
  const travados = ['codigo', 'tem_modelo']
  let mudou = false
  for (let i = 0; i < travados.length; i++) {
    if (String(rec.get(travados[i])) !== String(orig.get(travados[i]))) mudou = true
  }
  if (mudou) {
    const n = usoDoRegistro(colecao, orig)
    if (n > 0) {
      throw new BadRequestError(
        rotulo(colecao, orig) + ' já está em ' + emProdutos(n) + ' e não pode ser alterado.',
      )
    }
  }
  e.next()
}, 'prod_tipos')

onRecordDeleteRequest((e) => {
  // ---- travas dos códigos do SKU (cópia idêntica nos callbacks; ver cabeçalho) ----
  function contar(filtro, params) {
    try {
      return $app.findRecordsByFilter('prec_produtos', filtro, '', 0, 0, params).length
    } catch (_) {
      return 0
    }
  }
  function usoDoRegistro(colecao, rec) {
    if (colecao === 'prod_temas') return contar('tema = {:id}', { id: rec.id })
    if (colecao === 'prod_tipos') return contar('tipo_produto = {:id}', { id: rec.id })
    if (colecao === 'prod_modelos') {
      return contar('tema = {:tema} && modelo_num = {:numero}', {
        tema: rec.getString('tema'),
        numero: rec.getInt('numero'),
      })
    }
    if (colecao === 'prod_quantidades') {
      let livre = null
      try {
        livre = $app.findFirstRecordByFilter('prod_temas', "codigo = 'LIVRE'")
      } catch (_) {
        livre = null
      }
      if (!livre) return 0
      const n = rec.getInt('numero')
      if (n === 1)
        return contar('tema = {:tema} && (qtd_por_kit = 1 || qtd_por_kit = 0)', { tema: livre.id })
      return contar('tema = {:tema} && qtd_por_kit = {:n}', { tema: livre.id, n: n })
    }
    return 0
  }
  function rotulo(colecao, rec) {
    if (colecao === 'prod_temas') return 'O tema ' + rec.getString('codigo')
    if (colecao === 'prod_tipos') return 'O tipo ' + rec.getString('codigo')
    if (colecao === 'prod_modelos') return 'O modelo ' + rec.getInt('numero')
    return 'A quantidade ' + rec.getInt('numero')
  }
  function emProdutos(n) {
    return n === 1 ? '1 produto' : n + ' produtos'
  }
  // ---- fim das travas ----

  const colecao = 'prod_tipos'
  const n = usoDoRegistro(colecao, e.record)
  if (n > 0) {
    throw new BadRequestError(
      rotulo(colecao, e.record) +
        ' já está em ' +
        emProdutos(n) +
        ' e não pode ser excluído. Desative em vez de excluir.',
    )
  }
  e.next()
}, 'prod_tipos')

onRecordUpdateRequest((e) => {
  // ---- travas dos códigos do SKU (cópia idêntica nos callbacks; ver cabeçalho) ----
  function contar(filtro, params) {
    try {
      return $app.findRecordsByFilter('prec_produtos', filtro, '', 0, 0, params).length
    } catch (_) {
      return 0
    }
  }
  function usoDoRegistro(colecao, rec) {
    if (colecao === 'prod_temas') return contar('tema = {:id}', { id: rec.id })
    if (colecao === 'prod_tipos') return contar('tipo_produto = {:id}', { id: rec.id })
    if (colecao === 'prod_modelos') {
      return contar('tema = {:tema} && modelo_num = {:numero}', {
        tema: rec.getString('tema'),
        numero: rec.getInt('numero'),
      })
    }
    if (colecao === 'prod_quantidades') {
      let livre = null
      try {
        livre = $app.findFirstRecordByFilter('prod_temas', "codigo = 'LIVRE'")
      } catch (_) {
        livre = null
      }
      if (!livre) return 0
      const n = rec.getInt('numero')
      if (n === 1)
        return contar('tema = {:tema} && (qtd_por_kit = 1 || qtd_por_kit = 0)', { tema: livre.id })
      return contar('tema = {:tema} && qtd_por_kit = {:n}', { tema: livre.id, n: n })
    }
    return 0
  }
  function rotulo(colecao, rec) {
    if (colecao === 'prod_temas') return 'O tema ' + rec.getString('codigo')
    if (colecao === 'prod_tipos') return 'O tipo ' + rec.getString('codigo')
    if (colecao === 'prod_modelos') return 'O modelo ' + rec.getInt('numero')
    return 'A quantidade ' + rec.getInt('numero')
  }
  function emProdutos(n) {
    return n === 1 ? '1 produto' : n + ' produtos'
  }
  // ---- fim das travas ----

  const colecao = 'prod_modelos'
  const rec = e.record
  const orig = rec.original()
  const travados = ['tema', 'numero']
  let mudou = false
  for (let i = 0; i < travados.length; i++) {
    if (String(rec.get(travados[i])) !== String(orig.get(travados[i]))) mudou = true
  }
  if (mudou) {
    const n = usoDoRegistro(colecao, orig)
    if (n > 0) {
      throw new BadRequestError(
        rotulo(colecao, orig) + ' já está em ' + emProdutos(n) + ' e não pode ser alterado.',
      )
    }
  }
  e.next()
}, 'prod_modelos')

onRecordDeleteRequest((e) => {
  // ---- travas dos códigos do SKU (cópia idêntica nos callbacks; ver cabeçalho) ----
  function contar(filtro, params) {
    try {
      return $app.findRecordsByFilter('prec_produtos', filtro, '', 0, 0, params).length
    } catch (_) {
      return 0
    }
  }
  function usoDoRegistro(colecao, rec) {
    if (colecao === 'prod_temas') return contar('tema = {:id}', { id: rec.id })
    if (colecao === 'prod_tipos') return contar('tipo_produto = {:id}', { id: rec.id })
    if (colecao === 'prod_modelos') {
      return contar('tema = {:tema} && modelo_num = {:numero}', {
        tema: rec.getString('tema'),
        numero: rec.getInt('numero'),
      })
    }
    if (colecao === 'prod_quantidades') {
      let livre = null
      try {
        livre = $app.findFirstRecordByFilter('prod_temas', "codigo = 'LIVRE'")
      } catch (_) {
        livre = null
      }
      if (!livre) return 0
      const n = rec.getInt('numero')
      if (n === 1)
        return contar('tema = {:tema} && (qtd_por_kit = 1 || qtd_por_kit = 0)', { tema: livre.id })
      return contar('tema = {:tema} && qtd_por_kit = {:n}', { tema: livre.id, n: n })
    }
    return 0
  }
  function rotulo(colecao, rec) {
    if (colecao === 'prod_temas') return 'O tema ' + rec.getString('codigo')
    if (colecao === 'prod_tipos') return 'O tipo ' + rec.getString('codigo')
    if (colecao === 'prod_modelos') return 'O modelo ' + rec.getInt('numero')
    return 'A quantidade ' + rec.getInt('numero')
  }
  function emProdutos(n) {
    return n === 1 ? '1 produto' : n + ' produtos'
  }
  // ---- fim das travas ----

  const colecao = 'prod_modelos'
  const n = usoDoRegistro(colecao, e.record)
  if (n > 0) {
    throw new BadRequestError(
      rotulo(colecao, e.record) +
        ' já está em ' +
        emProdutos(n) +
        ' e não pode ser excluído. Desative em vez de excluir.',
    )
  }
  e.next()
}, 'prod_modelos')

onRecordUpdateRequest((e) => {
  // ---- travas dos códigos do SKU (cópia idêntica nos callbacks; ver cabeçalho) ----
  function contar(filtro, params) {
    try {
      return $app.findRecordsByFilter('prec_produtos', filtro, '', 0, 0, params).length
    } catch (_) {
      return 0
    }
  }
  function usoDoRegistro(colecao, rec) {
    if (colecao === 'prod_temas') return contar('tema = {:id}', { id: rec.id })
    if (colecao === 'prod_tipos') return contar('tipo_produto = {:id}', { id: rec.id })
    if (colecao === 'prod_modelos') {
      return contar('tema = {:tema} && modelo_num = {:numero}', {
        tema: rec.getString('tema'),
        numero: rec.getInt('numero'),
      })
    }
    if (colecao === 'prod_quantidades') {
      let livre = null
      try {
        livre = $app.findFirstRecordByFilter('prod_temas', "codigo = 'LIVRE'")
      } catch (_) {
        livre = null
      }
      if (!livre) return 0
      const n = rec.getInt('numero')
      if (n === 1)
        return contar('tema = {:tema} && (qtd_por_kit = 1 || qtd_por_kit = 0)', { tema: livre.id })
      return contar('tema = {:tema} && qtd_por_kit = {:n}', { tema: livre.id, n: n })
    }
    return 0
  }
  function rotulo(colecao, rec) {
    if (colecao === 'prod_temas') return 'O tema ' + rec.getString('codigo')
    if (colecao === 'prod_tipos') return 'O tipo ' + rec.getString('codigo')
    if (colecao === 'prod_modelos') return 'O modelo ' + rec.getInt('numero')
    return 'A quantidade ' + rec.getInt('numero')
  }
  function emProdutos(n) {
    return n === 1 ? '1 produto' : n + ' produtos'
  }
  // ---- fim das travas ----

  const colecao = 'prod_quantidades'
  const rec = e.record
  const orig = rec.original()
  const travados = ['numero']
  let mudou = false
  for (let i = 0; i < travados.length; i++) {
    if (String(rec.get(travados[i])) !== String(orig.get(travados[i]))) mudou = true
  }
  if (mudou) {
    const n = usoDoRegistro(colecao, orig)
    if (n > 0) {
      throw new BadRequestError(
        rotulo(colecao, orig) + ' já está em ' + emProdutos(n) + ' e não pode ser alterado.',
      )
    }
  }
  e.next()
}, 'prod_quantidades')

onRecordDeleteRequest((e) => {
  // ---- travas dos códigos do SKU (cópia idêntica nos callbacks; ver cabeçalho) ----
  function contar(filtro, params) {
    try {
      return $app.findRecordsByFilter('prec_produtos', filtro, '', 0, 0, params).length
    } catch (_) {
      return 0
    }
  }
  function usoDoRegistro(colecao, rec) {
    if (colecao === 'prod_temas') return contar('tema = {:id}', { id: rec.id })
    if (colecao === 'prod_tipos') return contar('tipo_produto = {:id}', { id: rec.id })
    if (colecao === 'prod_modelos') {
      return contar('tema = {:tema} && modelo_num = {:numero}', {
        tema: rec.getString('tema'),
        numero: rec.getInt('numero'),
      })
    }
    if (colecao === 'prod_quantidades') {
      let livre = null
      try {
        livre = $app.findFirstRecordByFilter('prod_temas', "codigo = 'LIVRE'")
      } catch (_) {
        livre = null
      }
      if (!livre) return 0
      const n = rec.getInt('numero')
      if (n === 1)
        return contar('tema = {:tema} && (qtd_por_kit = 1 || qtd_por_kit = 0)', { tema: livre.id })
      return contar('tema = {:tema} && qtd_por_kit = {:n}', { tema: livre.id, n: n })
    }
    return 0
  }
  function rotulo(colecao, rec) {
    if (colecao === 'prod_temas') return 'O tema ' + rec.getString('codigo')
    if (colecao === 'prod_tipos') return 'O tipo ' + rec.getString('codigo')
    if (colecao === 'prod_modelos') return 'O modelo ' + rec.getInt('numero')
    return 'A quantidade ' + rec.getInt('numero')
  }
  function emProdutos(n) {
    return n === 1 ? '1 produto' : n + ' produtos'
  }
  // ---- fim das travas ----

  const colecao = 'prod_quantidades'
  const n = usoDoRegistro(colecao, e.record)
  if (n > 0) {
    throw new BadRequestError(
      rotulo(colecao, e.record) +
        ' já está em ' +
        emProdutos(n) +
        ' e não pode ser excluído. Desative em vez de excluir.',
    )
  }
  e.next()
}, 'prod_quantidades')
