#!/usr/bin/env bash
# Сборка веб-клиента игры и выкладка в каталог, который раздаёт Caddy (от root).
# Зовётся из setup.sh и из update.sh, когда в main менялся combat/. Можно запускать руками.
# Клиент собирается для корня домена (WEB_BASE_URL пуст) и с адресом этого сервера внутри.
set -euo pipefail

DOMAIN="${DOMAIN:-game.v-black.com}"
APP_DIR=/opt/games
WEB_DIR=/var/www/combat
APP_USER=combat
as_app() { runuser -u "$APP_USER" -- env HOME="/home/$APP_USER" "$@"; }

cd "$APP_DIR/combat"

# Зависимости ставим заново, только если менялся lock-файл.
lock=$(sha256sum package-lock.json | cut -d' ' -f1)
if [ "$(cat node_modules/.lock-sha 2>/dev/null || true)" != "$lock" ]; then
  as_app npm ci --no-audit --no-fund
  echo "$lock" | as_app tee node_modules/.lock-sha >/dev/null
fi

as_app rm -rf dist
as_app env WEB_BASE_URL= EXPO_PUBLIC_BACKEND_URL="wss://$DOMAIN" EXPO_NO_TELEMETRY=1 CI=1 \
  npx expo export --platform web --output-dir dist

# Пустую или битую сборку не выкладываем: на сайте останется прежняя.
[ -s dist/index.html ] || { echo "Сборка клиента не дала index.html" >&2; exit 1; }
mkdir -p "$WEB_DIR"
rsync -a --delete dist/ "$WEB_DIR/"
# Отметка «какой combat/ выложен»: по ней update.sh понимает, нужна ли пересборка.
as_app git -C "$APP_DIR" rev-parse HEAD:combat > "$WEB_DIR.tree"
echo "Клиент выложен в $WEB_DIR."
