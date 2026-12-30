import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ETAPAS_ROTEIRO, PREPARACAO } from './roteiroTriagem'
import { ETAPAS_TRIAGEM } from './triagemModelo'

describe('roteiro de triagem', () => {
  it('explica as 7 etapas da Triagem, na mesma ordem', () => {
    expect(ETAPAS_ROTEIRO.map((p) => p.etapa)).toEqual([...ETAPAS_TRIAGEM])
  })

  it('todo passo ensina o que fazer e abre uma tela que existe', () => {
    const app = readFileSync('src/App.tsx', 'utf8')
    for (const p of [...PREPARACAO, ...ETAPAS_ROTEIRO]) {
      expect(p.fazer.length).toBeGreaterThan(0)
      expect(p.explicacao && p.pronto && p.tela).toBeTruthy()
      expect(app).toContain(`path="${p.rota.split('?')[0]}"`)
    }
    expect(app).toContain('path="/precificacao/triagem/roteiro"')
  })
})
