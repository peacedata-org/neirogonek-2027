#!/bin/sh
# Пуш в main сам обновляет сервер и этот компьютер. Зовёт его .git/hooks/pre-push, передаёт на вход строки git как есть.
# Работает в фоне и пушу не мешает, журнал в data/deploy.log.
[ "${1:-}" = run ] || {
  zero=0000000000000000000000000000000000000000
  while read -r _ sha ref _; do
    [ "$ref" = refs/heads/main ] && [ "$sha" != $zero ] || continue
    root=$(cd "$(git rev-parse --git-common-dir)/.." && pwd)
    # Отдельной задачей пользователя: закрытый терминал или агент её не оборвёт
    systemd-run --user --quiet --collect --setenv=PATH="$PATH" \
      sh -c 'exec "$0/deploy/on-push.sh" run "$1" >>"$0/data/deploy.log" 2>&1' "$root" "$sha"
  done
  exit 0
}
cd "$(dirname "$0")/.." || exit 1
tell() { echo "$1"; notify-send -a Нейрогонёк "Нейрогонёк" "$1" 2>/dev/null; }
echo "=== $(date '+%F %T') $2"
# Хук срабатывает до пуша: ждём, пока коммит окажется в main. Не оказался, значит пуш не прошёл
for i in $(seq 40); do
  git fetch -q origin main && git merge-base --is-ancestor "$2" origin/main && break
  [ "$i" = 40 ] && { echo "Пуш не дошёл, ничего не выкладываю"; exit 1; }
  sleep 3
done
# В новогодний вечер, с 18:00 31 декабря до 10:00 1 января по Москве, эфир не трогаем
case $(TZ=Europe/Moscow date +%m-%d_%H) in
12-31_1[89] | 12-31_2* | 01-01_0*)
  deploy/sync.sh copy
  tell "Новогодний вечер: код не выкладываю. Если очень надо, ./deploy/sync.sh"
  exit
  ;;
esac
if deploy/sync.sh; then tell "Выложено на сервер и дома"; else tell "Выложилось не всё, смотри data/deploy.log"; fi
