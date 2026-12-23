#!/bin/sh
# Выкладывает на сервер последний коммит main и помечает его тегом. Отбор песен берём из рабочей папки: его ведёт отдельный тред.
set -eu
cd "$(dirname "$0")/.."
to=/srv/neirogonek
[ "$(git branch --show-current)" = main ] || { echo "Выкладываем только из main"; exit 1; }
git fetch -q origin main
[ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] || { echo "Сначала git push: на сервер идёт то же, что в origin/main"; exit 1; }
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
git archive HEAD app deploy | tar -x -C "$tmp"
mkdir -p "$tmp/tools/playlist"
cp tools/playlist/playlist.json tools/playlist/index.html tools/playlist/tags.json "$tmp/tools/playlist/"
rsync -a --delete "$tmp/" "neirogonek:$to/src/"
ssh neirogonek "cd $to/src/deploy && docker compose up -d --build --remove-orphans && docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile && docker image prune -f >/dev/null && docker compose ps"
curl -fsS --retry 8 --retry-delay 2 --retry-all-errors -o /dev/null https://neirogonek.dorblustudio.ru/tv
tag="v$(date +%Y.%m.%d-%H%M)"
git tag "$tag" && git push -q origin "$tag" && echo "Выложено: $tag"
