#!/usr/bin/env bash
# Обновление с GitHub: запускается таймером combat-update раз в 5 минут (от root).
# Тянет origin/$BRANCH. Сервис перезапускается, только если менялись сервер или общие с игрой правила;
# веб-клиент пересобирается, только если менялся combat/ (или прошлая сборка не удалась).
set -euo pipefail

BRANCH="${BRANCH:-main}"
APP_DIR=/opt/games
WEB_DIR=/var/www/combat
APP_USER=combat
as_app() { runuser -u "$APP_USER" -- env HOME="/home/$APP_USER" "$@"; }

as_app git -C "$APP_DIR" fetch --quiet origin "$BRANCH"
old=$(as_app git -C "$APP_DIR" rev-parse HEAD)
new=$(as_app git -C "$APP_DIR" rev-parse "origin/$BRANCH")

if [ "$old" != "$new" ]; then
  changed=$(as_app git -C "$APP_DIR" diff --name-only "$old" "$new")
  as_app git -C "$APP_DIR" reset --quiet --hard "$new"

  if grep -qE '^(server/|combat/src/(game|net)/)' <<<"$changed"; then
    if grep -q '^server/package-lock.json$' <<<"$changed"; then
      as_app npm --prefix "$APP_DIR/server" ci --omit=dev --no-audit --no-fund
    fi
    systemctl restart combat-server
    echo "Обновлено до ${new:0:7}, сервис перезапущен."
  else
    echo "Обновлено до ${new:0:7}: сервер не затронут, перезапуск не нужен."
  fi
fi

# Клиент: выложенная сборка помечена хешем дерева combat/ (см. build-web.sh). Не совпал — собираем.
# Упавшая сборка отметку не ставит, сайт остаётся на прежней версии, следующий запуск попробует снова.
if [ "$(cat "$WEB_DIR.tree" 2>/dev/null || true)" != "$(as_app git -C "$APP_DIR" rev-parse HEAD:combat)" ]; then
  bash "$APP_DIR/server/deploy/build-web.sh"
fi
