import { describe, expect, it } from 'vitest'
import {
  adicionarExtra,
  aplicarLaserNoItem,
  atualizarValores,
  calcularCustoLaser,
  configLaserInicial,
  descricaoClienteLaser,
  normalizarConfigLaser,
  novosDadosLaser,
  precoSugeridoLaser,
  type ConfigLaser,
  type DadosLaser,
} from './calculoLaser'
import { medirDxf } from './dxf'
import {
  calcularMontanteConsolidadoPorCanal,
  gerarTextoWhatsappOrcamento,
  rotuloFreteCanal,
} from '@/lib/precificacao/orcamentoCalculo'

const config: ConfigLaser = {
  ...configLaserInicial(),
  valor_hora: 120,
  preparo_min: 10,
  perda_pct: 10,
  margem_pct: 30,
  imposto_pct: 4,
  tabela: [
    {
      material: 'aco_carbono',
      espessura_mm: 2,
      preco_kg: 10,
      velocidade_m_min: 2,
      furo_seg: 3,
      preco_metro: 5,
    },
    {
      material: 'aluminio',
      espessura_mm: 2,
      preco_kg: 40,
      velocidade_m_min: 4,
      furo_seg: 1,
      preco_metro: 8,
    },
  ],
}
const peca = (p: Partial<DadosLaser> = {}): DadosLaser => ({
  ...novosDadosLaser('corte', config),
  largura_mm: 1000,
  altura_mm: 500,
  metros_corte: 6,
  furos: 20,
  ...p,
})

describe('conta do corte a laser', () => {
  it('soma chapa por peso com perda e corte por tempo com preparo', () => {
    const c = calcularCustoLaser(peca(), 1)
    expect(c.peso_kg).toBeCloseTo(7.85, 6) // 1000 x 500 x 2 mm de aço
    expect(c.material).toBe(86.35)
    expect(c.minutos).toBe(4) // 6 m a 2 m/min + 20 furos de 3 s
    expect(c.corte).toBe(28) // (4 + 10) min a R$ 120/h
    expect(c.unitario).toBe(114.35)
    expect(c.faltas).toEqual([])
  })

  it('preparo do pedido é dividido pelas peças', () => {
    expect(calcularCustoLaser(peca(), 10).corte).toBe(10)
  })

  it('cobra por metro sem somar hora de máquina', () => {
    expect(calcularCustoLaser(peca({ modo_corte: 'metro' }), 1).corte).toBe(30)
  })

  it('minutos lidos na máquina valem no lugar da estimativa', () => {
    expect(calcularCustoLaser(peca({ minutos_manual: 20, metros_corte: null }), 1).corte).toBe(60)
  })

  it('extra por peça multiplica e extra por pedido divide', () => {
    let d = peca()
    for (const id of ['led', 'instalacao'])
      d = adicionarExtra(d, { ...config.extras.find((e) => e.id === id)!, valor: 50 })
    d.extras[0].qtd = 2
    expect(calcularCustoLaser(d, 5).extras).toBe(110)
  })

  it('valor vazio vira pendência e não dá preço; zero é valor informado', () => {
    const d = adicionarExtra(peca(), config.extras[0])
    expect(calcularCustoLaser(d, 1).faltas).toEqual(['Pintura'])
    const item = aplicarLaserNoItem({ laser: d, quantidade: 1 }, [{ id: 's', nome: 'Site' }])
    expect((item as any).precos_canais.s.preco_final).toBe(0)
    d.extras[0].valor = 0
    expect(calcularCustoLaser(d, 1).faltas).toEqual([])
  })

  it('sem nenhum valor cadastrado, não inventa preço', () => {
    const d = novosDadosLaser('chapa', configLaserInicial())
    expect(d.extras.map((e) => e.nome)).toContain('Fita de LED')
    expect(calcularCustoLaser(d, 1).faltas.length).toBeGreaterThan(5)
  })
})

describe('preço e canais', () => {
  it('a margem pedida é a que aparece no painel do orçamento', () => {
    const canais = [
      { id: 's', nome: 'Site', tipo: 'site_proprio' },
      { id: 'm', nome: 'Shopee', tipo: 'marketplace' },
    ]
    const item = aplicarLaserNoItem({ laser: peca(), quantidade: 3 }, canais)
    for (const m of calcularMontanteConsolidadoPorCanal({ canais, itens: [item as any] }))
      expect(m.margemConsolidadaPct).toBeCloseTo(30, 1)
  })

  it('imposto da peça vale também no painel', () => {
    const d = peca()
    d.valores.imposto_pct = 10
    const canais = [{ id: 's', nome: 'Site', tipo: 'site_proprio' }]
    const item = aplicarLaserNoItem({ laser: d, quantidade: 1 }, canais)
    const [m] = calcularMontanteConsolidadoPorCanal({ canais, itens: [item as any] })
    expect(m.margemConsolidadaPct).toBeCloseTo(30, 1)
  })

  it('margem impossível não gera preço', () => {
    expect(precoSugeridoLaser(100, 90, 4, 18)).toBeNull()
    expect(precoSugeridoLaser(100, null, 4, 0)).toBeNull()
    expect(precoSugeridoLaser(66, 30, 4, 0)).toBe(100)
  })

  it('preço digitado vence o sugerido só naquele canal', () => {
    const canais = [
      { id: 'a', nome: 'A', tipo: 'site_proprio' },
      { id: 'b', nome: 'B', tipo: 'site_proprio' },
    ]
    const d = peca({ precos_manuais: { a: 250 } })
    const p = (aplicarLaserNoItem({ laser: d, quantidade: 2 }, canais) as any).precos_canais
    expect(p.a.preco_final).toBe(500)
    expect(p.b.preco_unitario).toBe(158.11) // custo 104,35 ÷ 0,66
  })

  it('o que vai para o cliente não leva custo nem margem', () => {
    const item = aplicarLaserNoItem({ laser: peca(), quantidade: 1 }, [
      { id: 's', nome: 'Site', tipo: 'site_proprio' },
    ]) as any
    expect(Object.keys(item.precos_canais.s).sort()).toEqual([
      'canal_id',
      'canal_nome',
      'preco_cheio',
      'preco_final',
      'preco_unitario',
    ])
    const d = adicionarExtra(peca({ acabamento: 'pintura preta' }), {
      ...config.extras.find((e) => e.id === 'led')!,
      valor: 77,
    })
    const comSolda = adicionarExtra(d, {
      ...config.extras.find((e) => e.id === 'solda')!,
      valor: 9,
    })
    expect(descricaoClienteLaser(comSolda)).toBe(
      '100 x 50 cm · Aço carbono 2 mm · pintura preta · Inclui: Fita de LED',
    )
  })

  it('mudar a tabela não mexe no item até a pessoa pedir', () => {
    const d = peca()
    const nova = { ...config, tabela: [{ ...config.tabela[0], preco_kg: 20 }] }
    expect(calcularCustoLaser(d, 1).material).toBe(86.35)
    expect(calcularCustoLaser(atualizarValores(d, nova), 1).material).toBe(172.7)
  })

  it('item comum passa sem alteração', () => {
    const item = { quantidade: 2, descricao: 'x' }
    expect(aplicarLaserNoItem(item, [])).toBe(item)
  })

  it('config incompleta ou estragada não quebra a tela', () => {
    expect(normalizarConfigLaser(null).tabela).toEqual([])
    const c = normalizarConfigLaser({
      valor_hora: 'abc',
      tabela: [
        null,
        { material: 'ouro', espessura_mm: 1 },
        { material: 'aluminio', espessura_mm: 3 },
      ],
    })
    expect(c.valor_hora).toBeNull()
    expect(c.tabela).toHaveLength(1)
  })
})

describe('o que o cliente lê', () => {
  it('regressão: frete não informado não vira "Grátis" (30/12/2026)', () => {
    const f = (modo_frete: 'frete_gratis' | 'pago_pelo_cliente') => [
      { fretes_canais: { s: { canal_id: 's', canal_nome: 'S', valor_frete: 0, modo_frete } } },
    ]
    expect(rotuloFreteCanal('s', 0, [{}])).toBe('A combinar')
    expect(rotuloFreteCanal('s', 0, f('pago_pelo_cliente'))).toBe('A combinar')
    expect(rotuloFreteCanal('s', 0, f('frete_gratis'))).toBe('Grátis')
    expect(rotuloFreteCanal('s', 30, [{}])).toBe('R$ 30,00 (pago pelo cliente)')
  })

  it('WhatsApp de uma peça sai no singular', () => {
    const itens = [{ modelo_nome: 'Placa', quantidade: 1 }]
    const t = gerarTextoWhatsappOrcamento({ canais: [{ id: 's', nome: 'S' }], itens })
    expect(t).toContain('* 1 unidade Placa')
  })
})

const dxf = (ents: string, unidade = 4) =>
  `0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n${unidade}\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n${ents}0\nENDSEC\n0\nEOF\n`
const linha = (a: number, b: number, c: number, d: number) =>
  `0\nLINE\n10\n${a}\n20\n${b}\n11\n${c}\n21\n${d}\n`
const quadrado =
  linha(0, 0, 100, 0) + linha(100, 50, 100, 0) + linha(100, 50, 0, 50) + linha(0, 50, 0, 0)

describe('leitura do DXF', () => {
  it('junta linhas soltas em um contorno e mede', () => {
    const m = medirDxf(dxf(quadrado))
    expect(m).toMatchObject({
      largura_mm: 100,
      altura_mm: 50,
      metros_corte: 0.3,
      furos: 1,
      avisos: [],
    })
  })

  it('círculo interno soma mais um furo e o comprimento certo', () => {
    const m = medirDxf(dxf(quadrado + `0\nCIRCLE\n10\n50\n20\n25\n40\n10\n`))
    expect(m.furos).toBe(2)
    expect(m.metros_corte).toBeCloseTo(0.3 + (2 * Math.PI * 10) / 1000, 3)
  })

  it('linha desenhada duas vezes conta uma vez', () => {
    expect(medirDxf(dxf(quadrado + quadrado)).metros_corte).toBe(0.3)
  })

  it('polilinha com arco (bulge) e unidade em centímetros', () => {
    const p = `0\nLWPOLYLINE\n70\n1\n10\n0\n20\n0\n42\n1\n10\n10\n20\n0\n42\n1\n`
    const m = medirDxf(dxf(p, 5))
    expect(m.largura_mm).toBeCloseTo(100, 0)
    expect(m.metros_corte).toBeCloseTo((Math.PI * 100) / 1000, 3)
  })

  it('bloco repetido com escala é medido em cada lugar', () => {
    const txt =
      `0\nSECTION\n2\nBLOCKS\n0\nBLOCK\n2\nB\n10\n0\n20\n0\n${quadrado}0\nENDBLK\n0\nENDSEC\n` +
      dxf(`0\nINSERT\n2\nB\n10\n0\n20\n0\n0\nINSERT\n2\nB\n10\n200\n20\n0\n41\n2\n42\n2\n`)
    expect(medirDxf(txt)).toMatchObject({ largura_mm: 400, metros_corte: 0.9, furos: 2 })
  })

  it('traço aberto iniciado pelo meio continua um traço só, com aviso', () => {
    const m = medirDxf(dxf(linha(10, 0, 20, 0) + linha(0, 0, 10, 0) + linha(20, 0, 30, 5)))
    expect(m.furos).toBe(1)
    expect(m.avisos[0]).toMatch(/não fecha/)
  })

  it('avisa sem unidade e recusa arquivo sem corte', () => {
    expect(medirDxf(dxf(quadrado, 0)).avisos[0]).toMatch(/unidade/)
    expect(() => medirDxf(dxf(''))).toThrow(/linhas de corte/)
    expect(() => medirDxf(dxf('0\nTEXT\n1\nOi\n'))).toThrow(/curvas/)
  })
})
