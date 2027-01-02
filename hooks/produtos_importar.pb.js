// Importação de produtos por planilha — ETAPA 5, fase 2.
//
// POST /backend/v1/produtos/importar — só admin ou gestor (403 para os outros).
// Corpo: { linhas: [...], simular?: boolean } — de 1 a 100 linhas por chamada.
// Cada linha: { linha, tema, tipo, modelo, quantidade, sku_fora_padrao, nome,
//               classificacao, base, custo, curva, apelidos }
//   - sku_fora_padrao preenchido = produto fora do padrão (tema/tipo/modelo vazios).
//   - quantidade > 1 = kit (prec_produtos tipo "kit" + prec_kits apontando para o
//     item de base, no mesmo formato que o KitDialog grava).
//   - quantidade 1 = unidade (registro em `produtos` + espelho em prec_produtos
//     com origem_id).
//   - base: nome EXATO (sem diferenciar maiúsculas) de um item de produtos_base.
//     Obrigatória, exceto em unidade de fabricação própria.
//   - custo vazio = custo_unitario do item de base.
//   - apelidos: "A;B;C" → sku_por_canal [{ canal: "todos", sku_externo }].
// A importação NUNCA cria tema, tipo, modelo nem quantidade.
//
// simular = true → só valida e devolve { ok, linhas: [{ linha, sku, forma, erro }] }.
// simular = false → valida tudo; com qualquer erro devolve 400 com as linhas e
// NADA é gravado; sem erro grava tudo em UMA transação e devolve
// { criados, skus }.
//
// A regra do SKU é a mesma de pocketbase/hooks/sku_produtos.js (gravações por
// $app.save não passam pelos hooks de requisição, então ela é aplicada aqui).
// IMPORTANTÍSSIMO (JSVM): sem require e sem código de topo compartilhado — tudo
// inline no callback. Filtros sempre parametrizados.
// Testes: pocketbase/tests/produtos-importar.test.ts.

routerAdd(
  'POST',
  '/backend/v1/produtos/importar',
  (e) => {
    const auth = e.auth
    const role = auth ? auth.getString('role') : ''
    if (role !== 'admin' && role !== 'gestor') {
      return e.json(403, { error: 'Apenas admin ou gestor pode importar produtos.' })
    }

    const corpo = e.requestInfo().body || {}
    const linhas = Array.isArray(corpo.linhas) ? corpo.linhas : null
    if (!linhas || linhas.length === 0) {
      return e.json(400, { error: 'Envie ao menos uma linha.' })
    }
    if (linhas.length > 100) {
      return e.json(400, { error: 'Máximo de 100 linhas por chamada.' })
    }
    const simular = corpo.simular === true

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
      const maiusc = String(txt == null ? '' : txt)
        .trim()
        .toUpperCase()
      let saida = ''
      for (let i = 0; i < maiusc.length; i++) {
        const ch = maiusc.charAt(i)
        saida += SEM_ACENTO[ch] || ch
      }
      return saida
    }
    function texto(v) {
      return String(v == null ? '' : v).trim()
    }
    function inteiro(v) {
      const t = texto(v)
      if (t === '') return 0
      const n = Number(t.replace(',', '.'))
      return isFinite(n) ? n : NaN
    }
    function doisDigitos(n) {
      return n < 10 ? '0' + n : String(n)
    }
    function primeiro(colecao, filtro, params) {
      try {
        return $app.findFirstRecordByFilter(colecao, filtro, params)
      } catch (_) {
        return null
      }
    }
    const cacheTema = {}
    const cacheTipo = {}
    const cacheBase = {}
    function temaPorCodigo(codigo) {
      if (!(codigo in cacheTema))
        cacheTema[codigo] = primeiro('prod_temas', 'codigo = {:c}', { c: codigo })
      return cacheTema[codigo]
    }
    function tipoPorCodigo(codigo) {
      if (!(codigo in cacheTipo))
        cacheTipo[codigo] = primeiro('prod_tipos', 'codigo = {:c}', { c: codigo })
      return cacheTipo[codigo]
    }
    function basePorNome(nome) {
      const chave = nome.toLowerCase()
      if (chave in cacheBase) return cacheBase[chave]
      let achado = null
      try {
        const candidatos = $app.findRecordsByFilter('produtos_base', 'nome ~ {:n}', '', 50, 0, {
          n: nome,
        })
        for (let i = 0; i < candidatos.length; i++) {
          if (texto(candidatos[i].getString('nome')).toLowerCase() === chave) {
            achado = candidatos[i]
            break
          }
        }
      } catch (_) {
        achado = null
      }
      cacheBase[chave] = achado
      return achado
    }

    // Apelido já usado por outro produto (mesma regra do vínculo no Lucro):
    // código repetido faria a venda cair no produto errado.
    function donoDoApelido(apelido) {
      const alvo = apelido.toLowerCase()
      let candidatos = []
      try {
        candidatos = $app.findRecordsByFilter('prec_produtos', 'sku_por_canal ~ {:s}', '', 200, 0, {
          s: apelido,
        })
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
          const codigos = String((lista[k] || {}).sku_externo || '').split(/[,;]/)
          for (let j = 0; j < codigos.length; j++) {
            if (texto(codigos[j]).toLowerCase() === alvo) return candidatos[i].getString('sku')
          }
        }
      }
      return ''
    }

    // ---------- validação de todas as linhas ----------
    const planos = []
    const resultado = []
    const skusNoArquivo = {}
    const apelidosNoArquivo = {}
    let temErro = false

    for (let i = 0; i < linhas.length; i++) {
      const l = linhas[i] || {}
      const numero = Number(l.linha) || i + 1
      const res = { linha: numero, sku: '', forma: '', erro: '' }
      resultado.push(res)
      const falha = (msg) => {
        res.erro = msg
        temErro = true
      }

      const nome = texto(l.nome)
      const skuFora = texto(l.sku_fora_padrao)
      const temaCod = normalizar(l.tema)
      const tipoCod = normalizar(l.tipo)
      const modelo = inteiro(l.modelo)
      let qtd = inteiro(l.quantidade)
      const curva = normalizar(l.curva)
      const classifInformada = texto(l.classificacao).toLowerCase()
      const baseNome = texto(l.base)
      // Só as telas mandam: id exato do item de base, ou o fornecedor de um
      // produto de revenda novo (o item de compra é criado junto com a venda).
      const baseId = texto(l.base_id)
      const fornecedorId = texto(l.base_fornecedor)
      const custoTxt = texto(l.custo)

      if (!nome) {
        falha('Informe o nome do produto.')
        continue
      }
      if (isNaN(qtd) || qtd < 0 || qtd > 99 || Math.floor(qtd) !== qtd) {
        falha('Quantidade inválida (use um número inteiro de 1 a 99).')
        continue
      }
      if (!qtd) qtd = 1
      if (isNaN(modelo) || modelo < 0 || modelo > 99 || Math.floor(modelo) !== modelo) {
        falha('Modelo inválido (use um número inteiro de 1 a 99).')
        continue
      }
      if (curva && curva !== 'A' && curva !== 'B' && curva !== 'C') {
        falha('Curva inválida (use A, B ou C).')
        continue
      }
      const ehKit = qtd > 1
      let classificacao = classifInformada || (ehKit ? 'kit' : 'revenda')
      if (ehKit) classificacao = 'kit'
      if (
        classificacao !== 'revenda' &&
        classificacao !== 'fabricacao_propria' &&
        classificacao !== 'kit'
      ) {
        falha('Classificação inválida (use revenda, fabricacao_propria ou kit).')
        continue
      }
      if (!ehKit && classificacao === 'kit') {
        falha('Kit precisa de quantidade maior que 1.')
        continue
      }
      res.forma = ehKit ? 'kit' : 'unidade'

      let custo = null
      if (custoTxt !== '') {
        custo = Number(custoTxt.replace(',', '.'))
        if (!isFinite(custo) || custo < 0) {
          falha('Custo inválido.')
          continue
        }
      }

      // ---- SKU ----
      let sku = ''
      let tema = null
      let tipo = null
      if (skuFora) {
        if (temaCod || tipoCod || modelo) {
          falha('Produto fora do padrão não tem tema, tipo nem modelo.')
          continue
        }
        sku = normalizar(skuFora)
        if (!/^[A-Z0-9]+(-[A-Z0-9]+)*$/.test(sku)) {
          falha('SKU fora do padrão inválido: use só letras, números e hífen, sem espaço.')
          continue
        }
      } else {
        if (!temaCod || !tipoCod) {
          falha('Informe o tema e o tipo (ou preencha sku_fora_padrao).')
          continue
        }
        tema = temaPorCodigo(temaCod)
        if (!tema) {
          falha('O tema ' + temaCod + ' não está cadastrado. Cadastre o tema antes de importar.')
          continue
        }
        tipo = tipoPorCodigo(tipoCod)
        if (!tipo) {
          falha('O tipo ' + tipoCod + ' não está cadastrado.')
          continue
        }
        if (!tema.getBool('ativo')) {
          falha('O tema ' + temaCod + ' está desativado.')
          continue
        }
        if (!tipo.getBool('ativo')) {
          falha('O tipo ' + tipoCod + ' está desativado.')
          continue
        }
        const ehLivre = temaCod === 'LIVRE'
        const usaModelo = tipo.getBool('tem_modelo') && !ehLivre
        sku = temaCod + '-' + tipoCod
        if (usaModelo) {
          if (!modelo) {
            falha('O tipo ' + tipoCod + ' exige o número do modelo.')
            continue
          }
          const m = primeiro('prod_modelos', 'tema = {:tema} && numero = {:numero}', {
            tema: tema.id,
            numero: modelo,
          })
          if (!m) {
            falha(
              'O modelo ' + doisDigitos(modelo) + ' não está cadastrado no tema ' + temaCod + '.',
            )
            continue
          }
          if (!m.getBool('ativo')) {
            falha('O modelo ' + doisDigitos(modelo) + ' está desativado.')
            continue
          }
          sku += '-M' + doisDigitos(modelo)
        } else if (modelo) {
          falha(
            ehLivre
              ? 'Produto do tema LIVRE não tem modelo.'
              : 'O tipo ' + tipoCod + ' não usa modelo.',
          )
          continue
        }
        if (ehLivre) {
          const q = primeiro('prod_quantidades', 'numero = {:numero}', { numero: qtd })
          if (!q) {
            falha('A quantidade ' + qtd + ' não está cadastrada.')
            continue
          }
          if (!q.getBool('ativo')) {
            falha('A quantidade ' + qtd + ' está desativada.')
            continue
          }
          sku += '-Q' + doisDigitos(qtd)
        } else if (ehKit) {
          falha('Kit com tema precisa ser do tema LIVRE (ou fora do padrão).')
          continue
        }
      }
      res.sku = sku

      if (skusNoArquivo[sku]) {
        falha('SKU ' + sku + ' repetido na planilha (linha ' + skusNoArquivo[sku] + ').')
        continue
      }
      skusNoArquivo[sku] = numero
      if (primeiro('prec_produtos', 'sku = {:sku}', { sku: sku })) {
        falha('Já existe um produto com o SKU ' + sku + '.')
        continue
      }

      // ---- base ----
      let base = null
      if (fornecedorId) {
        if (!primeiro('fornecedores', 'id = {:id}', { id: fornecedorId })) {
          falha('Escolha o fornecedor.')
          continue
        }
        if (!(custo > 0)) {
          falha('Informe o custo por unidade.')
          continue
        }
        if (basePorNome(nome)) {
          falha(
            'Já existe um item de compra com o nome "' +
              nome +
              '". Na lista de Produtos de Revenda, use "Criar SKU de venda" nele.',
          )
          continue
        }
      } else if (baseId) {
        base = primeiro('produtos_base', 'id = {:id}', { id: baseId })
        if (!base) {
          falha('Item de base não encontrado no catálogo.')
          continue
        }
      } else if (baseNome) {
        base = basePorNome(baseNome)
        if (!base) {
          falha('Item de base "' + baseNome + '" não encontrado no catálogo.')
          continue
        }
      } else if (ehKit || classificacao !== 'fabricacao_propria') {
        falha('Informe o item de base (coluna base).')
        continue
      }
      const custoDaBase = custo === null && !!base
      if (custo === null) custo = base ? Number(base.getFloat('custo_unitario')) || 0 : 0

      const apelidos = []
      const vistos = {}
      const partes = texto(l.apelidos).split(';')
      for (let k = 0; k < partes.length; k++) {
        const a = texto(partes[k])
        if (!a || vistos[a.toLowerCase()]) continue
        vistos[a.toLowerCase()] = true
        apelidos.push({ canal: 'todos', sku_externo: a })
      }
      let erroApelido = ''
      for (let k = 0; k < apelidos.length && !erroApelido; k++) {
        const a = apelidos[k].sku_externo
        const dono = donoDoApelido(a) || apelidosNoArquivo[a.toLowerCase()]
        if (dono) erroApelido = 'O apelido ' + a + ' já está no produto ' + dono + '.'
      }
      if (erroApelido) {
        falha(erroApelido)
        continue
      }
      for (let k = 0; k < apelidos.length; k++)
        apelidosNoArquivo[apelidos[k].sku_externo.toLowerCase()] = sku

      planos.push({
        numero: numero,
        nome: nome,
        sku: sku,
        ehKit: ehKit,
        qtd: qtd,
        classificacao: classificacao,
        tema: tema,
        tipo: tipo,
        modelo: modelo,
        curva: curva,
        foraPadrao: !!skuFora,
        base: base,
        fornecedorId: fornecedorId,
        custo: custo,
        custoDaBase: custoDaBase,
        apelidos: apelidos,
      })
    }

    if (simular) {
      return e.json(200, { ok: !temErro, linhas: resultado })
    }
    if (temErro) {
      return e.json(400, { error: 'Há linhas com erro: nada foi gravado.', linhas: resultado })
    }

    // ---------- gravação (tudo ou nada) ----------
    const skus = []
    try {
      $app.runInTransaction((txApp) => {
        const colProdutos = txApp.findCollectionByNameOrId('produtos')
        const colPrec = txApp.findCollectionByNameOrId('prec_produtos')
        const colKits = txApp.findCollectionByNameOrId('prec_kits')
        for (let i = 0; i < planos.length; i++) {
          const p = planos[i]
          if (p.fornecedorId) {
            const nova = new Record(txApp.findCollectionByNameOrId('produtos_base'))
            nova.set('nome', p.nome)
            nova.set('tipo', 'revenda')
            nova.set('fornecedor', p.fornecedorId)
            nova.set('custo_unitario', p.custo)
            nova.set('unidade', 'un')
            nova.set('dimensao_tipo', 'nenhuma')
            nova.set('ativo', true)
            try {
              const t = txApp.findFirstRecordByFilter('insumos_tipos', "codigo = 'revenda'")
              nova.set('tipo_ref', t.id)
            } catch (_) {
              // sem o tipo cadastrado: vale o campo tipo
            }
            txApp.save(nova)
            p.base = nova
          }
          // Fabricação própria tira o custo da composição: o custo informado
          // vira uma linha dela (senão a precificação calcularia custo zero).
          const composicao =
            p.classificacao === 'fabricacao_propria' && p.custo > 0
              ? [
                  {
                    id: 'C0',
                    codigo: 'C0',
                    descricao: 'Custo de fabricação',
                    qtd: 1,
                    unidade: 'un',
                    custo_unitario: p.custo,
                    categoria_custo: 'insumo',
                    // Custo veio do item de base: acompanha as mudanças dele.
                    insumo_id: p.custoDaBase ? p.base.id : '',
                  },
                ]
              : []
          const prec = new Record(colPrec)
          prec.set('nome', p.nome)
          prec.set('sku', p.sku)
          prec.set('status', 'ativo')
          prec.set('tema', p.tema ? p.tema.id : '')
          prec.set('tipo_produto', p.tipo ? p.tipo.id : '')
          prec.set('modelo_num', p.modelo || null)
          prec.set('curva', p.curva || '')
          prec.set('fora_padrao', p.foraPadrao)
          prec.set('sku_por_canal', p.apelidos)
          prec.set('composicao', composicao)
          if (p.base) prec.set('base_origem', p.base.id)

          if (p.ehKit) {
            prec.set('tipo', 'kit')
            prec.set('unidade', 'kit')
            prec.set('qtd_por_kit', p.qtd)
            prec.set('custo_aquisicao_unitario', 0)
            txApp.save(prec)
            const kit = new Record(colKits)
            kit.set('produto_pai', prec.id)
            kit.set('itens', [
              {
                produto_id: p.base.id,
                nome: p.base.getString('nome'),
                qtd_efetiva: p.qtd,
                custo_unitario: p.custo,
              },
            ])
            kit.set('custos_adicionais', [])
            txApp.save(kit)
          } else {
            const prod = new Record(colProdutos)
            prod.set('nome', p.nome)
            prod.set('sku', p.sku)
            prod.set('classificacao', p.classificacao)
            prod.set('status', 'ativo')
            prod.set('unidade', 'un')
            prod.set('custo_aquisicao', p.custo)
            prod.set('custo_total', p.custo)
            prod.set('composicao', composicao)
            prod.set('custo_composicao', composicao.length ? p.custo : 0)
            if (p.base) prod.set('base_origem', p.base.id)
            txApp.save(prod)

            prec.set('tipo', p.classificacao)
            prec.set('unidade', 'un')
            prec.set('qtd_por_kit', 1)
            prec.set('custo_aquisicao_unitario', p.custo)
            prec.set('origem_id', prod.id)
            if (p.base && p.base.getString('fornecedor'))
              prec.set('fornecedor', p.base.getString('fornecedor'))
            txApp.save(prec)
          }
          skus.push(p.sku)
        }
      })
    } catch (err) {
      return e.json(400, {
        error: 'Falha ao gravar: ' + String((err && err.message) || err) + '. Nada foi gravado.',
      })
    }

    return e.json(200, { criados: skus.length, skus: skus })
  },
  $apis.requireAuth(),
)
