#!/usr/bin/env python3
"""Prepara um backup vindo da Skip para o PocketBase oficial.

Uso: limpar.py PASTA_PB_DATA ENDERECO
Retira só o que é da Skip (IA, controle de cron, segredos e acessos de
superusuário). Num backup que já é do servidor próprio, não muda nada.
"""
import json
import os
import sqlite3
import sys

pasta, endereco = sys.argv[1], sys.argv[2]
for nome in ('pb_secrets.json', 'pb_secrets.json.lock'):
    if os.path.exists(os.path.join(pasta, nome)):
        os.remove(os.path.join(pasta, nome))

banco = os.path.join(pasta, 'data.db')
if not os.path.exists(banco):
    sys.exit('ERRO: este arquivo não é um backup do GKza (falta data.db).')
c = sqlite3.connect(banco, isolation_level=None)
if c.execute('pragma integrity_check').fetchone()[0] != 'ok':
    sys.exit('ERRO: o banco deste backup está danificado.')

da_skip = [r[0] for r in c.execute(
    r"select name from _collections where name like '\_agent%' escape '\' or name = '_cron_settings'")]
if da_skip:
    c.execute('begin')
    for nome in da_skip:
        c.execute('delete from _collections where name = ?', (nome,))
        c.execute(f'drop table "{nome}"')
    c.execute('delete from _superusers')
    linha = c.execute("select value from _params where id = 'settings'").fetchone()
    s = json.loads(linha[0])
    s['meta'].update(appName='GKza', appURL=endereco)
    # Aqui o PocketBase recebe a internet direto: não confiar em cabeçalho de IP.
    s['trustedProxy'] = {'headers': [], 'useLeftmostIP': False}
    s['smtp'].update(enabled=False, host='', username='', password='')
    s['s3'].update(enabled=False, bucket='', region='', endpoint='', accessKey='', secret='')
    s['backups']['cron'] = ''  # o backup diário é do gkza-backup.timer
    for regra in s['rateLimits']['rules']:
        if regra['label'] == '/api/':
            regra['maxRequests'] = 600
    c.execute("update _params set value = ? where id = 'settings'", (json.dumps(s),))
    # Tabelas virtuais de vetor: a extensão só existe na Skip.
    c.execute('pragma writable_schema = on')
    c.execute(r"delete from sqlite_master where tbl_name like '\_vec\_%' escape '\' and sql like 'CREATE VIRTUAL%'")
    c.execute('pragma writable_schema = reset')
    c.execute('commit')
    c.close()
    c = sqlite3.connect(banco, isolation_level=None)
    for (nome,) in c.execute(
            r"select name from sqlite_master where type = 'table' and name like '\_vec\_%' escape '\'").fetchall():
        c.execute(f'drop table "{nome}"')
    c.execute('vacuum')
    if c.execute('pragma integrity_check').fetchone()[0] != 'ok':
        sys.exit('ERRO: o banco ficou inconsistente depois da limpeza.')

tabelas = [r[0] for r in c.execute(
    r"select name from _collections where type != 'view' and name not like '\_%' escape '\'")]
total = sum(c.execute(f'select count(*) from "{t}"').fetchone()[0] for t in tabelas)
print(f'Conferência: {len(tabelas)} tabelas e {total} registros.')
