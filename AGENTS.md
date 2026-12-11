# AGENTS.md — ERP GKza

## Regra de testes de regressão (obrigatória em toda sessão)

- Todo bug corrigido ganha um teste de regressão que reproduz o bug: o teste deve falhar com o código antigo e passar com a correção. Nome do teste: 'regressão: <descrição curta do bug> (vX.Y.Z)'.
- Toda instrução nova concluída ganha testes das regras de negócio que ela criou.
- Testes ficam AO LADO do arquivo testado (src/\*\*/arquivo.test.ts) ou em pocketbase/tests/ para hooks do servidor. Nunca na pasta tests/ da raiz (ela fica fora do contexto da Skip).
- É PROIBIDO apagar, pular (.skip), comentar ou afrouxar um teste existente para fazer a suíte passar. Se um teste antigo ficou errado por uma mudança pedida, ajustar o teste e explicar o motivo no resumo.
- Antes de concluir qualquer pedido: rodar npm run test e npm run build; os dois têm que passar. No resumo final, informar: testes criados, total de testes e total de falhas (deve ser zero).
- Registrar cada teste de regressão em REGRESSOES.md: data, versão, bug, arquivo do teste.
- Toda migration que alterar coleções atualiza pocketbase/tests/pb_schema.json no mesmo pedido, rodando `node scripts/gerar-pb-schema.mjs` (o servidor de teste importa esse retrato; migrations não rodam no PocketBase puro).
- O espelho src/lib/pocketbase/schema.json é REGERADO pela plataforma a cada sincronização e não traz campos hidden nem maxSelect. Campo hidden novo, relação/select múltiplo novo ou índice alterado por migration entram nos complementos do topo de scripts/gerar-pb-schema.mjs (CAMPOS_OCULTOS_COMPLEMENTO, MAX_SELECT_COMPLEMENTO, INDICES_SUBSTITUIDOS) no mesmo pedido. Nunca editar o schema.json à mão.
- Dentro de hooks do PocketBase, campo JSON se lê com `JSON.parse(record.getString('campo') || 'null')`. `record.get('campo')` devolve os BYTES do JSON (lista de números), não os dados.
- Datas lidas do banco vêm como "AAAA-MM-DD HH:MM:SS.sssZ" (com espaço). Comparar sempre como instante (`new Date(txt.replace(' ', 'T')).getTime()`), nunca como texto contra `toISOString()`.
- Comandos: `npm run test` roda só os testes de src/\*\* (sem PocketBase). Testes de servidor: `npx vitest run --config vitest.servidor.config.ts`.

## Ambiente de servidor

- PocketBase usado pelos testes de servidor (pocketbase/tests/): **v0.36.0**, fixada em `pocketbase/tests/setup.ts` (constante `PB_VERSION`).
- Versão do PocketBase que o Skip Cloud roda: **v0.36** (confirmada na documentação da Skip, que declara explicitamente "This project uses Skip Cloud as its backend (PocketBase v0.36)"). Resolvida a ressalva anterior ("NÃO confirmada"): a PB_VERSION dos testes agora é a mesma linha da versão real.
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
