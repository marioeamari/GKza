// Leitor de DXF (texto) para tirar medidas, metros de corte e número de furos.
// Adaptado da página "Orçamento de fixação de chapas". Roda só no navegador.

type Ponto = [number, number]
type Matriz = [number, number, number, number, number, number]
interface Entidade {
  t: string
  g: Array<[number, string]>
  vs?: Entidade[]
  ents?: Entidade[]
  nome?: string
}
interface Caminho {
  p: Ponto[]
  fechado?: boolean
}

export interface MedidasDxf {
  largura_mm: number
  altura_mm: number
  metros_corte: number
  /** uma perfuração por contorno */
  furos: number
  contornos: Ponto[][]
  avisos: string[]
}

export const TAMANHO_MAXIMO_DXF = 15 * 1024 * 1024

const mul = (a: Matriz, b: Matriz): Matriz => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
]
const aplicar = (m: Matriz, p: Ponto): Ponto => [
  m[0] * p[0] + m[2] * p[1] + m[4],
  m[1] * p[0] + m[3] * p[1] + m[5],
]
const dist = (a: Ponto, b: Ponto) => Math.hypot(a[0] - b[0], a[1] - b[1])

function arco(cx: number, cy: number, r: number, a: number, b: number): Ponto[] {
  const n = Math.max(8, Math.ceil(Math.abs(b - a) / (Math.PI / 64)))
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = a + ((b - a) * i) / n
    return [cx + r * Math.cos(t), cy + r * Math.sin(t)] as Ponto
  })
}

const UNIDADES: Record<number, number> = { 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000 }

function lerEntidades(txt: string) {
  const ln = txt.split(/\r\n|\r|\n/)
  const g: Array<[number, string]> = []
  for (let i = 0; i + 1 < ln.length; i += 2) g.push([parseInt(ln[i], 10), ln[i + 1].trim()])
  const u = g.findIndex((x) => x[0] === 9 && x[1] === '$INSUNITS')
  const codigo = u >= 0 ? Number(g[u + 1]?.[1]) : 0
  const blocos: Record<string, Entidade> = {}
  const ents: Entidade[] = []
  let secao = ''
  let bloco: Entidade | null = null
  let atual: Entidade | null = null
  let poli: Entidade | null = null
  for (let i = 0; i < g.length; i++) {
    const [c, v] = g[i]
    if (c === 0) {
      atual = null
      if (v === 'SECTION') {
        secao = g[i + 1]?.[1] ?? ''
        continue
      }
      if (secao === 'BLOCKS' && v === 'BLOCK') {
        bloco = { t: 'BLOCK', g: [], ents: [] }
        atual = bloco
        poli = null
        continue
      }
      if (v === 'ENDBLK') {
        bloco = null
        continue
      }
      if (secao !== 'ENTITIES' && secao !== 'BLOCKS') continue
      if (v === 'SEQEND') {
        poli = null
        continue
      }
      atual = { t: v, g: [] }
      if (v === 'VERTEX') {
        poli?.vs?.push(atual)
        continue
      }
      if (v === 'POLYLINE') {
        atual.vs = []
        poli = atual
      } else poli = null
      if (secao === 'BLOCKS') bloco?.ents?.push(atual)
      else ents.push(atual)
    } else if (atual) {
      atual.g.push([c, v])
      if (atual === bloco && c === 2 && !bloco.nome) {
        bloco.nome = v
        blocos[v] = bloco
      }
    }
  }
  return { ents, blocos, unidade: UNIDADES[codigo] ?? 1, semUnidade: !UNIDADES[codigo] }
}

const num = (e: Entidade, c: number, padrao = 0) => {
  const x = e.g.find((q) => q[0] === c)
  const n = x ? parseFloat(x[1]) : padrao
  return Number.isFinite(n) ? n : padrao
}

function lista(e: Entidade, a: number, b: number): Ponto[] {
  const o: Ponto[] = []
  for (const [c, v] of e.g) {
    if (c === a) o.push([Number(v), 0])
    else if (c === b && o.length) o[o.length - 1][1] = Number(v)
  }
  return o
}

function comCurvas(vs: Array<[number, number, number]>, fechado: boolean): Ponto[] {
  const o: Ponto[] = []
  vs.forEach((p, i) => {
    o.push([p[0], p[1]])
    const q = vs[(i + 1) % vs.length]
    if (p[2] && (fechado || i < vs.length - 1)) {
      const th = 4 * Math.atan(p[2])
      const h = 1 / Math.tan(th / 2) / 2
      const dx = q[0] - p[0]
      const dy = q[1] - p[1]
      const cx = (p[0] + q[0]) / 2 - dy * h
      const cy = (p[1] + q[1]) / 2 + dx * h
      const a = Math.atan2(p[1] - cy, p[0] - cx)
      o.push(...arco(cx, cy, Math.hypot(p[0] - cx, p[1] - cy), a, a + th).slice(1, -1))
    }
  })
  return o
}

function spline(e: Entidade): Ponto[] {
  const d = num(e, 71, 3)
  const P = lista(e, 10, 20)
  const K = e.g.filter((q) => q[0] === 40).map((q) => Number(q[1]))
  const W = e.g.filter((q) => q[0] === 41).map((q) => Number(q[1]))
  if (!(d >= 1 && d <= 10 && P.length > d && K.length >= P.length + d + 1)) return lista(e, 11, 21)
  const p: Ponto[] = []
  for (let s = d; s < P.length; s++) {
    if (K[s + 1] - K[s] < 1e-12) continue
    for (let j = 0; j <= 12; j++) {
      const t = K[s] + ((K[s + 1] - K[s]) * j) / 12
      const h: number[][] = []
      for (let q = 0; q <= d; q++) {
        const w = W[s - d + q] || 1
        const c = P[s - d + q]
        h.push([c[0] * w, c[1] * w, w])
      }
      for (let r = 1; r <= d; r++)
        for (let q = d; q >= r; q--) {
          const i = s - d + q
          const al = (t - K[i]) / (K[i + d - r + 1] - K[i])
          h[q] = h[q].map((z, y) => h[q - 1][y] * (1 - al) + z * al)
        }
      p.push([h[d][0] / h[d][2], h[d][1] / h[d][2]])
    }
  }
  return p
}

function extrairCaminhos(txt: string) {
  const { ents, blocos, unidade, semUnidade } = lerEntidades(txt)
  const caminhos: Caminho[] = []
  let texto = 0
  const vai = (es: Entidade[], m: Matriz, nivel: number) => {
    for (const e of es) {
      if (num(e, 67) === 1) continue // espaço de papel
      const mm: Matriz = num(e, 230, 1) < 0 ? mul(m, [-1, 0, 0, 1, 0, 0]) : m
      const poe = (p: Ponto[], fechado = false, matriz = mm) => {
        if (p.length > 1) caminhos.push({ p: p.map((q) => aplicar(matriz, q)), fechado })
      }
      const fechada = Boolean(num(e, 70) & 1)
      if (e.t === 'LINE') {
        poe(
          [
            [num(e, 10), num(e, 20)],
            [num(e, 11), num(e, 21)],
          ],
          false,
          m,
        )
      } else if (e.t === 'LWPOLYLINE') {
        const vs: Array<[number, number, number]> = []
        for (const [c, v] of e.g) {
          if (c === 10) vs.push([Number(v), 0, 0])
          else if (vs.length && c === 20) vs[vs.length - 1][1] = Number(v)
          else if (vs.length && c === 42) vs[vs.length - 1][2] = Number(v)
        }
        poe(comCurvas(vs, fechada), fechada)
      } else if (e.t === 'POLYLINE') {
        const vs = (e.vs ?? []).filter((v) => !(num(v, 70) & 16))
        poe(
          comCurvas(
            vs.map((v) => [num(v, 10), num(v, 20), num(v, 42)]),
            fechada,
          ),
          fechada,
        )
      } else if (e.t === 'CIRCLE') {
        poe(arco(num(e, 10), num(e, 20), num(e, 40), 0, 2 * Math.PI).slice(0, -1), true)
      } else if (e.t === 'ARC') {
        const a = (num(e, 50) * Math.PI) / 180
        let b = (num(e, 51) * Math.PI) / 180
        if (b <= a) b += 2 * Math.PI
        poe(arco(num(e, 10), num(e, 20), num(e, 40), a, b))
      } else if (e.t === 'ELLIPSE') {
        const [cx, cy, ax, ay] = [num(e, 10), num(e, 20), num(e, 11), num(e, 21)]
        const r = num(e, 40, 1) * (num(e, 230, 1) < 0 ? -1 : 1)
        const a = num(e, 41)
        let b = num(e, 42, 2 * Math.PI)
        if (b <= a) b += 2 * Math.PI
        const inteira = b - a > 2 * Math.PI - 1e-4
        const p = arco(0, 0, 1, a, b).map(
          (q) => [cx + ax * q[0] - ay * r * q[1], cy + ay * q[0] + ax * r * q[1]] as Ponto,
        )
        if (inteira) p.pop()
        poe(p, inteira, m)
      } else if (e.t === 'SPLINE') {
        poe(spline(e), fechada, m)
      } else if (e.t === 'INSERT' && nivel < 8) {
        const b = blocos[e.g.find((q) => q[0] === 2)?.[1] ?? '']
        if (!b) continue
        const r = (num(e, 50) * Math.PI) / 180
        const [c, s, sx, sy] = [Math.cos(r), Math.sin(r), num(e, 41, 1), num(e, 42, 1)]
        const lugar: Matriz = [c * sx, s * sx, -s * sy, c * sy, num(e, 10), num(e, 20)]
        vai(b.ents ?? [], mul(mul(mm, lugar), [1, 0, 0, 1, -num(b, 10), -num(b, 20)]), nivel + 1)
      } else if (/^M?TEXT$/.test(e.t)) texto++
    }
  }
  vai(ents, [unidade, 0, 0, -unidade, 0, 0], 0)
  return { caminhos, texto, semUnidade }
}

const TOL = 0.2 // mm

/** Junta linhas soltas em contornos e descarta linha desenhada duas vezes. */
function juntar(caminhos: Caminho[]) {
  const fechados: Ponto[][] = []
  const abertos: Ponto[][] = []
  const vistos = new Set<string>()
  const chave = (q: Ponto) => `${Math.round(q[0] / TOL)},${Math.round(q[1] / TOL)}`
  for (const c of caminhos) {
    const pontas = c.fechado
      ? c.p.map(chave).sort().join(' ')
      : [chave(c.p[0]), chave(c.p[c.p.length - 1])].sort().join(' ')
    const meio = c.fechado ? '' : c.p.length > 2 ? chave(c.p[Math.floor(c.p.length / 2)]) : ''
    const k = `${c.fechado ? 'F' : 'A'}|${pontas}|${meio}`
    if (vistos.has(k)) continue
    vistos.add(k)
    if (c.fechado || (c.p.length > 2 && dist(c.p[0], c.p[c.p.length - 1]) < TOL)) fechados.push(c.p)
    else if (dist(c.p[0], c.p[c.p.length - 1]) > 1e-6) abertos.push(c.p)
  }

  const celulas = new Map<string, Array<[number, boolean]>>()
  abertos.forEach((p, i) => {
    for (const fim of [false, true]) {
      const k = chave(fim ? p[p.length - 1] : p[0])
      celulas.set(k, [...(celulas.get(k) ?? []), [i, fim]])
    }
  })
  const usados = new Set<number>()
  const vizinho = (q: Ponto): [number, boolean] | null => {
    const x = Math.round(q[0] / TOL)
    const y = Math.round(q[1] / TOL)
    let melhor: [number, boolean] | null = null
    let menor = TOL
    for (let i = -1; i < 2; i++)
      for (let j = -1; j < 2; j++)
        for (const [n, fim] of celulas.get(`${x + i},${y + j}`) ?? []) {
          if (usados.has(n)) continue
          const d = dist(fim ? abertos[n][abertos[n].length - 1] : abertos[n][0], q)
          if (d <= menor) {
            menor = d
            melhor = [n, fim]
          }
        }
    return melhor
  }
  const soltos: Ponto[][] = []
  abertos.forEach((p, i) => {
    if (usados.has(i)) return
    usados.add(i)
    let c = p.slice()
    const fechou = () => c.length > 2 && dist(c[0], c[c.length - 1]) <= TOL
    // cresce pelas duas pontas: a primeira linha lida pode ser o meio do traço
    for (let lado = 0; lado < 2 && !fechou(); lado++) {
      let r: [number, boolean] | null
      while (!fechou() && (r = vizinho(c[c.length - 1]))) {
        usados.add(r[0])
        const n = abertos[r[0]]
        c.push(...(r[1] ? n.slice().reverse() : n).slice(1))
      }
      if (!fechou()) c = c.reverse()
    }
    if (fechou()) fechados.push(c)
    else soltos.push(c)
  })
  return { fechados, soltos }
}

const comprimento = (p: Ponto[], fechado: boolean) => {
  let s = 0
  for (let i = 1; i < p.length; i++) s += dist(p[i - 1], p[i])
  return fechado ? s + dist(p[p.length - 1], p[0]) : s
}

export function medirDxf(txt: string): MedidasDxf {
  if (txt.startsWith('AutoCAD Binary'))
    throw new Error('Este DXF é binário. Salve como DXF de texto (ASCII).')
  const { caminhos, texto, semUnidade } = extrairCaminhos(txt)
  const { fechados, soltos } = juntar(caminhos)
  const todos = [...fechados, ...soltos]
  if (!todos.length)
    throw new Error(
      texto
        ? 'O desenho só tem texto. Converta em curvas e mande de novo.'
        : 'Não achei linhas de corte neste arquivo.',
    )
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const p of todos)
    for (const q of p) {
      x0 = Math.min(x0, q[0])
      y0 = Math.min(y0, q[1])
      x1 = Math.max(x1, q[0])
      y1 = Math.max(y1, q[1])
    }
  if (![x0, y0, x1, y1].every(Number.isFinite))
    throw new Error('O arquivo tem medidas inválidas. Exporte o DXF de novo.')
  const mm =
    fechados.reduce((s, p) => s + comprimento(p, true), 0) +
    soltos.reduce((s, p) => s + comprimento(p, false), 0)

  const avisos: string[] = []
  if (semUnidade)
    avisos.push('O arquivo não diz a unidade. Considerei milímetros: confira a largura.')
  if (texto) avisos.push('Há texto que não está em curvas e ficou de fora da conta.')
  if (soltos.length)
    avisos.push(
      `${soltos.length} ${soltos.length === 1 ? 'linha não fecha' : 'linhas não fecham'} contorno. Entraram nos metros de corte: confira se não são cotas ou guias.`,
    )
  const arred = (n: number, c: number) => Math.round(n * c) / c
  return {
    largura_mm: arred(x1 - x0, 10),
    altura_mm: arred(y1 - y0, 10),
    metros_corte: arred(mm / 1000, 1000),
    furos: todos.length,
    contornos: todos.map((p) => p.map((q) => [q[0] - x0, q[1] - y0] as Ponto)),
    avisos,
  }
}

/** Imagem do desenho para o orçamento do cliente. Volta null se o navegador não conseguir. */
export async function imagemDoDesenho(m: MedidasDxf): Promise<File | null> {
  try {
    const margem = 30
    const escala = 840 / Math.max(m.largura_mm, m.altura_mm, 1)
    const cv = document.createElement('canvas')
    cv.width = Math.ceil(m.largura_mm * escala) + margem * 2
    cv.height = Math.ceil(m.altura_mm * escala) + margem * 2
    const x = cv.getContext('2d')
    if (!x) return null
    x.fillStyle = '#ffffff'
    x.fillRect(0, 0, cv.width, cv.height)
    x.beginPath()
    for (const p of m.contornos)
      p.forEach((q, i) =>
        x[i ? 'lineTo' : 'moveTo'](q[0] * escala + margem, q[1] * escala + margem),
      )
    x.fillStyle = '#3f474d'
    x.fill('evenodd')
    x.strokeStyle = '#3f474d'
    x.lineWidth = 1.5
    x.stroke()
    const blob = await new Promise<Blob | null>((ok) => cv.toBlob(ok, 'image/png'))
    return blob ? new File([blob], 'desenho.png', { type: 'image/png' }) : null
  } catch {
    return null
  }
}
