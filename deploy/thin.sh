#!/bin/sh
# Прореживает копии: за последние сутки все, дальше по одной, последней, на каждый день, всего 30 дней.
set -eu
cd "$1"
day=$(date -d '24 hours ago' +%Y-%m-%d_%H-%M-%S)
month=$(date -d '30 days ago' +%Y-%m-%d_%H-%M-%S)
kept=
# От новых к старым: первая встреченная за день и есть последняя
ls -1d 20??-??-??_??-??-?? | sort -r | while read -r copy; do
  if expr "$copy" \> "$day" >/dev/null; then continue; fi
  if expr "$copy" \> "$month" >/dev/null && [ "${copy%_*}" != "$kept" ]; then
    kept=${copy%_*}
    continue
  fi
  rm -rf "./$copy"
done
