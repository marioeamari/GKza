/**
 * Conteúdo do "Roteiro de triagem" (/precificacao/triagem/roteiro): passo a
 * passo para quem nunca usou o sistema. Mudou o nome de um botão ou a regra de
 * uma etapa (src/lib/triagemModelo.ts)? Mudar aqui também.
 */
import type { TriagemEtapaChave } from '@/lib/triagemModelo'

export interface PassoRoteiro {
  /** Etapa da Triagem que este passo resolve (vazio = preparação). */
  etapa?: TriagemEtapaChave
  titulo: string
  /** O que o setor faz, em uma frase. */
  explicacao: string
  fazer: string[]
  /** Como saber que terminou. */
  pronto: string
  atencao?: string
  tela: string
  rota: string
}

export const PREPARACAO: PassoRoteiro[] = [
  {
    titulo: 'Insumos e custo',
    explicacao:
      'Insumo é o que você usa para montar o produto: a toalha lisa, a embalagem, a etiqueta. O custo mora aqui, num lugar só.',
    fazer: [
      'Abra a aba "Insumos" e procure o item antes de criar, para não repetir.',
      'Se não existir, cadastre com o nome, o fornecedor e o custo por unidade.',
      'Compra o produto pronto só para revender? Não é insumo: vá direto para a etapa 1.',
      'Quando o fornecedor mudar o preço, altere o custo.',
    ],
    pronto: 'O item aparece na lista com o custo de hoje.',
    atencao:
      'Mudar o custo aqui atualiza os produtos, os kits e as próximas produções. O que já foi pago ou vendido não muda.',
    tela: 'Insumos',
    rota: '/composicao-produtos?aba=base',
  },
  {
    titulo: 'Códigos do SKU',
    explicacao:
      'O SKU é o "RG" do produto. O sistema monta sozinho, juntando tema, tipo e modelo. Exemplo: GTA-BPESA-M07 é tema GTA, banho pesada, modelo 7.',
    fazer: [
      'Confira se o tema do produto está na aba Temas. Se não estiver, cadastre.',
      'Se o tipo usa modelo, cadastre o número do modelo na aba Modelos.',
      'Kit leva a quantidade no fim. Exemplo: FOLHA-ROSTO-M01-Q05 é um kit de 5. Sem tema, use o LIVRE: LIVRE-RPERS-Q10.',
    ],
    pronto: 'Tema, tipo e modelo aparecem como ativos.',
    tela: 'Códigos do SKU',
    rota: '/precificacao/codigos-sku',
  },
]

export const ETAPAS_ROTEIRO: PassoRoteiro[] = [
  {
    etapa: 'base',
    titulo: 'Base: cadastrar o produto',
    explicacao: 'É o nascimento do produto no sistema, já ligado ao item de base.',
    fazer: [
      'Compra pronto do fornecedor? Em Composição de Produtos, aba "Comprados para revenda", clique em "Novo produto de revenda".',
      'É montado ou personalizado por você? Aqui, clique em "+ Novo produto (SKU)".',
      'Escolha tema, tipo e modelo. Se for kit, marque "É um kit" e diga quantas unidades tem. O SKU aparece pronto na tela.',
      'Escreva o nome. Na revenda, informe fornecedor e custo; nos demais, escolha o item de base e deixe o custo vazio para usar o dele.',
      'Em "Apelidos", coloque os códigos que os canais já usam para esse produto, separados por ponto e vírgula.',
    ],
    pronto:
      'O produto aparece na Triagem com a etapa Base verde. Em fabricação própria ela pode ficar cinza, e está certo.',
    tela: 'Produtos & Kits',
    rota: '/precificacao/produtos',
  },
  {
    etapa: 'composicao',
    titulo: 'Composição: quanto custa',
    explicacao:
      'Soma tudo o que entra no produto: a peça, a estampa, a embalagem e a etiqueta. É daqui que sai o custo.',
    fazer: [
      'Procure o produto pelo SKU e clique em "Editar Ficha".',
      'Adicione cada insumo com a quantidade usada em uma unidade.',
      'Coloque a foto, se tiver, e salve.',
      'Para kit, abra Produtos & Kits e confira os itens e a quantidade.',
    ],
    pronto: 'O custo total do produto está certo e a etapa ficou verde.',
    tela: 'Composição de Produtos',
    rota: '/composicao-produtos',
  },
  {
    etapa: 'cenario',
    titulo: 'Cenário: simular o preço',
    explicacao:
      'Um cenário é um teste de preço. O sistema desconta as taxas do canal, os impostos e o custo, e mostra o lucro.',
    fazer: [
      'Escolha o produto e os canais que quer comparar.',
      'Digite o preço de venda e veja o lucro de cada canal.',
      'Ainda em dúvida? Clique em "Salvar" para guardar como rascunho.',
    ],
    pronto: 'Existe ao menos um cenário salvo. Se só houver rascunho, a etapa fica amarela.',
    tela: 'Comparador Lado a Lado',
    rota: '/precificacao/comparar',
  },
  {
    etapa: 'aprovado',
    titulo: 'Aprovado: decidir o preço',
    explicacao:
      'O preço aprovado é o que vale. É com ele que o sistema calcula o lucro das vendas.',
    fazer: [
      'No cartão do canal escolhido, clique em "Aprovar".',
      'Repita em cada canal onde o produto é vendido.',
      'Etapa amarela? O custo ou a taxa mudou. Confira o lucro e aprove de novo.',
    ],
    pronto: 'A etapa ficou verde e mostra o preço e o canal.',
    atencao:
      'Enquanto o preço estiver desatualizado, as vendas novas ficam esperando para calcular o lucro.',
    tela: 'Comparador Lado a Lado',
    rota: '/precificacao/comparar',
  },
  {
    etapa: 'matriz',
    titulo: 'Matriz/Canais: onde é vendido',
    explicacao: 'É um quadro que cruza produtos e canais e mostra a situação de cada anúncio.',
    fazer: [
      'Na aba "Matriz por Canal", procure o produto pelo SKU.',
      'Clique na célula do canal e escolha a classificação.',
    ],
    pronto: 'Pelo menos um canal está classificado e a etapa ficou verde.',
    atencao: 'O produto só aparece na matriz depois de ter um preço aprovado.',
    tela: 'Canais & Taxas',
    rota: '/precificacao/canais',
  },
  {
    etapa: 'comercial',
    titulo: 'Comercial: uso em orçamentos',
    explicacao: 'Mostra se o produto já entrou em algum orçamento para cliente.',
    fazer: [
      'Não há nada obrigatório aqui.',
      'Quando um cliente pedir uma cotação, crie o orçamento e escolha o produto.',
    ],
    pronto: 'Cinza é normal: quer dizer que ainda não houve orçamento com ele.',
    tela: 'Orçamentos & Cotações',
    rota: '/precificacao/orcamentos',
  },
  {
    etapa: 'lucro',
    titulo: 'Lucro: acompanhar as vendas',
    explicacao: 'Junta cada venda com o preço aprovado e mostra o lucro por canal e por produto.',
    fazer: [
      'Olhe as pendências. Cada uma tem um motivo e um jeito de resolver.',
      '"SKU sem vínculo": clique em "Vincular" e diga qual é o produto.',
      '"Sem preço aprovado": aprove o preço do produto naquele canal.',
      '"Escolher modalidade": clique em "Escolher" e marque a que você usa.',
    ],
    pronto: 'Não há pendências, e o produto aparece como 100% integrado na Triagem.',
    tela: 'Lucro por Canais',
    rota: '/lucro',
  },
]

export const CORES_ROTEIRO = [
  { classe: 'bg-emerald-500', nome: 'Verde', significado: 'Pronto. Pode seguir.' },
  { classe: 'bg-amber-500', nome: 'Amarelo', significado: 'Feito, mas precisa de revisão.' },
  { classe: 'bg-red-500', nome: 'Vermelho', significado: 'Falta fazer.' },
  { classe: 'bg-slate-300', nome: 'Cinza', significado: 'Não se aplica ou ainda não é a hora.' },
]
