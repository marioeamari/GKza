// Vínculo de códigos dos canais em lista (Lucro por Canais).
//
// A tela mostra cada código com o SKU sugerido e só manda o que a pessoa
// marcou: nada é vinculado sozinho.
//   POST /backend/v1/lucro/vincular-lista — admin/gestor
//        { canal, todos_canais, itens: [{ sku_canal, produto }] } (até 500)
//        Tudo ou nada: com um item recusado, nenhum é gravado e a resposta
//        (400) traz `recusados` com o motivo de cada um.
//   POST /backend/v1/lucro/desvincular — admin/gestor
//        { produto, sku_canal, canal } (canal = id do canal ou "todos")
//        Tira só o vínculo; venda já calculada não muda.
//
// As vendas pendentes são recalculadas pelo hook de prec_produtos em
// lucro_vendas.js (muda sku_por_canal → recalcula "sem_vinculo").
// JSVM: sem código de topo compartilhado. Testes: pocketbase/tests/lucro-vinculos.test.ts.

routerAdd(
  'POST',
  '/backend/v1/lucro/vincular-lista',
  (e) => {
    const role = e.auth ? e.auth.getString('role') : ''
    if (role !== 'admin' && role !== 'gestor')
      return e.json(403, { error: 'Apenas admin ou gestor.' })

    const min = (t) =>
      String(t == null ? '' : t)
        .trim()
        .toLowerCase()
    const corpo = e.requestInfo().body || {}
    const itens = Array.isArray(corpo.itens) ? corpo.itens : []
    const todos = corpo.todos_canais === true
    const canalId = String(corpo.canal || '').trim()
    if (itens.length === 0) return e.json(400, { error: 'Nenhum vínculo marcado.' })
    if (itens.length > 500) return e.json(400, { error: 'Envie até 500 vínculos por vez.' })
    if (!todos) {
      try {
        $app.findRecordById('prec_canais', canalId)
      } catch (_) {
        return e.json(400, { error: 'Canal não encontrado.' })
      }
    }
    const destino = todos ? 'todos' : canalId

    function pendentes(situacao) {
      try {
        return $app.countRecords('lucro_vendas', $dbx.exp(situacao))
      } catch (_) {
        return 0
      }
    }
    const semLucroAntes = pendentes("situacao != 'ok'")
    const semVinculoAntes = pendentes("situacao = 'sem_vinculo'")

    let recusados = []
    let novos = 0
    let jaExistiam = 0
    try {
      $app.runInTransaction((tx) => {
        const produtos = tx.findRecordsByFilter('prec_produtos', '', '', 0, 0)
        const porId = {}
        const porSku = {}
        const donos = {} // código → [{ id, sku, canal }]
        for (let i = 0; i < produtos.length; i++) {
          const p = produtos[i]
          let lista = []
          try {
            lista = JSON.parse(p.getString('sku_por_canal') || '[]') || []
          } catch (_) {
            lista = []
          }
          if (!Array.isArray(lista)) lista = []
          porId[p.id] = { reg: p, lista: lista, mudou: false }
          porSku[min(p.getString('sku'))] = p
          for (let k = 0; k < lista.length; k++) {
            const ap = lista[k] || {}
            const c = min(ap.canal)
            const codigos = String(ap.sku_externo || '').split(/[,;]/)
            for (let j = 0; j < codigos.length; j++) {
              const cod = min(codigos[j])
              if (!cod) continue
              if (!donos[cod]) donos[cod] = []
              donos[cod].push({
                id: p.id,
                sku: p.getString('sku'),
                canal: c === '' || c === 'global' ? 'todos' : c,
              })
            }
          }
        }

        for (let i = 0; i < itens.length; i++) {
          const item = itens[i] || {}
          const codigo = String(item.sku_canal || '').trim()
          const alvo = min(codigo)
          const prod = porId[String(item.produto || '')]
          const recusar = (motivo) => recusados.push({ sku_canal: codigo, motivo: motivo })
          if (!codigo || codigo.length > 120 || /[,;]/.test(codigo)) {
            recusar('Código vazio, longo demais ou com vírgula.')
            continue
          }
          if (!prod) {
            recusar('Produto não encontrado.')
            continue
          }
          const mesmoSku = porSku[alvo]
          if (mesmoSku) {
            if (mesmoSku.id === prod.reg.id) jaExistiam++
            else recusar('É o SKU do produto ' + mesmoSku.getString('sku') + '.')
            continue
          }
          const atuais = donos[alvo] || []
          let outro = null
          let tem = false
          for (let k = 0; k < atuais.length; k++) {
            const d = atuais[k]
            if (d.id === prod.reg.id) {
              if (d.canal === 'todos' || d.canal === min(destino)) tem = true
            } else if (todos || d.canal === 'todos' || d.canal === min(destino)) {
              outro = d
            }
          }
          if (outro) {
            recusar('Já está vinculado ao produto ' + outro.sku + '.')
            continue
          }
          if (tem) {
            jaExistiam++
            continue
          }
          prod.lista.push({ canal: destino, sku_externo: codigo })
          prod.mudou = true
          if (!donos[alvo]) donos[alvo] = []
          donos[alvo].push({
            id: prod.reg.id,
            sku: prod.reg.getString('sku'),
            canal: min(destino),
          })
          novos++
        }
        if (recusados.length > 0) throw new Error('recusados')
        const ids = Object.keys(porId)
        for (let i = 0; i < ids.length; i++) {
          const p = porId[ids[i]]
          if (!p.mudou) continue
          p.reg.set('sku_por_canal', p.lista)
          tx.save(p.reg)
        }
      })
    } catch (err) {
      if (recusados.length > 0)
        return e.json(400, {
          error: 'Nada foi gravado: ' + recusados.length + ' código(s) com problema.',
          recusados: recusados,
        })
      $app.logger().error('vincular-lista', 'erro', String(err))
      return e.json(400, { error: 'Não foi possível gravar os vínculos.' })
    }
    return e.json(200, {
      novos: novos,
      ja_existiam: jaExistiam,
      vendas_reconhecidas: Math.max(0, semVinculoAntes - pendentes("situacao = 'sem_vinculo'")),
      vendas_com_lucro: Math.max(0, semLucroAntes - pendentes("situacao != 'ok'")),
    })
  },
  $apis.requireAuth(),
)

routerAdd(
  'POST',
  '/backend/v1/lucro/desvincular',
  (e) => {
    const role = e.auth ? e.auth.getString('role') : ''
    if (role !== 'admin' && role !== 'gestor')
      return e.json(403, { error: 'Apenas admin ou gestor.' })
    const min = (t) =>
      String(t == null ? '' : t)
        .trim()
        .toLowerCase()
    const corpo = e.requestInfo().body || {}
    const alvo = min(corpo.sku_canal)
    const normal = (c) => (min(c) === '' || min(c) === 'global' ? 'todos' : min(c))
    const canal = normal(corpo.canal)
    let achou = false
    try {
      $app.runInTransaction((tx) => {
        const p = tx.findRecordById('prec_produtos', String(corpo.produto || ''))
        const lista = JSON.parse(p.getString('sku_por_canal') || '[]') || []
        const nova = []
        for (let i = 0; i < lista.length; i++) {
          const ap = lista[i] || {}
          if (normal(ap.canal) !== canal) {
            nova.push(ap)
            continue
          }
          const restam = []
          const codigos = String(ap.sku_externo || '').split(/[,;]/)
          for (let k = 0; k < codigos.length; k++) {
            if (min(codigos[k]) === alvo) achou = true
            else if (codigos[k].trim()) restam.push(codigos[k].trim())
          }
          if (restam.length > 0) nova.push({ canal: ap.canal, sku_externo: restam.join(', ') })
        }
        if (!alvo || !achou) return
        p.set('sku_por_canal', nova)
        tx.save(p)
      })
    } catch (_) {
      return e.json(400, { error: 'Não foi possível desfazer o vínculo.' })
    }
    if (!achou) return e.json(400, { error: 'Vínculo não encontrado.' })
    return e.json(200, { desvinculado: true })
  },
  $apis.requireAuth(),
)
