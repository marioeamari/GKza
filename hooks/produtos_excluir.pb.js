// Exclusão completa de produto (prec_produtos) com backup em backup_remocoes.
// ETAPA 3 — spec prescritivo do usuário. AJUSTES PRÉ-4 (desempenho):
//   - prec_kits, prec_triagem_grupos, orcamento_itens e kit_pedidos são lidos
//     UMA VEZ por chamada (paginação até o fim, SEM teto de 5000/10000) ANTES do laço de
//     ids, e a lista é reaproveitada em memória para todos os ids — a cópia é
//     atualizada em memória quando um registro muda (kit apagado, item sem
//     mais vínculos etc.). A transação continua sendo POR PRODUTO.
//   - Mesma leitura única na rota GET /backend/v1/produtos/excluir/previa.
//
// IMPORTANTÍSSIMO (JSVM): cada callback de routerAdd roda em pool separado —
// TODA a lógica vive 100% inline no callback (sem require de __hooks e sem
// declarações de topo compartilhadas). Duplicação entre callbacks é esperada.
//
// Segurança: rota exige $apis.requireAuth() e role admin ou gestor (403 para os
// demais). Filtros SEMPRE parametrizados (nunca ${} montado com dado do
// usuário). Nenhum log imprime dados pessoais ou financeiros.
//
// Regras gravadas aqui:
// - POST /backend/v1/produtos/excluir — corpo { ids: [ids de prec_produtos ou de
//   produtos] }, de 1 a 100 ids. Para CADA id: UM $app.runInTransaction; se qualquer passo
//   falha, nada é gravado para aquele id e o erro volta em `erros`.
//   1. Lê o prec_produtos e tudo que depende dele (precificacoes, matriz,
//      perfis tributarios, kits como produto_pai, origem em `produtos`).
//   2. Grava CADA item em backup_remocoes (motivo "exclusao_produto",
//      dados_json = JSON completo) ANTES de qualquer exclusão/limpeza.
//   3. Limpa referências em JSON/campos opcionais (itens de outros kits,
//      prec_triagem_grupos.membros, orcamento_itens.produtos_canais,
//      kit_pedidos.produto_referencia) — cada alteração também vem com backup
//      do estado anterior.
//   4. Apaga explicitamente prec_precificacoes, prec_matriz_classificacoes,
//      prec_perfis_tributarios e prec_kits (produto_pai) — antes do
//      prec_produtos, para todo mundo passar pelo backup.
//   5. Apaga o prec_produtos e o registro de origem em `produtos`.
//   6. produtos_base só é apagado se NENHUM outro produtos/prec_produtos
//      apontar para ele em base_origem, e nenhum kit ou composição o usar
//      na lista de itens (com backup antes).
//   7. NUNCA toca em producao_produtos, producao_dias_itens nem vendas.
// - GET /backend/v1/produtos/excluir/previa?id=... — só leitura: contagem de
//   cenários, kits (como produto_pai e como item de outros kits) e orçamentos
//   afetados, para a confirmação da tela.

// POST /backend/v1/produtos/excluir
routerAdd(
  'POST',
  '/backend/v1/produtos/excluir',
  (e) => {
    const auth = e.auth
    const role = auth ? auth.get('role') : ''
    if (!auth || !auth.id || (role !== 'admin' && role !== 'gestor')) {
      return e.json(403, { error: 'Apenas admin ou gestor pode excluir produtos.' })
    }

    const info = e.requestInfo()
    const body = (info && info.body) || {}
    const rawIds = body.ids
    // manter_base=true: o produtos_base nunca é apagado (catálogo preservado).
    const manterBase = body.manter_base === true

    if (!rawIds || !Array.isArray(rawIds) || rawIds.length === 0) {
      return e.json(400, { error: 'Informe a lista de ids (ids).' })
    }
    if (rawIds.length > 100) {
      return e.json(400, { error: 'Máximo de 100 produtos por chamada.' })
    }
    const ids = []
    for (let i = 0; i < rawIds.length; i++) {
      const v = String(rawIds[i] || '').trim()
      if (v) ids.push(v)
    }
    if (ids.length === 0) {
      return e.json(400, { error: 'Informe a lista de ids (ids).' })
    }

    // ---------- helpers (inline) ----------
    function exportarRegistro(rec) {
      try {
        return rec.publicExport()
      } catch (_) {}
      const dados = {}
      try {
        const campos = rec.collection().fields || []
        for (let i = 0; i < campos.length; i++) {
          const nome = campos[i].name || campos[i].get('name') || ''
          if (!nome) continue
          dados[nome] = rec.get(nome)
        }
      } catch (_) {}
      return dados
    }

    function gravarBackup(tx, colecao, registroId, rec) {
      const bkp = new Record($app.findCollectionByNameOrId('backup_remocoes'))
      bkp.set('origem_colecao', colecao)
      bkp.set('registro_id', registroId)
      bkp.set('motivo', 'exclusao_produto')
      bkp.set('dados_json', JSON.stringify(exportarRegistro(rec)))
      tx.save(bkp)
    }

    // Produto é item de JSON? aceita string pura, {produto}, {produto_id} ou {id}
    function jsonReferenciaProduto(item, produtoId) {
      if (item === produtoId) return true
      if (!item || typeof item !== 'object') return false
      return (
        (item.produto !== undefined && String(item.produto) === produtoId) ||
        (item.produto_id !== undefined && String(item.produto_id) === produtoId) ||
        (item.id !== undefined && String(item.id) === produtoId && item.nome === undefined)
      )
    }

    // Leitura paginada ATÉ O FIM (sem teto fixo) — lista de Records em memória.
    function lerTudo(colecao, filtro, params) {
      const saida = []
      const tamanhoPagina = 500
      let pagina = 1
      for (;;) {
        let lote = []
        try {
          lote = txApp().findRecordsByFilter(
            colecao,
            filtro || '',
            '',
            tamanhoPagina,
            (pagina - 1) * tamanhoPagina,
            params || {},
          )
        } catch (_) {
          lote = []
        }
        if (!lote || lote.length === 0) break
        for (let i = 0; i < lote.length; i++) saida.push(lote[i])
        if (lote.length < tamanhoPagina) break
        pagina++
      }
      return saida
    }

    function txApp() {
      return $app
    }
    // ---------- fim helpers ----------

    // ---------- Cargas únicas (uma vez por chamada, antes do laço) ----------
    // cópia em memória; atualizada quando um registro é alterado/apagado.
    const todosKits = lerTudo('prec_kits', '', {})
    const grupos = lerTudo('prec_triagem_grupos', '', {})
    const itensOrc = lerTudo('orcamento_itens', '', {})
    const pedidosKit = lerTudo('kit_pedidos', '', {})

    const kitsAlterados = []
    const vistosKits = {}
    const erros = []
    let excluidos = 0

    for (let n = 0; n < ids.length; n++) {
      let id = ids[n]
      try {
        // A tela Composição manda o id de `produtos`: usa o espelho dele. Sem
        // espelho (sobra de cadastro), apaga só o composto, também com backup.
        let composto = null
        try {
          $app.findRecordById('prec_produtos', id)
        } catch (_) {
          try {
            composto = $app.findRecordById('produtos', id)
          } catch (_) {
            composto = null
          }
        }
        if (composto) {
          let espelho = null
          try {
            espelho = $app.findFirstRecordByFilter('prec_produtos', 'origem_id = {:o}', { o: id })
          } catch (_) {
            espelho = null
          }
          if (!espelho) {
            $app.runInTransaction(function (tx) {
              gravarBackup(tx, 'produtos', composto.id, composto)
              tx.delete(composto)
            })
            excluidos++
            continue
          }
          id = espelho.id
        }
        $app.runInTransaction(function (tx) {
          // ---------- 1. Ler o produto e tudo que depende dele ----------
          let produto = null
          try {
            produto = tx.findRecordById('prec_produtos', id)
          } catch (_) {
            throw new Error('Produto não encontrado.')
          }

          const precificacoes = tx.findRecordsByFilter(
            'prec_precificacoes',
            'produto = {:p}',
            '',
            1000,
            0,
            { p: id },
          )
          const matriz = tx.findRecordsByFilter(
            'prec_matriz_classificacoes',
            'produto = {:p}',
            '',
            1000,
            0,
            { p: id },
          )
          const perfis = tx.findRecordsByFilter(
            'prec_perfis_tributarios',
            'produto = {:p}',
            '',
            1000,
            0,
            { p: id },
          )
          const kitsPai = tx.findRecordsByFilter('prec_kits', 'produto_pai = {:p}', '', 1000, 0, {
            p: id,
          })

          let origem = null
          const origemId = produto.getString('origem_id') || ''
          if (origemId) {
            try {
              origem = tx.findRecordById('produtos', origemId)
            } catch (_) {
              origem = null
            }
          }

          // ---------- 2. Backup de cada item ----------
          gravarBackup(tx, 'prec_produtos', produto.id, produto)
          for (let i = 0; i < precificacoes.length; i++)
            gravarBackup(tx, 'prec_precificacoes', precificacoes[i].id, precificacoes[i])
          for (let i = 0; i < matriz.length; i++)
            gravarBackup(tx, 'prec_matriz_classificacoes', matriz[i].id, matriz[i])
          for (let i = 0; i < perfis.length; i++)
            gravarBackup(tx, 'prec_perfis_tributarios', perfis[i].id, perfis[i])
          for (let i = 0; i < kitsPai.length; i++)
            gravarBackup(tx, 'prec_kits', kitsPai[i].id, kitsPai[i])
          if (origem) gravarBackup(tx, 'produtos', origem.id, origem)

          // ---------- 3. Limpar referências em JSON/campos opcionais ----------
          // 3a. itens de OUTROS kits que contenham este produto — usa a cópia
          // em memória (sem reler a coleção a cada id).
          for (let i = todosKits.length - 1; i >= 0; i--) {
            const kit = todosKits[i]
            if (kit.getString('produto_pai') === id) continue
            const itensBrutos = kit.getString('itens')
            let itens = itensBrutos
            if (typeof itens === 'string') {
              try {
                itens = JSON.parse(itens || '[]')
              } catch (_) {
                itens = []
              }
            }
            if (!Array.isArray(itens)) continue
            let mudou = false
            const novos = []
            for (let j = 0; j < itens.length; j++) {
              if (jsonReferenciaProduto(itens[j], id)) {
                mudou = true
              } else {
                novos.push(itens[j])
              }
            }
            if (!mudou) continue
            gravarBackup(tx, 'prec_kits', kit.id, kit)
            kit.set('itens', JSON.stringify(novos))
            tx.save(kit)
            const kitId = kit.id
            if (!vistosKits[kitId]) {
              vistosKits[kitId] = true
              let nomeKit = ''
              try {
                const pai = tx.findRecordById('prec_produtos', kit.getString('produto_pai'))
                nomeKit = pai.getString('nome') || ''
              } catch (_) {}
              kitsAlterados.push({ id: kitId, nome: nomeKit })
            }
          }

          // 3b. prec_triagem_grupos.membros — remover o id (cópia em memória)
          for (let i = grupos.length - 1; i >= 0; i--) {
            const grupo = grupos[i]
            const membrosBrutos = grupo.getString('membros')
            let membros = membrosBrutos
            if (typeof membros === 'string') {
              try {
                membros = JSON.parse(membros || '[]')
              } catch (_) {
                membros = []
              }
            }
            if (!Array.isArray(membros)) continue
            if (membros.indexOf(id) === -1) continue
            gravarBackup(tx, 'prec_triagem_grupos', grupo.id, grupo)
            const novos = []
            for (let j = 0; j < membros.length; j++) {
              if (String(membros[j]) !== id) novos.push(membros[j])
            }
            grupo.set('membros', JSON.stringify(novos))
            tx.save(grupo)
          }

          // 3c. orcamento_itens.produtos_canais — remover vínculos deste
          // produto (cópia em memória)
          for (let i = itensOrc.length - 1; i >= 0; i--) {
            const item = itensOrc[i]
            const pcBrutos = item.getString('produtos_canais')
            let pc = pcBrutos
            if (typeof pc === 'string') {
              try {
                pc = JSON.parse(pc || 'null')
              } catch (_) {
                pc = null
              }
            }
            if (!pc) continue
            let novos = null
            if (Array.isArray(pc)) {
              novos = []
              for (let j = 0; j < pc.length; j++) {
                if (jsonReferenciaProduto(pc[j], id)) continue
                novos.push(pc[j])
              }
            } else if (typeof pc === 'object') {
              // mapa { canalId: { produto_id, ... } } (formato antigo:
              // { produtoId: config }) — remove as chaves deste produto
              const chaves = Object.keys(pc)
              const restantes = {}
              let mudouMapa = false
              for (let j = 0; j < chaves.length; j++) {
                if (chaves[j] === id || jsonReferenciaProduto(pc[chaves[j]], id)) mudouMapa = true
                else restantes[chaves[j]] = pc[chaves[j]]
              }
              if (mudouMapa) novos = restantes
            }
            if (novos === null) continue
            gravarBackup(tx, 'orcamento_itens', item.id, item)
            item.set('produtos_canais', JSON.stringify(novos))
            tx.save(item)
          }

          // 3d. kit_pedidos.produto_referencia — deixar vazio (cópia em
          // memória; o set já deixa a cópia atualizada para o próximo id)
          for (let i = 0; i < pedidosKit.length; i++) {
            const pedido = pedidosKit[i]
            if (pedido.getString('produto_referencia') !== id) continue
            gravarBackup(tx, 'kit_pedidos', pedido.id, pedido)
            pedido.set('produto_referencia', '')
            tx.save(pedido)
          }

          // ---------- 4. Apagar dependentes explícitos (após backup) ----------
          for (let i = 0; i < precificacoes.length; i++) tx.delete(precificacoes[i])
          for (let i = 0; i < matriz.length; i++) tx.delete(matriz[i])
          for (let i = 0; i < perfis.length; i++) tx.delete(perfis[i])
          for (let i = 0; i < kitsPai.length; i++) tx.delete(kitsPai[i])

          // Cópia em memória acompanha o banco: kit apagado sai da lista
          // (para o próximo id do lote não tentar gravar registro já apagado).
          if (kitsPai.length > 0) {
            const apagados = {}
            for (let i = 0; i < kitsPai.length; i++) apagados[kitsPai[i].id] = true
            const restantes = []
            for (let i = 0; i < todosKits.length; i++) {
              if (!apagados[todosKits[i].id]) restantes.push(todosKits[i])
            }
            todosKits.length = 0
            for (let i = 0; i < restantes.length; i++) todosKits.push(restantes[i])
          }

          // ---------- 5. Apagar o produto e a origem ----------
          tx.delete(produto)
          if (origem) tx.delete(origem)

          // ---------- 6. produtos_base órfão ----------
          if (origem && !manterBase) {
            const baseId = origem.getString('base_origem') || ''
            const precBaseId = produto.getString('base_origem') || ''
            const candidatosBase = {}
            if (baseId) candidatosBase[baseId] = true
            if (precBaseId) candidatosBase[precBaseId] = true
            const chaves = Object.keys(candidatosBase)
            for (let i = 0; i < chaves.length; i++) {
              const baseIdAtual = chaves[i]
              if (!baseIdAtual) continue
              let outrosPrec = []
              let outrosProd = []
              try {
                outrosPrec = tx.findRecordsByFilter(
                  'prec_produtos',
                  'base_origem = {:b} && id != {:x}',
                  '',
                  1,
                  0,
                  { b: baseIdAtual, x: id },
                )
              } catch (_) {}
              try {
                outrosProd = tx.findRecordsByFilter(
                  'produtos',
                  'base_origem = {:b} && id != {:x}',
                  '',
                  1,
                  0,
                  { b: baseIdAtual, x: origem ? origem.id : '' },
                )
              } catch (_) {}
              if (outrosPrec.length > 0 || outrosProd.length > 0) continue
              // Kits e composições guardam o id do item de base dentro da lista, sem
              // base_origem: apagar o item deixaria o kit sem custo.
              let usadoEmLista = false
              const listas = [
                ['prec_kits', 'itens'],
                ['prec_produtos', 'composicao'],
                ['produtos', 'composicao'],
              ]
              for (let k = 0; k < listas.length && !usadoEmLista; k++) {
                usadoEmLista =
                  tx.findRecordsByFilter(listas[k][0], listas[k][1] + ' ~ {:b}', '', 1, 0, {
                    b: baseIdAtual,
                  }).length > 0
              }
              if (usadoEmLista) continue
              try {
                const base = tx.findRecordById('produtos_base', baseIdAtual)
                gravarBackup(tx, 'produtos_base', base.id, base)
                tx.delete(base)
              } catch (_) {
                // base já não existe — nada a fazer
              }
            }
          }

          // ---------- 7. producao/vendas intocados ----------
        })
        excluidos++
      } catch (err) {
        erros.push({ id: id, mensagem: String((err && err.message) || err) || 'Falha ao excluir.' })
      }
    }

    return e.json(200, {
      excluidos: excluidos,
      kits_alterados: kitsAlterados,
      erros: erros,
    })
  },
  $apis.requireAuth(),
)

// GET /backend/v1/produtos/excluir/previa?id=... — contagem para confirmação
routerAdd(
  'GET',
  '/backend/v1/produtos/excluir/previa',
  (e) => {
    const auth = e.auth
    const role = auth ? auth.get('role') : ''
    if (!auth || !auth.id || (role !== 'admin' && role !== 'gestor')) {
      return e.json(403, { error: 'Apenas admin ou gestor pode consultar a prévia de exclusão.' })
    }

    const info = e.requestInfo()
    const query = (info && info.query) || {}
    let id = String(query.id || '').trim()
    if (!id) {
      try {
        id = String(e.request.url.query().get('id') || '').trim()
      } catch (_) {
        id = ''
      }
    }
    if (!id) {
      return e.json(400, { error: 'Informe o id do produto (id).' })
    }

    let produto = null
    try {
      produto = $app.findRecordById('prec_produtos', id)
    } catch (_) {
      return e.json(404, { error: 'Produto não encontrado.' })
    }

    // cenários de precificação
    let cenarios = 0
    try {
      cenarios = $app.findRecordsByFilter('prec_precificacoes', 'produto = {:p}', '', 1000, 0, {
        p: id,
      }).length
    } catch (_) {}

    // kits como produto_pai
    let kitsPai = 0
    try {
      kitsPai = $app.findRecordsByFilter('prec_kits', 'produto_pai = {:p}', '', 1000, 0, {
        p: id,
      }).length
    } catch (_) {}

    // Leitura paginada ATÉ O FIM (sem teto fixo) — uma vez por chamada.
    function lerTudo(colecao) {
      const saida = []
      const tamanhoPagina = 500
      let pagina = 1
      for (;;) {
        let lote = []
        try {
          lote = $app.findRecordsByFilter(
            colecao,
            '',
            '',
            tamanhoPagina,
            (pagina - 1) * tamanhoPagina,
          )
        } catch (_) {
          lote = []
        }
        if (!lote || lote.length === 0) break
        for (let i = 0; i < lote.length; i++) saida.push(lote[i])
        if (lote.length < tamanhoPagina) break
        pagina++
      }
      return saida
    }

    // kits em que é ITEM de outro kit
    let kitsComoItem = 0
    function jsonReferenciaProduto(item, produtoId) {
      if (item === produtoId) return true
      if (!item || typeof item !== 'object') return false
      return (
        (item.produto !== undefined && String(item.produto) === produtoId) ||
        (item.produto_id !== undefined && String(item.produto_id) === produtoId) ||
        (item.id !== undefined && String(item.id) === produtoId && item.nome === undefined)
      )
    }
    try {
      const todosKits = lerTudo('prec_kits')
      for (let i = 0; i < todosKits.length; i++) {
        const kit = todosKits[i]
        if (kit.getString('produto_pai') === id) continue
        let itens = kit.getString('itens')
        if (typeof itens === 'string') {
          try {
            itens = JSON.parse(itens || '[]')
          } catch (_) {
            itens = []
          }
        }
        if (!Array.isArray(itens)) continue
        for (let j = 0; j < itens.length; j++) {
          if (jsonReferenciaProduto(itens[j], id)) {
            kitsComoItem++
            break
          }
        }
      }
    } catch (_) {}

    // orçamentos afetados (orcamento_itens com vínculo em produtos_canais)
    let orcamentos = 0
    const orcamentosVistos = {}
    try {
      const itensOrc = lerTudo('orcamento_itens')
      for (let i = 0; i < itensOrc.length; i++) {
        const item = itensOrc[i]
        let pc = item.getString('produtos_canais')
        if (typeof pc === 'string') {
          try {
            pc = JSON.parse(pc || 'null')
          } catch (_) {
            pc = null
          }
        }
        let afetado = false
        if (Array.isArray(pc)) {
          for (let j = 0; j < pc.length; j++) {
            if (jsonReferenciaProduto(pc[j], id)) {
              afetado = true
              break
            }
          }
        } else if (pc && typeof pc === 'object') {
          const chaves = Object.keys(pc)
          for (let j = 0; j < chaves.length; j++) {
            if (String(chaves[j]) === id || jsonReferenciaProduto(pc[chaves[j]], id)) {
              afetado = true
              break
            }
          }
        }
        if (afetado) {
          const oid = item.getString('orcamento') || ''
          if (oid && !orcamentosVistos[oid]) {
            orcamentosVistos[oid] = true
            orcamentos++
          }
        }
      }
    } catch (_) {}

    return e.json(200, {
      produto: {
        id: produto.id,
        sku: produto.getString('sku'),
        nome: produto.getString('nome'),
      },
      cenarios: cenarios,
      kits_pai: kitsPai,
      kits_como_item: kitsComoItem,
      orcamentos: orcamentos,
    })
  },
  $apis.requireAuth(),
)
