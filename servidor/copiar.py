#!/usr/bin/env python3
"""Backup do GKza com o sistema no ar. Uso: copiar.py PASTA_PB_DATA ARQUIVO.zip"""
import os
import sqlite3
import sys
import tempfile
import zipfile

dados, destino = sys.argv[1], sys.argv[2]
with tempfile.TemporaryDirectory(dir=os.path.dirname(destino)) as tmp, \
        zipfile.ZipFile(destino + '.parcial', 'w', zipfile.ZIP_DEFLATED) as z:
    for nome in ('data.db', 'auxiliary.db'):
        origem = os.path.join(dados, nome)
        if not os.path.exists(origem):
            continue
        a, b = sqlite3.connect(origem), sqlite3.connect(os.path.join(tmp, nome))
        a.backup(b)
        if b.execute('pragma integrity_check').fetchone()[0] != 'ok':
            sys.exit(f'ERRO: cópia de {nome} danificada.')
        a.close(); b.close()
        z.write(os.path.join(tmp, nome), nome)
    for raiz, _, arquivos in os.walk(os.path.join(dados, 'storage')):
        for arq in arquivos:
            caminho = os.path.join(raiz, arq)
            z.write(caminho, os.path.relpath(caminho, dados))
os.replace(destino + '.parcial', destino)
