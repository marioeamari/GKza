# AGENTS.md — ERP GKza

## Regra de testes de regressão (obrigatória em toda sessão)

- Todo bug corrigido ganha um teste de regressão que reproduz o bug: o teste deve falhar com o código antigo e passar com a correção. Nome do teste: 'regressão: <descrição curta do bug> (vX.Y.Z)'.
- Toda instrução nova concluída ganha testes das regras de negócio que ela criou.
- Testes ficam AO LADO do arquivo testado (src/\*\*/arquivo.test.ts) ou em pocketbase/tests/ para hooks do servidor. Nunca na pasta tests/ da raiz (ela fica fora do contexto da Skip).
- É PROIBIDO apagar, pular (.skip), comentar ou afrouxar um teste existente para fazer a suíte passar. Se um teste antigo ficou errado por uma mudança pedida, ajustar o teste e explicar o motivo no resumo.
- Antes de concluir qualquer pedido: rodar npm run test e npm run build; os dois têm que passar. No resumo final, informar: testes criados, total de testes e total de falhas (deve ser zero).
- Registrar cada teste de regressão em REGRESSOES.md: data, versão, bug, arquivo do teste.

## Ambiente de servidor

- PocketBase usado pelos testes de servidor (pocketbase/tests/): **v0.23.12**, fixada em `pocketbase/tests/setup.ts` (constante `PB_VERSION`). Escolha de LTS compatível com os hooks JSVM usados (`$apis.requireAuth`, `$app.runInTransaction`, `$security.sha256`, `e.requestInfo()`).
- Versão do PocketBase que o Skip Cloud roda: NÃO confirmada pelo agente. Antes de fechar qualquer mudança de servidor, confirmar a versão real e, se diferente, alinhar `PB_VERSION`.
- O binário é baixado do GitHub Releases na primeira execução e guardado em cache no diretório temporário do sistema. Nenhuma credencial real: o superusuário de teste usa variáveis `PB_TEST_ADMIN_EMAIL` / `PB_TEST_ADMIN_SENHA` com valores falsos (padrões no próprio setup).
- Hooks do servidor: o JSVM roda callbacks de router/cron em pool separado; ler o corpo com `e.requestInfo().body` (`readBody` não existe).

## Notas de ambiente (convenções, não regras da Skip)

- O AGENTS.md não é lido automaticamente pela plataforma Skip no início de cada
  sessão: a memória persistente do projeto na Skip é a memória do agente
  (gerenciada pelas chamadas `remember`/`forget` do agente, não editável
  diretamente pelo usuário). Este arquivo existe para que QUALQUER agente
  (ou pessoa) que abra o repositório leia as regras acordadas — ele deve ser
  citado explicitamente nos pedidos ou mantido vivo nas notas de memória do
  agente para ter efeito em toda sessão.
