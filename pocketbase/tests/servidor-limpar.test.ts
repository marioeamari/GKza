// Limpeza do backup da Skip (servidor/limpar.py): banco sintético, sem dado real.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const LIMPAR = fileURLToPath(new URL('../../servidor/limpar.py', import.meta.url))
const py = (codigo: string, ...args: string[]) =>
  execFileSync('python3', ['-c', codigo, ...args], { encoding: 'utf8' })

function criar(daSkip: boolean): string {
  const pasta = mkdtempSync(join(tmpdir(), 'gkza-limpar-'))
  py(
    `
import sqlite3,json,sys
c=sqlite3.connect(sys.argv[1]+'/data.db')
c.execute('create table _collections(name,type)')
c.execute('create table _params(id,value)')
c.execute('create table _superusers(id)'); c.execute("insert into _superusers values('a')")
c.execute('create table contas(id)'); c.execute("insert into contas values('1')"); c.execute("insert into _collections values('contas','base')")
if sys.argv[2]=='true':
  c.execute('create table _agents(id)'); c.execute("insert into _collections values('_agents','base')")
s={'meta':{'appName':'x','appURL':'y'},'smtp':{'enabled':True},'s3':{},'backups':{'cron':'* * * * *'},'trustedProxy':{'headers':['X-Forwarded-For']},'rateLimits':{'rules':[{'label':'/api/','maxRequests':100}]}}
c.execute("insert into _params values('settings',?)",(json.dumps(s),)); c.commit()`,
    pasta,
    String(daSkip),
  )
  writeFileSync(join(pasta, 'pb_secrets.json'), '{}')
  return pasta
}

const ler = (pasta: string) =>
  JSON.parse(
    py(
      `
import sqlite3,json,sys
c=sqlite3.connect(sys.argv[1]+'/data.db'); q=lambda s:c.execute(s).fetchone()[0]
print(json.dumps({'contas':q('select count(*) from contas'),'supers':q('select count(*) from _superusers'),'ia':q("select count(*) from _collections where name='_agents'"),'s':json.loads(q('select value from _params'))}))`,
      pasta,
    ),
  )

describe('limpar.py', () => {
  it('retira o que é da Skip e preserva os dados', () => {
    const pasta = criar(true)
    const saida = execFileSync('python3', [LIMPAR, pasta, 'https://x.invalid'], { encoding: 'utf8' })
    expect(saida).toContain('1 tabelas e 1 registros')
    const r = ler(pasta)
    expect(r).toMatchObject({ contas: 1, supers: 0, ia: 0 })
    expect(r.s.trustedProxy.headers).toEqual([])
    expect(r.s.smtp.enabled).toBe(false)
    expect(r.s.meta.appURL).toBe('https://x.invalid')
    expect(existsSync(join(pasta, 'pb_secrets.json'))).toBe(false)
  })

  it('backup do servidor próprio mantém acessos e configurações', () => {
    const pasta = criar(false)
    execFileSync('python3', [LIMPAR, pasta, 'https://x.invalid'])
    const r = ler(pasta)
    expect(r.supers).toBe(1)
    expect(r.s.meta.appURL).toBe('y')
  })
})
