#!/bin/bash
# Instala o GKza num Ubuntu 24.04 novo. Pode rodar de novo sem perder dados.
set -euo pipefail
principal() {
  DOMINIO=gkza.kzamari.com.br
  PB_VERSAO=0.40.6
  PB_SHA256=0e1f609158ed945f809f8a02ae012aa0427129c66ebb63c1aee76f2c0309373f
  REPO=https://github.com/marioeamari/GKza.git
  export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a
  [ "$(id -u)" = 0 ] || { echo "ERRO: entre como root."; exit 1; }
  [ "$(uname -m)" = x86_64 ] || { echo "ERRO: processador não suportado."; exit 1; }

  echo "[1/5] Atualizando o Ubuntu (pode levar alguns minutos)..."
  apt-get -qq -o DPkg::Lock::Timeout=300 update
  apt-get -qq -y -o DPkg::Lock::Timeout=300 -o Dpkg::Options::=--force-confold upgrade >/dev/null
  apt-get -qq -y -o DPkg::Lock::Timeout=300 install git curl unzip python3 ufw fail2ban unattended-upgrades ca-certificates >/dev/null

  echo "[2/5] Baixando o banco de dados e o sistema..."
  id gkza >/dev/null 2>&1 || useradd --system --home-dir /var/lib/gkza --shell /usr/sbin/nologin gkza
  install -d -m 755 /opt/gkza /opt/gkza/bin
  install -d -m 700 -o gkza -g gkza /var/lib/gkza
  install -d -m 700 /var/backups/gkza
  t=$(mktemp -d)
  curl -fsSL -o "$t/pb.zip" "https://github.com/pocketbase/pocketbase/releases/download/v$PB_VERSAO/pocketbase_${PB_VERSAO}_linux_amd64.zip"
  echo "$PB_SHA256  $t/pb.zip" | sha256sum -c --quiet
  unzip -qo "$t/pb.zip" pocketbase -d "$t"
  install -m 755 "$t/pocketbase" /opt/gkza/bin/pocketbase.novo
  mv /opt/gkza/bin/pocketbase.novo /opt/gkza/bin/pocketbase
  rm -rf "$t"
  if [ -d /opt/gkza/app/.git ]; then
    git -C /opt/gkza/app fetch -q --depth 1 origin claude/publicado
    git -C /opt/gkza/app reset -q --hard FETCH_HEAD
  else
    git clone -q --depth 1 -b claude/publicado "$REPO" /opt/gkza/app
  fi
  chmod -R a+rX /opt/gkza/app
  ln -sf /opt/gkza/app/servidor/gkza /usr/local/bin/gkza

  echo "[3/5] Configurando o serviço..."
  if [ ! -f /etc/gkza.env ]; then
    printf 'TZ=UTC\nSITE_URL=https://%s\nPB_INSTANCE_URL=https://%s\n' "$DOMINIO" "$DOMINIO" > /etc/gkza.env
  fi
  chmod 600 /etc/gkza.env
  cat > /etc/systemd/system/gkza.service <<UNIDADE
[Unit]
Description=GKza
After=network-online.target
Wants=network-online.target

[Service]
User=gkza
Group=gkza
EnvironmentFile=/etc/gkza.env
ExecStart=/opt/gkza/bin/pocketbase serve $DOMINIO --dir /var/lib/gkza/pb_data --hooksDir /opt/gkza/app/hooks --migrationsDir /opt/gkza/app/migrations --publicDir /opt/gkza/app/site --automigrate=false --hooksWatch=false
Restart=always
RestartSec=3
LimitNOFILE=8192
UMask=0077
AmbientCapabilities=CAP_NET_BIND_SERVICE
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=/var/lib/gkza

[Install]
WantedBy=multi-user.target
UNIDADE
  cat > /etc/systemd/system/gkza-backup.service <<'UNIDADE'
[Unit]
Description=Backup diário do GKza

[Service]
Type=oneshot
ExecStart=/usr/local/bin/gkza backup
UNIDADE
  cat > /etc/systemd/system/gkza-backup.timer <<'UNIDADE'
[Unit]
Description=Backup diário do GKza (3h em Brasília)

[Timer]
OnCalendar=*-*-* 06:00:00 UTC
Persistent=true

[Install]
WantedBy=timers.target
UNIDADE
  systemctl daemon-reload
  systemctl enable -q gkza gkza-backup.timer
  systemctl restart gkza
  systemctl start gkza-backup.timer

  echo "[4/5] Ligando a proteção (firewall e bloqueio de invasores)..."
  ufw allow OpenSSH >/dev/null
  ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
  ufw --force enable >/dev/null
  systemctl enable -q --now fail2ban

  echo "[5/5] Conferindo..."
  sleep 4
  if systemctl is-active --quiet gkza; then
    echo; echo "INSTALAÇÃO CONCLUÍDA. O servidor está pronto para receber os dados."
  else
    echo; echo "ERRO: o sistema não subiu. Copie as linhas abaixo e mande para o Claude:"
    journalctl -u gkza -n 25 --no-pager; exit 1
  fi
}
# A função só roda depois de o arquivo inteiro ter sido baixado.
principal "$@"
