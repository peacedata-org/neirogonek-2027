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
python=../cache/tts/lb/bin/python
shared=http://127.0.0.1:2033
if curl -fs -m 3 --noproxy "*" "$shared/health" >/dev/null; then
  echo "Беру голос из Docker (deploy/home.yaml)"
  export VOICE_URL="$shared"
elif [ -x "$python" ]; then
  "$python" ../tools/voice/serve.py &
  voice=$!
  trap 'kill $voice 2>/dev/null' EXIT
  trap : INT
else
  echo "Голос не установлен (tools/voice/README.md), Аркадий будет с субтитрами"
fi
bun server/index.ts
