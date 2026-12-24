import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const ler = (arquivo: string) => readFileSync(`public${arquivo}`)
// Largura e altura ficam nos bytes 16 a 23 de todo PNG.
const tamanhoPng = (arquivo: string) => {
  const b = ler(arquivo)
  expect(b.subarray(1, 4).toString()).toBe('PNG')
  return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`
}
const html = readFileSync('index.html', 'utf8')
const manifesto = JSON.parse(ler('/manifest.json').toString())

describe('ícones do GKza', () => {
  it('o ícone do atalho no iPhone é PNG de 180px (SVG não é aceito)', () => {
    const caminho = /rel="apple-touch-icon" href="([^"]+)"/.exec(html)?.[1] ?? ''
    expect(tamanhoPng(caminho)).toBe('180x180')
  })

  it('todo ícone do manifesto existe e tem o tamanho declarado', () => {
    const icones = [
      ...manifesto.icons,
      ...manifesto.shortcuts.flatMap((s: { icons: unknown[] }) => s.icons),
    ]
    expect(icones.length).toBeGreaterThan(3)
    for (const i of icones) expect(tamanhoPng(i.src)).toBe(i.sizes)
  })

  it('os ícones da aba existem', () => {
    const abas = [...html.matchAll(/rel="icon" href="([^"]+)"/g)].map((m) => m[1])
    expect(abas).toHaveLength(2)
    for (const a of abas) expect(ler(a).length).toBeGreaterThan(200)
  })
})
