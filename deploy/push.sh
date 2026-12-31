#!/bin/sh
# Выкладывает на сервер origin/main и помечает его тегом. Обычно его зовёт sync.sh.
set -eu
cd "$(dirname "$0")/.."
to=/srv/neirogonek
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
deploy/stage.sh "$tmp"
sha=$(git rev-parse origin/main)
# Ошибка в настройке Caddy положила бы сайт. Проверяем до выкладки: не годится, на сервере всё остаётся как было
caddy=$(sed -n 's/^ *image: \(caddy:.*\)/\1/p' "$tmp/deploy/compose.yaml")
ssh neirogonek "docker run --rm -i $caddy sh -c 'cat >/tmp/Caddyfile && caddy validate --adapter caddyfile --config /tmp/Caddyfile' 2>&1" <"$tmp/deploy/caddy/Caddyfile" >"$tmp/caddy.log" ||
  { cat "$tmp/caddy.log"; echo "Настройка Caddy с ошибкой, не выкладываю"; exit 1; }
rm "$tmp/caddy.log"
rsync -a --delete "$tmp/" "neirogonek:$to/src/"
ssh neirogonek "cd $to/src/deploy && docker compose up -d --build --remove-orphans && docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile && docker image prune -f >/dev/null && docker builder prune -f --max-used-space 2gb >/dev/null && docker compose ps"
# У домена бывает и второй адрес, вход через второй сервер (docs/second.md). Только что обновили главный: спрашиваем его в упор
at=$(ssh -G neirogonek 2>/dev/null | awk '$1 == "hostname" {print $2}')
case $at in *[!0-9.]* | "") only="" ;; *) only="--noproxy neirogonek.dorblustudio.ru --resolve neirogonek.dorblustudio.ru:443:$at" ;; esac
# shellcheck disable=SC2086
curl -fsS $only --retry 8 --retry-delay 2 --retry-all-errors -o /dev/null https://neirogonek.dorblustudio.ru/tv
tag="v$(date +%Y.%m.%d-%H%M%S)"
git tag "$tag" "$sha" && git push -q --no-verify origin "$tag" && echo "Выложено: $tag"
