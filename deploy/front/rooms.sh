#!/bin/bash
# Работает на второй машине: ставит deploy/front.sh. Раз в десять секунд забирает с главного вечера гостей,
# чтобы запас (deploy/second.sh) отставал на секунды, а не на минуты. Ключ на главном умеет только читать его data.
# Пока здесь работает приложение, ничего не трогаем: тогда вечера ведёт оно.
set -u
. /etc/mirror/front/env
to=/srv/neirogonek/data
via="ssh -i /root/.ssh/neirogonek-pull -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=8 -o ServerAliveInterval=5 -o ServerAliveCountMax=2 -o ControlMaster=auto -o ControlPath=/run/neirogonek-pull.sock -o ControlPersist=120 -o StrictHostKeyChecking=accept-new"
n=0
while :; do
  if [ -z "$(docker ps -q --filter name=neirogonek-app --filter status=running 2>/dev/null)" ]; then
    # Файл вечера пишется целиком и переименованием (app/server/files.ts): половинку не заберём
    if timeout 60 rsync -a --delete --exclude='*.tmp' --chown=1000:1000 -e "$via" "root@$FRONT_UP:rooms/" "$to/rooms/" 2>/run/neirogonek-rooms.why; then
      date +%s >/srv/neirogonek/synced
      timeout 30 rsync -a --chown=1000:1000 -e "$via" "root@$FRONT_UP:sms.json" "$to/sms.json" 2>/dev/null
      # База: готовая копия, которую раз в десять минут снимает sync.sh copy. Живую базу простым копированием не берём
      if [ $((n % 30)) = 0 ] && timeout 120 rsync -a -e "$via" "root@$FRONT_UP:copy.db" "$to/copy.db.new" 2>/dev/null &&
        ! cmp -s "$to/copy.db.new" "$to/show.db"; then
        rm -f "$to/show.db-wal" "$to/show.db-shm"
        cp -p "$to/copy.db.new" "$to/show.db.part" && chown 1000:1000 "$to/show.db.part" && mv "$to/show.db.part" "$to/show.db"
      fi
    fi
  fi
  n=$((n + 1))
  sleep 10
done
