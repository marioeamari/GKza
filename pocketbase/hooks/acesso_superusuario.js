// TEMPORÁRIO: cria o acesso de superusuário do dono do sistema, para baixar o
// backup completo no painel do PocketBase. Remover depois do backup.
//
// E-mail e senha vêm SÓ dos segredos do projeto (GKZA_ADMIN_EMAIL e
// GKZA_ADMIN_SENHA); nunca ficam no código. Sem os dois segredos, não faz nada.
// Não cria rota: ninguém consegue acionar isto pela internet.
cronAdd('acesso_superusuario', '* * * * *', () => {
  const email = String($os.getenv('GKZA_ADMIN_EMAIL') || '')
    .trim()
    .toLowerCase()
  const senha = String($os.getenv('GKZA_ADMIN_SENHA') || '')
  if (!email || !senha) return
  if (senha.length < 14) {
    console.log('[AcessoSuperusuario] GKZA_ADMIN_SENHA precisa de 14 caracteres ou mais.')
    return
  }

  try {
    let conta = null
    try {
      conta = $app.findAuthRecordByEmail('_superusers', email)
    } catch (_) {
      // ainda não existe: criada abaixo
    }
    // Já está pronta: não regrava (regravar a senha derrubaria a sessão aberta).
    if (conta && conta.validatePassword(senha)) return

    if (!conta) {
      conta = new Record($app.findCollectionByNameOrId('_superusers'))
      conta.set('email', email)
    }
    conta.setPassword(senha)
    $app.save(conta)
    console.log('[AcessoSuperusuario] Acesso pronto.')
  } catch (err) {
    console.log('[AcessoSuperusuario] Falha ao preparar o acesso: ' + err)
  }
})
