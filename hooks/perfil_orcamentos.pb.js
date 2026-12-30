// Perfil "Orçamentos": as coleções são fechadas pelas regras (migration 0164); aqui ficam
// as rotas próprias do sistema, que não passam por aquelas regras. O ponto usa a chave do
// aparelho, não o login, e segue igual para quem não está logado.
routerUse((e) => {
  if (
    e.auth &&
    e.auth.getString('role') === 'orcamentos' &&
    /^\/backend(\/|$)/.test(e.request.url.path)
  ) {
    throw new ForbiddenError('Seu acesso é só para orçamentos.')
  }
  return e.next()
})

// Dono do orçamento: sempre quem criou, nunca o que veio no pedido.
onRecordCreateRequest((e) => {
  const u = e.auth && e.auth.collection().name === 'users' ? e.auth.id : ''
  e.record.set('criado_por', u)
  e.next()
}, 'orcamentos')

onRecordUpdateRequest((e) => {
  e.record.set('criado_por', e.record.original().getString('criado_por'))
  e.next()
}, 'orcamentos')
