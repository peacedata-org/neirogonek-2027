#!/bin/sh
# Стрим одной командой: программа витрины и OBS с её сценами. Закрыли OBS, выключилась и программа.
# Сам эфир не начинает: «Начать трансляцию» нажимает человек.
cd "$(dirname "$0")/../../app" || exit 1
[ -d "${HOME_DATA:=../data}" ] || HOME_DATA="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/data"
export HOME_DATA
page="http://127.0.0.1:${VITRINA_PORT:-2029}/"
up() { curl -fs -m 2 --noproxy "*" -o /dev/null "$page"; }
if ! up; then
  [ -d node_modules ] || bun install --frozen-lockfile || exit 1
  bun run --silent build || exit 1
  bun server/vitrina.ts &
  show=$!
  trap 'kill $show 2>/dev/null' EXIT
  trap : INT
  until up; do
    kill -0 $show 2>/dev/null || exit 1
    sleep 0.3
  done
fi
if [ "$1" = "page" ]; then
  echo "Витрина без OBS: $page  Остановить: Ctrl+C"
  wait
else
  obs --profile "Vitrina" --collection "Vitrina"
fi
