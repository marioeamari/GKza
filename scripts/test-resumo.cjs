// Resumo da suíte: roda vitest e imprime contagem antes/depois (arquivos/testes/falhas).
// Uso: node scripts/test-resumo.cjs
const { execSync } = require('child_process')
const fs = require('fs')

let out = ''
try {
  out = execSync('npx vitest run --reporter=json --reporter=default', {
    encoding: 'utf8',
    maxBuffer: 1024 * 1024 * 64,
    env: { ...process.env, CI: 'true' },
  })
} catch (err) {
  out = String((err && (err.stdout || '')) || '') + String((err && (err.stderr || '')) || '')
}

const linhas = out.split('\n')
for (const l of linhas) {
  if (l.startsWith('Test Files') || l.startsWith('      Tests') || l.startsWith('   Tests')) {
    console.log(l.trim())
  }
}

// Bloco JSON do reporter json vem na última linha que começa com '{'
const jsonLinha = [...linhas].reverse().find((l) => l.startsWith('{'))
if (jsonLinha) {
  try {
    const j = JSON.parse(jsonLinha)
    const falhas = j.numFailedTests || 0
    const passaram = j.numPassedTests || 0
    const total = j.numTotalTests || 0
    console.log(
      `RESUMO: arquivos=${j.numTotalTestSuites || 0} testes=${total} passaram=${passaram} falhas=${falhas}`,
    )
    if (falhas > 0) {
      console.log('FALHAS:')
      for (const arq of j.testResults || []) {
        for (const t of arq.assertionResults || []) {
          if (t.status === 'failed') {
            console.log(`- ${arq.name} :: ${t.fullName}`)
          }
        }
      }
    }
    fs.writeFileSync(
      'scripts/.test-resumo.json',
      JSON.stringify({ total, passaram, falhas }, null, 2),
    )
  } catch (e) {
    console.log('não consegui parsear o JSON do reporter')
  }
}
