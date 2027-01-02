import { useContext, useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { Trash2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
// Fileira de ícones de canais (0.0.326): consumida via contexto, que a página
// TriagemProdutosPage alimenta com o mapa oficial da Matriz
// (getMapaProdutosAprovadosPorCanal) — o critério NÃO é reimplementado aqui.
import { TriagemIconesCanais } from '@/components/triagem/TriagemIconesCanais'
import { TriagemIconesContext } from '@/components/triagem/triagemIconesContext'
import {
  ETAPAS_TRIAGEM,
  nomeEtapaTriagem,
  ordenarPorAtraso,
  resumirTriagem,
  type TriagemAvaliacao,
  type TriagemEtapaChave,
  type TriagemStatusEtapa,
} from '@/lib/triagemModelo'

/** Função que resolve a URL da foto do produto (thumb) ou undefined p/ placeholder. */
export type GetFileUrlFn = (p: TriagemAvaliacao['produto']) => string | undefined

const CORES_STATUS: Record<TriagemStatusEtapa, { dot: string; texto: string; bg: string }> = {
  verde: { dot: 'bg-emerald-500', texto: 'text-emerald-700', bg: 'bg-emerald-50' },
  amarelo: { dot: 'bg-amber-500', texto: 'text-amber-700', bg: 'bg-amber-50' },
  vermelho: { dot: 'bg-red-500', texto: 'text-red-700', bg: 'bg-red-50' },
  cinza: { dot: 'bg-gray-300', texto: 'text-gray-500', bg: 'bg-gray-100' },
}

const ROTULO_STATUS: Record<TriagemStatusEtapa, string> = {
  verde: 'concluída',
  amarelo: 'parcial/desatualizada',
  vermelho: 'nunca feita',
  cinza: 'não se aplica',
}

const ROTULO_TIPO: Record<string, string> = {
  revenda: 'Revenda',
  fabricacao_propria: 'Fabricação própria',
  kit: 'Kit',
  combo: 'Combo',
}

const ROTULO_FILTRO_ETAPA: Record<string, string> = {
  todos: 'Todas as etapas',
  integrados: '✅ 100% integrados',
  sem_cenario: 'Sem nenhum cenário',
  ...Object.fromEntries(
    ETAPAS_TRIAGEM.map((k, i) => [k, `Parou na etapa ${i + 1} · ${nomeEtapaTriagem(k)}`]),
  ),
}

export interface FiltrosTriagem {
  etapa: string
  categoria: string
  tipo: string
  busca: string
}

export const FILTRO_ETAPA_TODOS = 'todos'

export function resumoTriagemTexto(resumo: ReturnType<typeof resumirTriagem>): string {
  const partes: string[] = [`${resumo.integrados} de ${resumo.total} produtos 100% integrados`]
  if (resumo.pararamEtapa) {
    partes.push(`${resumo.pararamEtapa.quantidade} pararam na etapa ${resumo.pararamEtapa.nome}`)
  }
  if (resumo.semNenhumCenario > 0) {
    partes.push(`${resumo.semNenhumCenario} sem nenhum cenário`)
  }
  return partes.join(' · ')
}

export function TriagemResumoBar({ resumo }: { resumo: ReturnType<typeof resumirTriagem> }) {
  return (
    <div
      className="rounded-lg border border-orange-200 bg-orange-50 px-4 py-3 text-sm font-medium text-[#7c3a1d]"
      role="status"
    >
      {resumoTriagemTexto(resumo)}
    </div>
  )
}

interface TriagemFiltrosBarProps {
  filtros: FiltrosTriagem
  onChange: (f: FiltrosTriagem) => void
  categorias: string[]
  tipos: string[]
}

export function TriagemFiltrosBar({
  filtros,
  onChange,
  categorias,
  tipos,
}: TriagemFiltrosBarProps) {
  const set = (patch: Partial<FiltrosTriagem>) => onChange({ ...filtros, ...patch })
  return (
    <div className="flex flex-wrap items-end gap-3" role="search" aria-label="Filtros da triagem">
      <div className="flex flex-col gap-1">
        <label className="text-xs font-medium text-muted-foreground" htmlFor="triagem-etapa">
          Etapa onde parou
        </label>
        <Select value={filtros.etapa} onValueChange={(v) => set({ etapa: v })}>
          <SelectTrigger id="triagem-etapa" className="w-[240px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(ROTULO_FILTRO_ETAPA).map(([valor, rotulo]) => (
              <SelectItem key={valor} value={valor}>
                {rotulo}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex flex-col gap-1">
        <label className="text-xs font-medium text-muted-foreground" htmlFor="triagem-categoria">
          Categoria
        </label>
        <Select value={filtros.categoria} onValueChange={(v) => set({ categoria: v })}>
          <SelectTrigger id="triagem-categoria" className="w-[190px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todas">Todas as categorias</SelectItem>
            {categorias.map((c) => (
              <SelectItem key={c} value={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex flex-col gap-1">
        <label className="text-xs font-medium text-muted-foreground" htmlFor="triagem-tipo">
          Tipo
        </label>
        <Select value={filtros.tipo} onValueChange={(v) => set({ tipo: v })}>
          <SelectTrigger id="triagem-tipo" className="w-[190px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos os tipos</SelectItem>
            {tipos.map((t) => (
              <SelectItem key={t} value={t}>
                {ROTULO_TIPO[t] || t}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex flex-col gap-1 flex-1 min-w-[220px]">
        <label className="text-xs font-medium text-muted-foreground" htmlFor="triagem-busca">
          Buscar
        </label>
        <Input
          id="triagem-busca"
          type="search"
          placeholder="Buscar por SKU ou nome…"
          value={filtros.busca}
          onChange={(e) => set({ busca: e.target.value })}
        />
      </div>
    </div>
  )
}

function TrilhoEtapasCard({ avaliacao }: { avaliacao: TriagemAvaliacao }) {
  return (
    <ol className="flex flex-wrap items-center gap-1" aria-label="Trilho das 7 etapas">
      {ETAPAS_TRIAGEM.map((chave, i) => {
        // Defesa: etapa ausente é tratada como vermelha, nunca quebra a renderização
        const info = avaliacao.etapas[chave] ?? {
          chave,
          status: 'vermelho' as const,
          rotulo: 'Etapa não avaliada',
        }
        const cores = CORES_STATUS[info.status]
        return (
          <li key={chave} className="flex items-center gap-1">
            {i > 0 && (
              <span className="text-gray-300" aria-hidden="true">
                →
              </span>
            )}
            <span
              title={`${i + 1}. ${nomeEtapaTriagem(chave)} — ${info.rotulo}`}
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${cores.bg} ${cores.texto}`}
            >
              <span className={`h-2 w-2 rounded-full ${cores.dot}`} aria-hidden="true" />
              {nomeEtapaTriagem(chave)}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

/**
 * Card de produto da Triagem (usado pelos cards soltos e pelo card da frente
 * das pilhas de grupo — TriagemGradeAgrupada).
 *
 * Regra de layout 0.0.321 (mockup do usuário): de cima para baixo —
 *  1. grip de arraste NO CANTO SUPERIOR ESQUERDO (absoluto, left/top), quando
 *     a alça é fornecida; a linha de cabeçalho abaixo dele é imagem/foto +
 *     coluna de texto (título grande em negrito e, na linha de baixo, os
 *     metadados "SKU · tipo · categoria" em texto pequeno cinza);
 *  2. selo de status geral ("⚠️ Parou na etapa X — Y" / "✅ 100% integrado")
 *     DEPOIS do bloco imagem+título, em linha própria à esquerda;
 *  3. trilho das 7 etapas (pills coloridas com setas, quebra em 2 linhas);
 *  4. rodapé "Ver detalhe" (esquerda) e "Retomar daqui →" (direita).
 * 0.0.320 segue valendo: nome e SKU SEM ellipsis — break-words e o card
 * cresce em altura conforme necessário.
 */
export function TriagemCardProduto({
  avaliacao,
  onAbrir,
  getUrlImagem,
  alca,
  podeExcluir = false,
  onExcluir,
}: {
  avaliacao: TriagemAvaliacao
  onAbrir: (av: TriagemAvaliacao) => void
  getUrlImagem?: GetFileUrlFn
  /** Alça de arraste opcional (grip), renderizada no canto superior esquerdo. */
  alca?: ReactNode
  /** Exclusão completa (ETAPA 3): visível só para admin/gestor. */
  podeExcluir?: boolean
  onExcluir?: (avaliacao: TriagemAvaliacao) => void
}) {
  const p = avaliacao.produto
  const urlImagem = getUrlImagem?.(p)
  const urlRetomar = destinoRetomar(avaliacao)
  const inicial = (p.sku || p.nome).slice(0, 1).toUpperCase()
  const icones = useContext(TriagemIconesContext).get(p.id) ?? []
  return (
    <Card className="relative overflow-hidden shadow-sm hover:shadow-md transition-shadow">
      <CardContent className="p-4">
        {/* 0.0.321: grip no canto superior esquerdo; o cabeçalho (imagem +
            título) ganha respiro para não ficar por baixo dele */}
        {alca && <div className="absolute left-1 top-1 z-10">{alca}</div>}
        <div className={`flex items-start gap-3${alca ? ' pl-2.5 pt-3' : ''}`}>
          {urlImagem ? (
            <img
              src={urlImagem}
              alt={`Imagem do produto ${p.nome}`}
              width={56}
              height={56}
              className="h-14 w-14 shrink-0 rounded-md object-cover"
            />
          ) : (
            <div
              aria-hidden="true"
              className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md bg-orange-100 text-lg font-bold text-[#DF5830]"
            >
              {inicial}
            </div>
          )}
          {/* 0.0.320: nome e SKU SEM ellipsis — quebram linha e o card cresce
              (pedido: "preciso ver o titulo e o SKU por completo"). O SKU é
              longo (inclui sufixo de variante) e quebra linha também. */}
          <div className="min-w-0 flex-1">
            <p className="break-words text-[15px] font-bold leading-snug">{p.nome}</p>
            <p className="break-words text-xs text-muted-foreground">
              {p.sku || 'sem SKU'} · {ROTULO_TIPO[p.tipo] || p.tipo}
              {p.categoria ? ` · ${p.categoria}` : ''}
            </p>
            {icones.length > 0 && (
              <div className="mt-1.5">
                <TriagemIconesCanais icones={icones} tamanho="card" />
              </div>
            )}
          </div>
        </div>

        {/* 0.0.321: selo geral abaixo do cabeçalho, em linha própria */}
        <div className="mt-3">
          <span
            className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
              avaliacao.integrado
                ? 'bg-emerald-100 text-emerald-700'
                : avaliacao.severidadePendencia === 'amarelo'
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-red-100 text-red-700'
            }`}
          >
            {avaliacao.selo}
          </span>
        </div>

        <div className="mt-3">
          <TrilhoEtapasCard avaliacao={avaliacao} />
        </div>

        <div className="mt-3 flex items-center justify-between gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs text-[#DF5830] hover:text-[#c4491f]"
            onClick={() => onAbrir(avaliacao)}
            aria-label={`Ver detalhe do produto ${p.nome}`}
          >
            Ver detalhe
          </Button>
          {podeExcluir && onExcluir && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-red-600 hover:bg-red-50 hover:text-red-700"
              onClick={(e) => {
                e.stopPropagation()
                onExcluir(avaliacao)
              }}
              aria-label={`Excluir produto ${p.nome}`}
              title="Excluir produto (com backup no servidor)"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Excluir produto
            </Button>
          )}
          {urlRetomar && (
            <a
              href={urlRetomar}
              onClick={(e) => {
                e.preventDefault()
                onAbrir(avaliacao)
              }}
              className="text-xs font-medium text-muted-foreground hover:underline"
            >
              Retomar daqui →
            </a>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

/** URL da tela certa para retomar a etapa pendente do produto. */
export function destinoRetomar(avaliacao: TriagemAvaliacao): string | undefined {
  const chave = ETAPAS_TRIAGEM[avaliacao.parouNaEtapaNumero - 1]
  return chave ? destinoEtapa(avaliacao, chave).rota : undefined
}

/** Tela onde se vê ou resolve uma etapa, já filtrada pelo produto quando dá. */
export function destinoEtapa(
  avaliacao: TriagemAvaliacao,
  chave: TriagemEtapaChave,
): { rota: string; tela: string } {
  const sku = encodeURIComponent(avaliacao.produto.sku)
  const ehKit = avaliacao.produto.tipo === 'kit' || avaliacao.produto.tipo === 'combo'
  // Kit e combo são editados em Produtos & Kits; os demais, na aba
  // 'compostos' da Composição de Produtos (aba=base é a de Insumos).
  const ficha = ehKit
    ? { rota: `/precificacao/produtos?sku=${sku}`, tela: 'Produtos & Kits' }
    : { rota: `/composicao-produtos?sku=${sku}`, tela: 'Composição' }
  const comparador = { rota: `/precificacao/comparar?sku=${sku}`, tela: 'Comparador' }
  const cenarios = { rota: `/precificacao/aprovados?sku=${sku}`, tela: 'Cenários' }
  switch (chave) {
    case 'base':
      // Com item de base: a ficha dele, onde mora o custo. Sem: a do produto.
      return avaliacao.nomeBase
        ? {
            rota: `/composicao-produtos?aba=base&busca=${encodeURIComponent(avaliacao.nomeBase)}`,
            tela: 'item comprado',
          }
        : ficha
    case 'composicao':
      return ficha
    case 'cenario':
      // Sem nenhum cenário: cria no Comparador. Com cenário: lista no repositório.
      return avaliacao.etapas.cenario?.status === 'vermelho' ? comparador : cenarios
    case 'aprovado':
      // Falta aprovar ou o custo/taxa mudou: Comparador. Já aprovado: repositório.
      return avaliacao.etapas.aprovado?.status === 'verde' ? cenarios : comparador
    case 'matriz':
      // A matriz de canais fica na tela Canais & Taxas (primeira aba)
      return { rota: `/precificacao/canais?sku=${sku}`, tela: 'Canais & Taxas' }
    case 'comercial':
      // Uso comercial = item de orçamento com produto vinculado
      return { rota: '/precificacao/orcamentos', tela: 'Orçamentos' }
    case 'lucro':
      return { rota: `/lucro?sku=${sku}`, tela: 'Lucro por Canais' }
  }
}

interface TriagemGradeProps {
  avaliacoes: TriagemAvaliacao[]
  onAbrir: (av: TriagemAvaliacao) => void
  getUrlImagem?: (p: TriagemAvaliacao['produto']) => string | undefined
}

export function TriagemGrade({ avaliacoes, onAbrir, getUrlImagem }: TriagemGradeProps) {
  if (avaliacoes.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-lg border border-dashed py-14 text-center">
        <p className="text-base font-semibold">Nenhum produto encontrado</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Ajuste os filtros ou cadastre produtos em Precificação ▸ Produtos.
        </p>
      </div>
    )
  }
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
      {avaliacoes.map((av) => (
        <TriagemCardProduto
          key={av.produto.id}
          avaliacao={av}
          onAbrir={onAbrir}
          getUrlImagem={getUrlImagem}
        />
      ))}
    </div>
  )
}

export function TriagemCarregando() {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 6 }).map((_, i) => (
        <Skeleton key={i} className="h-40 w-full rounded-lg" />
      ))}
    </div>
  )
}

export function TriagemLegenda() {
  return (
    <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
      {(['verde', 'amarelo', 'vermelho', 'cinza'] as TriagemStatusEtapa[]).map((s) => (
        <span key={s} className="inline-flex items-center gap-1">
          <span className={`h-2.5 w-2.5 rounded-full ${CORES_STATUS[s].dot}`} aria-hidden="true" />
          {ROTULO_STATUS[s]}
        </span>
      ))}
    </div>
  )
}
