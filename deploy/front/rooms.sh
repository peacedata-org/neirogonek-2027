#!/bin/bash
# Работает на второй машине: ставит deploy/front.sh. Раз в десять секунд забирает с главного вечера гостей:
# довозит то, что пропустила живая связь (deploy/front/relay.ts), и убирает удалённые. Она же включает и гасит приёмник. Ключ на главном умеет только читать его data.
# Пока здесь работает приложение, ничего не трогаем: тогда вечера ведёт оно.
set -u
. /etc/mirror/front/env
to=/srv/neirogonek/data
ssh="ssh -i /root/.ssh/neirogonek-pull -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=8 -o ServerAliveInterval=5 -o ServerAliveCountMax=2 -o StrictHostKeyChecking=accept-new"
via="$ssh -o ControlMaster=auto -o ControlPath=/run/neirogonek-pull.sock -o ControlPersist=120"
n=0
while :; do
  if [ -n "$(docker ps -q --filter name=neirogonek-app --filter status=running 2>/dev/null)" ]; then
    # Здесь заработало приложение: вечера теперь его, приёмник по живой связи тоже молчит
    docker stop -t 2 neirogonek-rooms-take >/dev/null 2>&1
  else
    [ -n "$(docker ps -q --filter name=neirogonek-rooms-take --filter status=running)" ] || docker start neirogonek-rooms-take >/dev/null 2>&1
    # Файл вечера пишется целиком и переименованием (app/server/files.ts): половинку не заберём
    if timeout 60 rsync -a --delete --exclude='*.tmp' --exclude='.*.live' --chown=1000:1000 -e "$via" "root@$FRONT_UP:rooms/" "$to/rooms/" 2>/run/neirogonek-rooms.why; then
      date +%s >/srv/neirogonek/synced
      timeout 30 rsync -a --chown=1000:1000 -e "$via" "root@$FRONT_UP:sms.json" "$to/sms.json" 2>/dev/null
      # Новые и заменённые клипы эфира: запись полуночи, песня с правкой. Иначе гость, вошедший через эту машину, ждал бы
      # их с главного через дверь, а заменённую песню получил бы старой. Раз в минуту; что не изменилось, не едет.
      # В стороне и своим соединением: клип едет минутами, вечера его не ждут. Второй раз, пока идёт первый, не начинаем
      [ $((n % 6)) != 3 ] || flock -n /run/neirogonek-clips.lock timeout 1800 rsync -a --chmod=F644 -e "$ssh" "root@$FRONT_UP:clips/" /srv/mirror/clips/ 2>/run/neirogonek-clips.why &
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
