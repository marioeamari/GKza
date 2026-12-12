# PENDÊNCIA — anexo `parte-correcao-testes.md` não recebido

Este registro existe porque a rodada de **aplicação das trocas de busca-e-substituição**
(correção dos testes da ETAPA 4) terminou **sem aplicar nenhuma troca**: o anexo
`parte-correcao-testes.md`, que traz os pares "PROCURAR" / "SUBSTITUIR POR", não acompanhou
a mensagem (`save_uploaded_assets` = "No attachments found") e não existe em nenhuma pasta
do projeto. Nenhum par foi encontrado na árvore para aplicar.

## Estado verificado dos dois arquivos-alvo (nesta rodada)

- `pocketbase/tests/produtos-limpeza.test.ts` (207 linhas) — já contém o contrato
  pós-ETAPA 4 completo: `/produtos/exportar` (401 visitante / 403 gestor / 200 admin),
  excluir com `manter_base: true` preservando `produtos_base`, sem `manter_base` apagando
  o base órfão, 101 ids → 400 e `limpar-sobras` só admin com backup `limpeza_total`.
- `src/services/produtos-sync-dedupe.test.ts` (809 linhas) — já contém os 8 testes de
  dedupe de espelhos (casos a–d) e os de exclusão via rota `POST /backend/v1/produtos/excluir`.

Isso sugere que a rodada anterior (v0.0.397, interrompida por limite) pode ter gravado os
arquivos já na forma final — mas não é possível confirmar sem o documento com os pares.

## O que falta para fechar

1. Reenviar o anexo `parte-correcao-testes.md` (ou colar os pares no corpo do pedido).
2. Para cada par, na ordem: contar ocorrências do PROCURAR no arquivo — se não der
   exatamente 1, PARAR e reportar; senão trocar sem reformatar nada além do trecho.
3. Restaurar operadores escapados do chat: `&gt;` → `>`, `&lt;` → `<`, `=&gt;` → `=>`,
   `&amp;` → `&`, `&amp;&amp;` → `&&`.
4. Não tocar em `src/lib/pocketbase/schema.json` nem em `pocketbase/tests/pb_schema.json`.
5. Regras de qualidade do repo (AGENTS.md): lint, typecheck, build; a suíte não roda na
   plataforma — rodar `npm run test` e `npx vitest run --config vitest.servidor.config.ts`
   na máquina do usuário.
6. Commit com a contagem de trechos aplicados por arquivo.

## Regras que travam esta pendência (do usuário, verbatim)

> "Se algum PROCURAR não for encontrado exatamente uma vez, PARAR e me dizer qual, sem improvisar."

> "Arquivos: pocketbase/tests/produtos-limpeza.test.ts e src/services/produtos-sync-dedupe.test.ts. Não alterar nenhum outro arquivo."

> "TESTES AUTOMATIZADOS: nenhum teste apagado ou afrouxado; só exemplos completados e uma expectativa atualizada para o campo novo manter_base."
