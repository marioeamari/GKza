#!/usr/bin/env python3
"""Grava a conexão do OneDrive para o rclone. Uso: onedrive.py SAIDA_DO_AUTHORIZE CONFIG

Pergunta à Microsoft qual é o OneDrive principal da conta (/me/drive), porque a
lista de unidades de uma conta pessoal traz também unidades internas que não
aceitam gravação.
"""
import json
import os
import re
import sys
import urllib.request

texto = open(sys.argv[1], encoding='utf8').read()
achado = re.search(r'\{.*"access_token".*\}', texto)
if not achado:
    sys.exit('ERRO: a Microsoft não devolveu a autorização. Tente de novo.')
token = json.loads(achado.group(0))
if not token.get('refresh_token'):
    sys.exit('ERRO: a autorização veio incompleta. Tente de novo.')
url = os.environ.get('GKZA_GRAPH', 'https://graph.microsoft.com/v1.0') + '/me/drive'
pedido = urllib.request.Request(url, headers={'Authorization': 'Bearer ' + token['access_token']})
try:
    unidade = json.load(urllib.request.urlopen(pedido, timeout=30))
except Exception as erro:
    sys.exit(f'ERRO: não consegui abrir o OneDrive desta conta ({erro}).')
fd = os.open(sys.argv[2], os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
with os.fdopen(fd, 'w') as f:
    f.write('[nuvem]\ntype = onedrive\ntoken = %s\ndrive_id = %s\ndrive_type = %s\n'
            % (json.dumps(token), unidade['id'], unidade['driveType']))
print('OneDrive conectado.')
