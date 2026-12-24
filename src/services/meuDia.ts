import pb from '@/lib/pocketbase/client'
import { somarDias } from '@/lib/cartaoSituacao'
import { eventosDoDia, separarContas } from '@/lib/meuDia'
import { cartaoDaOcorrencia, resumoFaturasCartoes, type ResumoFaturaCartao } from './cartoesFatura'
import { despesasService } from './despesas'
import { financeService } from './finance'
import type { AgendaEvento, Conta, DespesaOcorrencia } from '@/types/domain'

export interface MeuDia {
  hoje: string
  contas: Conta[]
  atrasadas: DespesaOcorrencia[]
  deHoje: DespesaOcorrencia[]
  faturas: ResumoFaturaCartao[]
  eventosHoje: AgendaEvento[]
  eventosAmanha: AgendaEvento[]
}

/** As contas do mês só existem depois de geradas; no dia 1º ninguém abriu Despesas ainda. */
async function garantirContasDoMes(competencia: string) {
  const r = await pb.collection('despesas_ocorrencias').getList(1, 1, {
    filter: pb.filter('competencia = {:c}', { c: competencia }),
    fields: 'id',
  })
  if (r.totalItems > 0) return
  const compromissos = await despesasService.listCompromissos()
  if (compromissos.length === 0) return
  await despesasService.gerarOcorrenciasParaCompromissosLote({
    compromissos,
    competencias: [competencia],
  })
}

export async function carregarMeuDia(hoje: string, verFinanceiro: boolean): Promise<MeuDia> {
  const amanha = somarDias(hoje, 1)
  const eventosP = pb.collection('agenda_eventos').getFullList<AgendaEvento>({
    // Séries começam em qualquer data; os demais, só os próximos do dia.
    filter: pb.filter(
      "status != 'cancelado' && data_inicio <= {:fim} && (recorrencia != 'nenhuma' || data_inicio >= {:ini} || data_fim >= {:hoje})",
      {
        fim: `${somarDias(hoje, 2)} 03:00:00`,
        ini: `${hoje} 00:00:00`,
        hoje: `${hoje} 00:00:00`,
      },
    ),
  })
  const financeiroP = verFinanceiro
    ? (async () => {
        await garantirContasDoMes(hoje.slice(0, 7))
        const contas = await financeService.listContas()
        const porId = new Map(contas.map((c) => [c.id, c]))
        const [ocorrencias, resumos] = await Promise.all([
          pb.collection('despesas_ocorrencias').getFullList<DespesaOcorrencia>({
            filter: pb.filter("status = 'prevista' && data_vencimento <= {:ate}", {
              ate: `${hoje} 23:59:59`,
            }),
            expand: 'compromisso,compromisso.metodo_pagamento,conta',
          }),
          resumoFaturasCartoes({ hoje, contas }),
        ])
        return {
          contas,
          ...separarContas(ocorrencias, hoje, (oc) => cartaoDaOcorrencia(oc, porId) !== null),
          faturas: resumos.filter((r) => ['vence_hoje', 'atrasada'].includes(r.situacao.tipo)),
        }
      })()
    : Promise.resolve({ contas: [], atrasadas: [], deHoje: [], faturas: [] })

  const [eventos, financeiro] = await Promise.all([eventosP, financeiroP])
  return {
    hoje,
    ...financeiro,
    eventosHoje: eventosDoDia(eventos, hoje),
    eventosAmanha: eventosDoDia(eventos, amanha),
  }
}
