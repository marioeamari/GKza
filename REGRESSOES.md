# REGRESSOES.md — ERP GKza

Histórico dos testes de regressão criados para bugs corrigidos, conforme a
"Regra de testes de regressão" do AGENTS.md (cada bug corrigido ganha um teste
que reproduz o bug: falha com o código antigo, passa com a correção).

> Preencher a cada correção: **data, versão, bug, arquivo do teste**.

## Testes de regressão

| Data       | Versão   | Bug                                                                                                                                                                                                                                                 | Arquivo do teste                                      |
| ---------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| 2026-12-08 | v0.0.354 | regressão: visitante sem login é recusado no list de funcionarios (v0.0.354) — migração 0154 fechou as regras públicas                                                                                                                              | `pocketbase/tests/funcionarios-regressao.test.ts`     |
| 2026-12-08 | v0.0.354 | regressão: visitante sem login é recusado no list de telegram_sessions (v0.0.354) — migração 0154 fechou as regras públicas                                                                                                                         | `pocketbase/tests/funcionarios-regressao.test.ts`     |
| 2026-12-08 | v0.0.354 | regressão: visitante sem login é recusado no view de funcionarios (v0.0.354) — migração 0154 fechou as regras públicas                                                                                                                              | `pocketbase/tests/funcionarios-regressao.test.ts`     |
| 2026-12-08 | v0.0.358 | regressão: campos ocultos pin e token_sessao nunca aparecem na resposta (v0.0.358) — migração 0158                                                                                                                                                  | `pocketbase/tests/funcionarios-regressao.test.ts`     |
| 2026-12-08 | v0.0.358 | regressão: campos ocultos não vazam mesmo com auth de usuário comum (v0.0.358) — migração 0158                                                                                                                                                      | `pocketbase/tests/funcionarios-regressao.test.ts`     |
| 2026-12-08 | v0.0.366 | regressão: PIN de funcionário criado com id definido casa com o hash do login (v0.0.366) — antes, id vazio invalidava o PIN                                                                                                                         | `pocketbase/tests/ponto-regressao.test.ts`            |
| 2026-12-08 | v0.0.356 | regressão: rotas do ponto leem campos do corpo com requestInfo().body (v0.0.356) — readBody não existe no JSVM                                                                                                                                      | `pocketbase/tests/ponto-regressao.test.ts`            |
| 2026-12-08 | v0.0.357 | regressão: X-Ponto-Token autentica chamada seguinte, sem header ou token inválido é recusado (v0.0.357)                                                                                                                                             | `pocketbase/tests/ponto-regressao.test.ts`            |
| 2026-12-08 | v0.0.357 | regressão: 5 PINs errados bloqueiam novas tentativas por 15 minutos (v0.0.357)                                                                                                                                                                      | `pocketbase/tests/ponto-regressao.test.ts`            |
| 2026-12-08 | v0.0.357 | regressão: login sem aparelho autorizado é recusado antes de tudo (v0.0.357) — migração 0157                                                                                                                                                        | `pocketbase/tests/ponto-regressao.test.ts`            |
| 2026-12-08 | v0.0.359 | regressão: prévia de exclusão devolve contagens de cenários e kits (v0.0.359)                                                                                                                                                                       | `pocketbase/tests/produtos-excluir-regressao.test.ts` |
| 2026-12-08 | v0.0.359 | regressão: exclusão de produto é recusada para quem não é admin nem gestor (v0.0.359)                                                                                                                                                               | `pocketbase/tests/produtos-excluir-regressao.test.ts` |
| 2026-12-08 | v0.0.359 | regressão: exclusão de produto grava backup, limpa kits/grupos e preserva produção (v0.0.359)                                                                                                                                                       | `pocketbase/tests/produtos-excluir-regressao.test.ts` |
| 2026-12-10 | v0.0.386 | regressão: localStorage/sessionStorage em memória no vitest (setup `src/test/setup.ts`, item D) — sem polyfill, qualquer módulo testado que tocasse storage quebrava a suíte inteira em ambiente node                                               | `src/test/setup.ts`                                   |
| 2026-12-10 | v0.0.387 | regressão: 5 PINs errados bloqueiam novas tentativas por 15 minutos — o bloqueio NUNCA valia: `ponto_api.js` comparava a data do banco ("AAAA-MM-DD HH:MM", com espaço) com `toISOString()` ("T") como texto; corrigido comparando em milissegundos | `pocketbase/tests/ponto-regressao.test.ts`            |
| 2026-12-10 | v0.0.387 | regressão: exclusão de produto limpa kits, grupos da Triagem e orçamentos — `record.get()` de campo JSON devolve BYTES no JSVM; nada era limpo. Corrigido com `getString()` + `JSON.parse` em `produtos_excluir.js`                                 | `pocketbase/tests/produtos-excluir-regressao.test.ts` |
| 2026-12-10 | v0.0.387 | regressão: pausar e retomar duas vezes mantém pausas como { inicio, fim } — mesma leitura em bytes corrompia `pausas` (`ponto_acoes.js`, `ponto_consultas.js`; também `descontos` e `dias_pendentes_fechamento` da folha)                           | `pocketbase/tests/ponto-pausas-regressao.test.ts`     |
| 2026-12-10 | v0.0.387 | regressão: itens do checklist chegam à tela como objetos, não como bytes (`ponto_checklists.js`)                                                                                                                                                    | `pocketbase/tests/ponto-pausas-regressao.test.ts`     |
| 2026-12-10 | v0.0.387 | regressão: duas estações novas sem token podem ser criadas — índice único do token legado passou a valer só para token preenchido (migração 0159)                                                                                                   | `pocketbase/tests/ponto-pausas-regressao.test.ts`     |
| 2026-12-10 | v0.0.387 | Rascunho do bot do Telegram (`draft_data`) era sempre perdido pela mesma leitura em bytes (`telegram_webhook.js`) — corrigido com `getString()`; sem teste de servidor ainda (depende do agente $ai do Skip Cloud)                                  | —                                                     |
| 2026-12-11 | v0.0.393 | regressão: ponto com origem 'fora_do_local' ou sem origem é recusado pelo serviço — `validarOrigemPontoPermitida` só devolvia {permitido:false} e o serviço ignorava; agora `exigirOrigemPontoPermitida` lança erro                                 | `src/services/funcionarios.ponto.test.ts`             |
| 2026-12-11 | v0.0.393 | regressão: baixa de compra no cartão debitando no próprio cartão fica PENDENTE na fatura — `isMetodoCredito` recebia só o id do método e nunca reconhecia crédito (lançava como pago); agora busca o registro do método                             | `src/services/despesas.baixa.test.ts`                 |
| 2026-12-11 | v0.0.393 | regressão: condição de taxa "cama, mesa e banho" casa com "Banho Banhão" — termos separados também por " e " / " ou " (`verificarCorrespondenciaCategoria`)                                                                                         | `src/lib/precificacao/calculo.test.ts`                |
| 2026-12-11 | v0.0.393 | regressão: filtro de empresa em Saídas Unitárias soma só a empresa filtrada (`calcularSaidasUnitarias`)                                                                                                                                             | `src/lib/lucro.test.ts`                               |
| 2026-12-11 | v0.0.393 | regressão: folha com data de quitação sem horário mantém o dia inteiro quitado (`obterTimestampQuitacaoFolha`)                                                                                                                                      | `src/lib/funcionarios.ponto-regra.test.ts`            |
| 2026-12-11 | v0.0.393 | regressão: Triagem — arrastar para a borda inferior ('depois') respeita a posição e permite levar o card para o fim; grupo com 1 membro deixa de existir ao desagrupar; grupos sem ordem vão para o fim (`triagemGrupos.ts`)                        | `src/lib/triagemGrupos.test.ts`                       |
| 2026-12-11 | v0.0.393 | regressão: Triagem — matriz com classificação sem legenda fica vermelha, não amarela (`triagemModelo.ts`)                                                                                                                                           | `src/lib/triagemModelo.test.ts`                       |
| 2026-12-11 | v0.0.393 | regressão: colagem da Shopee lê a coluna "Mensagem do Cliente" como pedido especial (sinônimos `mensagem do cliente` / `observacao do cliente`)                                                                                                     | `src/lib/expedicaoShopeeParser.test.ts`               |
| 2026-12-11 | v0.0.393 | regressão: PDF do orçamento escapa o nome da transportadora ("J&L" → "J&amp;L")                                                                                                                                                                     | `src/lib/precificacao/orcamentoCalculo.test.ts`       |
| 2026-12-11 | v0.0.393 | regressão: seletor de precificação barra também `fornecedores_produtos` (`filtrarItensParaSeletorPrecificacao`)                                                                                                                                     | `src/lib/classificacao-fornecedores.test.ts`          |

## Bugs conhecidos a corrigir

<!-- Bugs já identificados e ainda sem correção (e sem teste de regressão).
     Quando o bug for corrigido, mover a linha para a tabela acima com o teste
     criado. Se um bug já tem teste it.todo 'BUG CONHECIDO' no código, copiar a
     linha do teste aqui até a correção existir. -->

| Data       | Versão      | Bug                                                                                                                                                                                                                                                                                                                         | Onde consta                                                                            |
| ---------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 2026-12-08 | pré-0.0.366 | PIN de funcionário criado com hash calculado sobre id vazio no create (hook `funcionarios_pin.js` gravava sha256(':pin') antes de o registro ter id), invalidando o PIN de todo funcionário criado antes da v0.0.366 — precisa redefinir o PIN desses registros. Corrigido a partir da 0.0.366 (id definido antes do hash). | it.todo 'BUG CONHECIDO' em `src/services/funcionarios.ponto.test.ts` (~linhas 174-176) |
| 2026-12-11 | v0.0.393    | Sincronização do Google Agenda não segue `nextPageToken` (cron pede `maxResults=100`, manual 250): instâncias além da 1ª página não vêm e são APAGADAS como canceladas (ex.: ballet de janeiro).                                                                                                                            | it.todo 'BUG CONHECIDO' em `src/lib/googleAgendaSync.test.ts`                          |
| 2026-12-11 | v0.0.393    | `gerarOcorrenciasParaCompromissosLote` cria ocorrência de mês passado (2026-08) ao pedir 2026-09 com hoje em 10/09, e não cria a de 2026-09 do compromisso novo.                                                                                                                                                            | it.todo 'BUG CONHECIDO' em `src/services/despesas-cartao.test.ts`                      |

<!-- Item D (2026-12-10, v0.0.386): classificação estática das falhas restantes
     da suíte inteira. Nenhuma divergência nova teste x código-fonte foi
     encontrada além do bug do PIN já registrado acima: as suítes de src/** são
     consistentes com os módulos testados (auditoria da Parte B, v0.0.374/
     v0.0.385, re-verificada neste item). As falhas que o usuário viu em
     v0.0.385 eram de ambiente (localStorage/sessionStorage indefinidos no
     ambiente node do vitest), corrigidas pelo setup src/test/setup.ts — não
     eram bugs de sistema nem testes desatualizados. Nenhum teste foi apagado
     (classificação (c) vazia). -->

## Testes marcados como "BUG CONHECIDO" no código

<!-- it.todo / it.skip 'BUG CONHECIDO' encontrados na suíte. -->

- `src/services/funcionarios.ponto.test.ts` (~linhas 174-176): it.todo 'BUG CONHECIDO: PIN de funcionário criado antes da v0.0.366 teve hash calculado sobre id vazio — PIN inválido, precisa redefinição manual.'

## Testes a reescrever / removidos (classificação de 2026-12-11)

- 4 testes de `agruparDespesasParaVisualizacao` em `src/services/despesas.test.ts` viraram `it.todo('REESCREVER ...')`: a função passou (05/11) a devolver a lista única `contas` com abas por tipo de pagamento; `assinaturas`/`cartoes` ficaram vazios por compatibilidade.
- Removido "no caso de cartão de crédito, realinha competencia e data_vencimento..." (`despesas.test.ts`): substituído pela regra 0.0.291 (baixa de cartão nunca sobrescreve competência nem vencimento).
- Ajustados (teste desatualizado, código correto): fuso de São Paulo em `agendaRecorrencia.test.ts` e `triagemModelo.test.ts`; aspas simples do `pb.filter` em `funcionarios.test.ts` e `produtos-sync-dedupe.test.ts`; mocks com `filter`, `getString`, `window.localStorage`, compromisso e método buscados por id; data de hoje fixada nos testes de geração de ocorrências; regra de baixa exige categoria (05/11); dedução de quantidade por kit na Shopee; textos de rótulos da Triagem; ordem do menu com a Triagem.
