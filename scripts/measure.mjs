// Medição de tamanhos em dist/assets (Bloco 8 — ETAPA 2 VELOCIDADE).
// Uso manual: node scripts/measure.mjs  (após pnpm -s run build)
import fs from 'node:fs'

const dir = 'dist/assets'
if (!fs.existsSync(dir)) {
  console.error('dist/assets não existe — rode o build antes.')
  process.exit(1)
}
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.js'))
const rows = files
  .map((f) => ({ f, size: fs.statSync(`${dir}/${f}`).size }))
  .sort((a, b) => b.size - a.size)
let total = 0
for (const r of rows) total += r.size
console.log('MAIN-CANDIDATE', rows[0]?.f ?? '-', rows[0]?.size ?? 0)
console.log('TOTAL-JS', total)
console.log(
  rows
    .slice(0, 15)
    .map((r) => `${r.f} ${r.size}`)
    .join('\n'),
)
