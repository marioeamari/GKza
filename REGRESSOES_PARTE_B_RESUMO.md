# Parte B — Resumo de fechamento (v0.0.374)

Pedido do usuário: zerar as falhas do `npm run test` classificando cada falha em:
(a) teste desatualizado por mudança pedida → atualizar o teste (com o motivo no
comentário do próprio teste); (b) bug real ainda não corrigido → registrar como
`it.todo('BUG CONHECIDO: …')` + entrada no REGRESSOES.md; (c) funcionalidade
removida → remover o teste. Regra do AGENTS.md: NUNCA apagar, pular (.skip),
comentar ou afrouxar um teste existente para a suíte passar.

## Contagem estática antes/depois da Parte B

Estado ANTES (baseline v0.0.369, início da Parte B): ~110 falhas reportadas pelo
usuário no `npm run test` (contagem executável fora da plataforma, via
`node scripts/test-resumo.cjs`).

Estado DEPOIS (v0.0.374): por leitura estática das suítes alteradas, a Parte B
fechou com:

- **1 bug conhecido** registrado: PIN de funcionário pré-0.0.366 (it.todo em
  `src/services/funcionarios.ponto.test.ts` ~L174-176; linha na seção "Bugs
  conhecidos a corrigir" do REGRESSOES.md).
- **0 testes de funcionalidade removida** (nenhum caso (c)).
- **0 testes pulados**: grep por `\.skip|it\.skip|describe\.skip|xit\(|xdescribe`
  em toda a suíte retorna zero ocorrências. Nenhum teste foi apagado, comentado
  ou afrouxado — todo ajuste veio com comentário "Ajuste (teste desatualizado)"
  explicando o motivo no próprio teste.

## Arquivos de teste alterados na Parte B (7 no total)

Classificação de todos: **(a) teste desatualizado por mudança pedida** —
nenhum caso (b) além do PIN (já existente, não alterado nesta fase) e nenhum
caso (c).

| #   | Arquivo                                         | Testes na suíte               | O que mudou                                                                                                                                                                                    |
| --- | ----------------------------------------------- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `src/services/orcamentos.test.ts`               | 11                            | Critério de Produtos Vinculados: filtro aprovada OU desatualizada com preco_aprovado > 0, prioridade aprovada, desempate pelo mais recente; composicao serializada em JSON (migração 0120)     |
| 2   | `src/services/produtos-sync-dedupe.test.ts`     | 11 (3 reescritos: a, b, c, d) | Casamento secundário só para espelhos legados sem origem_id; espelho de outro produto nunca sobrescrito (migração 0144, 0.0.277)                                                               |
| 3   | `src/lib/precificacao/calculo.test.ts`          | 41                            | Réguas de tributos por modalidade (sem fallback global/perfil), perda por linha vence a global, motor de custos de revenda unificado, casos reais BLeve/Rosto Folha                            |
| 4   | `src/lib/precificacao/orcamentoCalculo.test.ts` | 37                            | Descontos por canal, fretes ilimitados, composição em sub-lista do WhatsApp, modalidades por produto+canal, PDF de fretes/temas                                                                |
| 5   | `src/lib/menuNav.test.ts`                       | 11                            | Contador de rotas 24 → 30 (Triagem de Produtos, Clientes, Insumos em Cadastros, Composição de Produtos em /produtos)                                                                           |
| 6   | `src/lib/precificacao/insumosReceita.test.ts`   | 6                             | novoValor devolve valor atual quando deveAtualizar=false; formatarDimensaoInsumo com prefixo "2D: "/"3D: " e "Sem dimensão"                                                                    |
| 7   | `src/services/precificacao.test.ts`             | 15                            | listKitsECombos com apenasAtivos (default true) e expand empresa,fornecedor; getMapaProdutosAprovadosPorCanal consulta coleções diretamente; setMatrizClassificacao expande legenda,modalidade |

Total de testes nas 7 suítes alteradas: **132** (11+11+41+37+11+6+15).

## Estado final declarado da suíte

- 1 bug conhecido (PIN, it.todo — aguardando correção/redefinição manual)
- 0 testes de funcionalidade removida
- 0 testes pulados / comentados / afrouxados
- Contagem executável: o dono do projeto roda `node scripts/test-resumo.cjs`
  (grava `vitest-summary.json` na raiz e sai com exit 1 quando há falhas).
