#!/bin/bash
# Работает на второй машине: ставит deploy/front.sh. Раз в десять секунд забирает с главного вечера гостей:
# довозит то, что пропустила живая связь (deploy/front/relay.ts), и убирает удалённые. Она же включает и гасит приёмник. Ключ на главном умеет только читать его data.
# Пока здесь работает приложение, ничего не трогаем: тогда вечера ведёт оно.
set -u
. /etc/mirror/front/env
to=/srv/neirogonek/data
ssh="ssh -i /root/.ssh/neirogonek-pull -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=8 -o ServerAliveInterval=5 -o ServerAliveCountMax=2 -o StrictHostKeyChecking=accept-new"
via="$ssh -o ControlMaster=auto -o ControlPath=/run/neirogonek-pull.sock -o ControlPersist=120"
# Всё, что едет долго: в стороне и своим соединением, вечера его не ждут
carry() {
  # Новые и заменённые клипы эфира: запись полуночи, песня с правкой. Иначе гость, вошедший через эту машину, ждал бы
  # их с главного через дверь, а заменённую песню получил бы старой
  timeout 1800 rsync -a --modify-window=-1 --chmod=F644 -e "$ssh" "root@$FRONT_UP:clips/" /srv/mirror/clips/
  # Запасу сайта те же клипы жёсткими ссылками, места они не занимают
  rsync -a --modify-window=-1 --link-dest=/srv/mirror/clips /srv/mirror/clips/ "$to/clips/"
  # Остальное, что главный пишет по ходу эфира и без чего запас поднялся бы другим: тайная добавка к отпечаткам гостей,
  # описание записи к полуночи, клипы гостей по ссылке, голос. Сначала мелкое, потом всё. Вечера, базу и чат везёт цикл ниже,
  # настройки и список зеркал у запаса свои, geo приложение скачает само
  for size in --max-size=2m --max-size=4g; do
    timeout 1800 rsync -a $size --chown=1000:1000 -e "$ssh" --exclude=/clips --exclude=/rooms --exclude='/show.db*' --exclude=/copy.db \
      --exclude=/sms.json --exclude='/mirrors*' --exclude=/.running --exclude=/.env --exclude=/deploy.env --exclude=/geo \
      --exclude='/links/.*/' --exclude='*.tmp' --exclude='*.part' "root@$FRONT_UP:./" "$to/"
  done
}
n=0
while :; do
  # Если Docker не ответил, подменять данные приложения нельзя.
  app=$(docker ps -q --filter name=neirogonek-app) || { sleep 10; continue; }
  if [ -n "$app" ]; then
    # Здесь заработало приложение: вечера теперь его, приёмник по живой связи тоже молчит
    docker stop -t 2 neirogonek-rooms-take >/dev/null 2>&1
  else
    [ -n "$(docker ps -q --filter name=neirogonek-rooms-take --filter status=running)" ] || docker start neirogonek-rooms-take >/dev/null 2>&1
    # Файл вечера пишется целиком и переименованием (app/server/files.ts): половинку не заберём
    if timeout 60 rsync -a --delete --exclude='*.tmp' --exclude='.*.live' --chown=1000:1000 -e "$via" "root@$FRONT_UP:rooms/" "$to/rooms/" 2>/run/neirogonek-rooms.why; then
      date +%s >/srv/neirogonek/synced
      timeout 30 rsync -a --chown=1000:1000 -e "$via" "root@$FRONT_UP:sms.json" "$to/sms.json" 2>/dev/null
      # Раз в минуту; что не изменилось, не едет. Второй раз, пока идёт первый, не начинаем
      [ $((n % 6)) != 3 ] || (flock -n 9 || exit 0; carry) 9>/run/neirogonek-clips.lock 2>/run/neirogonek-clips.why &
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
