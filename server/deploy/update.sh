#!/usr/bin/env bash
# Обновление сервера с GitHub: запускается таймером combat-update раз в 5 минут (от root).
# Тянет origin/$BRANCH; сервис перезапускается, только если менялись сервер или общие с игрой правила.
set -euo pipefail

BRANCH="${BRANCH:-main}"
APP_DIR=/opt/games
APP_USER=combat
as_app() { runuser -u "$APP_USER" -- env HOME="/home/$APP_USER" "$@"; }

as_app git -C "$APP_DIR" fetch --quiet origin "$BRANCH"
old=$(as_app git -C "$APP_DIR" rev-parse HEAD)
new=$(as_app git -C "$APP_DIR" rev-parse "origin/$BRANCH")
[ "$old" = "$new" ] && exit 0

changed=$(as_app git -C "$APP_DIR" diff --name-only "$old" "$new")
as_app git -C "$APP_DIR" reset --quiet --hard "$new"

if ! grep -qE '^(server/|combat/src/(game|net)/)' <<<"$changed"; then
  echo "Обновлено до ${new:0:7}: сервер не затронут, перезапуск не нужен."
  exit 0
fi

if grep -q '^server/package-lock.json$' <<<"$changed"; then
  as_app npm --prefix "$APP_DIR/server" ci --omit=dev --no-audit --no-fund
fi
systemctl restart combat-server
echo "Обновлено до ${new:0:7}, сервис перезапущен."
