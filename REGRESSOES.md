# REGRESSOES.md — ERP GKza

Histórico dos testes de regressão criados para bugs corrigidos, conforme a
"Regra de testes de regressão" do AGENTS.md (cada bug corrigido ganha um teste
que reproduz o bug: falha com o código antigo, passa com a correção).

> Preencher a cada correção: **data, versão, bug, arquivo do teste**.

## Testes de regressão

| Data       | Versão               | Bug                                                                                                  | Arquivo do teste                                  |
| ---------- | -------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| 2026-12-08 | v0.0.375+ (servidor) | regressão: visitante sem login não lista funcionários (list de `funcionarios` recusa acesso anônimo) | `pocketbase/tests/funcionarios-regressao.test.ts` |
| 2026-12-08 | v0.0.375+ (servidor) | regressão: campos ocultos pin e token_sessao nunca aparecem na resposta (migração 0158)              | `pocketbase/tests/funcionarios-regressao.test.ts` |

## Bugs conhecidos a corrigir

<!-- Bugs já identificados e ainda sem correção (e sem teste de regressão).
     Quando o bug for corrigido, mover a linha para a tabela acima com o teste
     criado. Se um bug já tem teste it.todo 'BUG CONHECIDO' no código, copiar a
     linha do teste aqui até a correção existir. -->

| Data       | Versão      | Bug                                                                                                                                                                                                                                                                                                                         | Onde consta                                                                            |
| ---------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 2026-12-08 | pré-0.0.366 | PIN de funcionário criado com hash calculado sobre id vazio no create (hook `funcionarios_pin.js` gravava sha256(':pin') antes de o registro ter id), invalidando o PIN de todo funcionário criado antes da v0.0.366 — precisa redefinir o PIN desses registros. Corrigido a partir da 0.0.366 (id definido antes do hash). | it.todo 'BUG CONHECIDO' em `src/services/funcionarios.ponto.test.ts` (~linhas 174-176) |

## Testes marcados como "BUG CONHECIDO" no código

<!-- it.todo / it.skip 'BUG CONHECIDO' encontrados na suíte. -->

- `src/services/funcionarios.ponto.test.ts` (~linhas 174-176): it.todo 'BUG CONHECIDO: PIN de funcionário criado antes da v0.0.366 teve hash calculado sobre id vazio — PIN inválido, precisa redefinição manual.'
