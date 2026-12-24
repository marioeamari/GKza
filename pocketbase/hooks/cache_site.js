// As páginas do sistema são sempre conferidas com o servidor antes de abrir:
// assim uma atualização aparece na hora, sem precisar de Ctrl+F5.
// API, painel e /assets (nomes únicos por versão) ficam de fora.
routerUse((e) => {
  const caminho = e.request.url.path
  if (!/^\/(api|backend|_|assets)(\/|$)/.test(caminho)) {
    e.response.header().set('Cache-Control', 'no-cache')
  }
  return e.next()
})
