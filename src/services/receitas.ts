import pb from '@/lib/pocketbase/client'
import { getFileUrl } from '@/lib/pocketbase/files'
import { dadosLancamentoReceita, ehReceitaDeVerdade, type ReceitaForm } from '@/lib/receitas'
import type { Lancamento, TelegramRegistroPendente } from '@/types/domain'

const pendentes = () => pb.collection<TelegramRegistroPendente>('telegram_registros_pendentes')
const lancamentos = () => pb.collection<Lancamento>('lancamentos')
const A_CONFERIR = "tipo = 'receita' && status = 'pendente'"

/** Com arquivo o envio precisa ser FormData; sem arquivo, JSON. */
function corpo(dados: Record<string, unknown>, campoArquivo: string, arquivo?: File | null) {
  if (!arquivo) return dados
  const fd = new FormData()
  for (const [k, v] of Object.entries(dados)) fd.append(k, String(v ?? ''))
  fd.append(campoArquivo, arquivo)
  return fd
}

export const receitasService = {
  listAConferir: () =>
    pendentes().getFullList({ filter: A_CONFERIR, sort: '-data', expand: 'conta,categoria' }),

  /** Contagem leve para o menu (só o total importa). */
  countAConferir: async () => {
    try {
      return (await pendentes().getList(1, 1, { filter: A_CONFERIR, fields: 'id' })).totalItems
    } catch {
      return 0
    }
  },

  /** Receitas confirmadas de um mês ('YYYY-MM'), pela data em que o dinheiro entrou. */
  listDoMes: async (mes: string) => {
    const [ano, m] = mes.split('-').map(Number)
    const seguinte = new Date(Date.UTC(ano, m, 1)).toISOString().slice(0, 10)
    const lista = await lancamentos().getFullList({
      filter: pb.filter("tipo = 'receita' && data >= {:de} && data < {:ate}", {
        de: `${mes}-01 00:00:00`,
        ate: `${seguinte} 00:00:00`,
      }),
      sort: '-data,-created',
      expand: 'conta,categoria',
    })
    return lista.filter(ehReceitaDeVerdade)
  },

  /** Celular: guarda para conferência, sem mexer no saldo. */
  registrarParaConferir: (form: ReceitaForm, quem: string, foto?: File | null) => {
    const { status: _s, competencia: _c, ...dados } = dadosLancamentoReceita(form)
    return pendentes().create(
      corpo(
        {
          ...dados,
          status: 'pendente',
          origem_tipo: 'pwa',
          comprovante_texto: quem ? `Lançado por ${quem}` : '',
        },
        'comprovante_foto',
        foto,
      ),
    )
  },

  /** Computador: entra direto no saldo; com id, corrige uma receita já lançada. */
  salvar: (form: ReceitaForm, id?: string, comprovante?: File | null) => {
    const dados = corpo(dadosLancamentoReceita(form), 'comprovante', comprovante)
    return id ? lancamentos().update(id, dados) : lancamentos().create(dados)
  },

  /**
   * Confirma uma receita do celular: cria o lançamento e fecha o registro. Se outra pessoa
   * já confirmou, não lança de novo; se o fechamento falhar, desfaz o lançamento.
   */
  confirmar: async (pendenteId: string, form: ReceitaForm) => {
    const atual = await pendentes().getOne(pendenteId)
    if (atual.status !== 'pendente') {
      throw new Error('Esta receita já foi confirmada ou descartada em outro aparelho.')
    }
    let foto: File | null = null
    if (atual.comprovante_foto) {
      const r = await fetch(getFileUrl(atual, atual.comprovante_foto))
      if (!r.ok) throw new Error('Não foi possível copiar o comprovante. Tente de novo.')
      foto = new File([await r.blob()], atual.comprovante_foto)
    }
    const criado = await receitasService.salvar(form, undefined, foto)
    try {
      await pendentes().update(pendenteId, {
        status: 'aprovado',
        lancamento_gerado: criado.id,
        descricao: criado.descricao,
        valor: criado.valor,
        data: criado.data,
        conta: criado.conta,
        categoria: criado.categoria,
      })
    } catch (err) {
      await lancamentos().delete(criado.id)
      throw err
    }
    return criado
  },

  descartar: (pendenteId: string) => pendentes().update(pendenteId, { status: 'descartado' }),
  excluir: (id: string) => lancamentos().delete(id),

  /** Receitas iguais (mesmo valor, dia e conta), para avisar de lançamento repetido. */
  parecidas: async (form: ReceitaForm, ignorarId = '') => {
    const r = await lancamentos().getList(1, 5, {
      filter: pb.filter(
        "tipo = 'receita' && valor = {:valor} && conta = {:conta} && data >= {:de} && data <= {:ate} && id != {:id}",
        {
          valor: Math.round(form.valor * 100) / 100,
          conta: form.conta,
          de: `${form.data} 00:00:00`,
          ate: `${form.data} 23:59:59`,
          id: ignorarId,
        },
      ),
    })
    return r.items
  },
}
