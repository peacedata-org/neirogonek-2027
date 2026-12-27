#!/bin/sh
# Запуск эфира вместе с голосом. Ctrl+C останавливает всё.
cd "$(dirname "$0")" || exit 1
if curl -fs -m 3 --noproxy "*" -o /dev/null http://127.0.0.1:2028/tv; then
  echo "Эфир уже работает: http://localhost:2028/tv"
  echo "Он в Docker. Выключить: docker compose -f deploy/home.yaml stop app"
  exit 1
fi
[ -d node_modules ] || bun install --frozen-lockfile || exit 1
bun run --silent build || exit 1
shared=http://127.0.0.1:2033
if curl -fs -m 3 --noproxy "*" "$shared/health" | grep -q komik; then
  echo "Беру голос из Docker (deploy/home.yaml)"
  export VOICE_URL="$shared"
else
  echo "Голос не запущен (tools/voice/README.md), Аркадий будет с субтитрами"
fi
bun server/index.ts
