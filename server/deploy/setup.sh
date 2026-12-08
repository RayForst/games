#!/usr/bin/env bash
# Первичная настройка VPS под «Бойцовский клуб» (Ubuntu 24.04, от root): сервер и веб-клиент на одном домене.
# Ставит Node 22 и Caddy, клонирует репозиторий, поднимает systemd-сервис, собирает клиент
# и включает автообновление с main.
# Повторный запуск безопасен: доустановит недостающее и перезапустит сервис.
#
#   curl -fsSL https://raw.githubusercontent.com/RayForst/games/main/server/deploy/setup.sh | bash
#
# Переменные: DOMAIN (по умолчанию game.v-black.com), BRANCH (main).
set -euo pipefail

DOMAIN="${DOMAIN:-game.v-black.com}"
BRANCH="${BRANCH:-main}"
REPO="https://github.com/RayForst/games.git"
APP_DIR=/opt/games
DATA_DIR=/var/lib/combat-server
ENV_FILE=/etc/combat-server.env
APP_USER=combat
WEB_DIR=/var/www/combat

[ "$(id -u)" = 0 ] || { echo "Запускать от root" >&2; exit 1; }
export DEBIAN_FRONTEND=noninteractive

echo "== Пакеты"
apt-get update -q
apt-get install -y -q curl git ca-certificates gnupg ufw openssl rsync debian-keyring debian-archive-keyring apt-transport-https

if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  echo "== Node 22"
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y -q nodejs
fi

if ! command -v caddy >/dev/null; then
  echo "== Caddy"
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -q
  apt-get install -y -q caddy
fi

# Сборка клиента (Metro) съедает около гигабайта памяти. На маленьком дроплете без подкачки
# её может убить OOM вместе с сервером, поэтому заводим файл подкачки.
if [ -z "$(swapon --show --noheadings)" ] && [ "$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)" -lt 3500 ]; then
  echo "== Файл подкачки 2 ГБ"
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "== Пользователь и каталоги"
id "$APP_USER" >/dev/null 2>&1 || useradd --system --create-home --shell /usr/sbin/nologin "$APP_USER"
mkdir -p "$APP_DIR" "$DATA_DIR"
chown "$APP_USER:$APP_USER" "$APP_DIR" "$DATA_DIR"

echo "== Код"
if [ ! -d "$APP_DIR/.git" ]; then
  runuser -u "$APP_USER" -- git clone --branch "$BRANCH" "$REPO" "$APP_DIR"
else
  runuser -u "$APP_USER" -- git -C "$APP_DIR" fetch origin "$BRANCH"
  runuser -u "$APP_USER" -- git -C "$APP_DIR" reset --hard "origin/$BRANCH"
fi
runuser -u "$APP_USER" -- env HOME="/home/$APP_USER" npm --prefix "$APP_DIR/server" ci --omit=dev --no-audit --no-fund

echo "== Настройки"
if [ ! -f "$ENV_FILE" ]; then
  cat > "$ENV_FILE" <<EOF
PORT=8787
DATA_FILE=$DATA_DIR/state.json
ADMIN_SECRET=$(openssl rand -hex 12)
EOF
  chmod 600 "$ENV_FILE"
fi

cat > /etc/systemd/system/combat-server.service <<EOF
[Unit]
Description=Combat game server (chat, guilds, roles)
After=network-online.target
Wants=network-online.target

[Service]
User=$APP_USER
WorkingDirectory=$APP_DIR/server
EnvironmentFile=$ENV_FILE
ExecStart=$APP_DIR/server/node_modules/.bin/tsx src/index.ts
Restart=always
RestartSec=3
NoNewPrivileges=true
ProtectSystem=full
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF

# Автообновление: раз в 5 минут сверяется с origin/$BRANCH (см. update.sh).
cat > /etc/systemd/system/combat-update.service <<EOF
[Unit]
Description=Combat game: pull $BRANCH, restart server and rebuild web client on changes

[Service]
Type=oneshot
Environment=BRANCH=$BRANCH
Environment=DOMAIN=$DOMAIN
ExecStart=/bin/bash $APP_DIR/server/deploy/update.sh
EOF

cat > /etc/systemd/system/combat-update.timer <<EOF
[Unit]
Description=Combat game server: periodic update check

[Timer]
OnBootSec=2min
OnUnitActiveSec=5min

[Install]
WantedBy=timers.target
EOF

echo "== Caddy: https://$DOMAIN -> клиент из $WEB_DIR, WebSocket и API -> 127.0.0.1:8787"
mkdir -p "$WEB_DIR"
cat > /etc/caddy/Caddyfile <<EOF
$DOMAIN {
	encode zstd gzip

	# Сервер игры: WebSocket (клиент стучится в корень домена) и HTTP-ручки.
	@ws {
		header Connection *Upgrade*
		header Upgrade websocket
	}
	@api path /health /history/*
	handle @ws {
		reverse_proxy 127.0.0.1:8787
	}
	handle @api {
		reverse_proxy 127.0.0.1:8787
	}

	# Веб-клиент: expo export, одностраничник — неизвестные пути отдают index.html.
	handle {
		root * $WEB_DIR
		@hashed path /_expo/* /assets/*
		header @hashed Cache-Control "public, max-age=31536000, immutable"
		try_files {path} /index.html
		file_server
	}
}
EOF

echo "== Файрвол: только SSH, 80, 443"
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443 >/dev/null
ufw --force enable >/dev/null

systemctl daemon-reload
systemctl enable --now combat-update.timer >/dev/null
systemctl enable combat-server >/dev/null
systemctl restart combat-server
systemctl enable caddy >/dev/null
systemctl reload caddy || systemctl restart caddy

sleep 3

echo "== Веб-клиент (сборка идёт пару минут)"
DOMAIN="$DOMAIN" bash "$APP_DIR/server/deploy/build-web.sh"
echo
echo "== Проверка"
curl -fsS http://127.0.0.1:8787/health && echo
echo
echo "Готово. Игра: https://$DOMAIN/, сервер: https://$DOMAIN/health (сертификат выпустится, когда A-запись $DOMAIN укажет на этот сервер)."
echo "Слово ключника (ADMIN_SECRET) лежит в $ENV_FILE."
echo "Логи: journalctl -u combat-server -f"
