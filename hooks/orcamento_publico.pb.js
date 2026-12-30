// Link público do orçamento: quem abre sem login não recebe custo nem vínculo interno.
// Os campos seguem gravados e aparecem normalmente para quem fez login.
onRecordEnrich((e) => {
  if (!e.requestInfo || !e.requestInfo.auth) {
    e.record.hide('composicao_receita', 'produtos_canais')
  }
  e.next()
}, 'orcamento_itens')
