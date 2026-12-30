import { calcularCustoLaser, type DadosLaser } from '@/lib/laser/calculoLaser'
import { formatarMoedaBR } from '@/lib/precificacao/orcamentoCalculo'

const n = (v: number, casas = 2) => v.toLocaleString('pt-BR', { maximumFractionDigits: casas })

/** Conta interna de uma peça. Nunca usar na página pública nem no PDF. */
export function ResumoCustoLaser({ dados, quantidade }: { dados: DadosLaser; quantidade: number }) {
  const c = calcularCustoLaser(dados, quantidade)
  const linhas: Array<[string, string, number]> = [
    ['Chapa', `${n(c.peso_kg)} kg`, c.material],
    [
      'Corte',
      dados.modo_corte === 'metro' ? `${n(dados.metros_corte ?? 0)} m` : `${n(c.minutos, 1)} min`,
      c.corte,
    ],
    ['Extras', '', c.extras],
  ]
  return (
    <div className="text-sm">
      <dl className="space-y-1">
        {linhas.map(([nome, detalhe, valor]) => (
          <div key={nome} className="flex justify-between gap-3">
            <dt>
              {nome} <span className="text-muted-foreground">{detalhe}</span>
            </dt>
            <dd className="tabular-nums">{formatarMoedaBR(valor)}</dd>
          </div>
        ))}
        <div className="flex justify-between gap-3 border-t border-border pt-1 font-bold">
          <dt>Custo por peça</dt>
          <dd className="tabular-nums">{formatarMoedaBR(c.unitario)}</dd>
        </div>
      </dl>
      {c.faltas.length > 0 && (
        <p className="mt-2 text-xs font-medium text-amber-800">Falta: {c.faltas.join(', ')}.</p>
      )}
    </div>
  )
}
