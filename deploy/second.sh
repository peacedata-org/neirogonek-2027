#!/bin/bash
# Второй сервер: запас всего сайта на случай, если главный умер. Что и когда нажимать: docs/second.md
# Клипы гостям он отдаёт как зеркало, это deploy/mirror.sh. Здесь только запас: код, образ, песни, настройки и вечера.
# Приложение на нём ОСТАНОВЛЕНО и гостей не видит: вечер живёт в памяти одного приложения, второе разорвало бы
# телевизор и пульт. Запускает его только человек, когда главного больше нет: docs/second.md, «Главный умер».
#
#   deploy/second.sh code     код из origin/main и образ, тот же, что уехал бы на главный
#   deploy/second.sh data     песни, реплики и настройки: с домашнего компьютера, канал главного не занимаем
#   deploy/second.sh sync     свежие вечера и база из последней копии data/server. Раз в десять минут: second.sh timer
#   deploy/second.sh check    запас поднимается и отвечает; гости его не видят. Потом снова остановлен
#   deploy/second.sh cert     сертификат сайта с главного; code зовёт сам, если его там нет
#   deploy/second.sh status   что там лежит и насколько оно свежее
#   deploy/second.sh timer [off]
#
# Машина: ssh-имя neirogonek-msk, другое: SECOND=имя. Ставит её deploy/setup.sh
set -euo pipefail
cd "$(dirname "$0")/.."
export LC_ALL=C.UTF-8
second=${SECOND:-neirogonek-msk}
main=${MIRROR_SERVER:-neirogonek}
site=${SECOND_SITE:-neirogonek.dorblustudio.ru}
data=${SHOW_DATA:-$PWD/data}
[[ $site =~ ^[a-zA-Z0-9.-]+$ ]] || { echo "Неверное имя сайта" >&2; exit 1; }
to=/srv/neirogonek
say() { echo "$(date +%T) $*"; }
die() { echo "$*" >&2; exit 1; }
far() { ssh -o ConnectTimeout=10 -o ServerAliveInterval=10 -o BatchMode=yes "$second" "$@"; }
where() { ssh -G "$1" 2>/dev/null | awk '$1 == "hostname" {print $2}'; }
[ -d "$data/server" ] || die "Копий сервера здесь нет ($data/server): запускайте из основной папки проекта"
# Перепутали бы имена, и всё ниже легло бы на живой эфир
[ -n "$(where "$second")" ] && [ "$(where "$second")" != "$(where "$main")" ] && [ "$(where "$second")" != "$second" ] ||
  die "Не знаю машину «$second»: заведите её в ~/.ssh/config, и она не должна быть главным сервером"
compose="cd $to/src/deploy && docker compose"
# Работает ли там приложение. Тогда вечера ведёт оно, и подкладывать ему файлы нельзя
alive() {
  local ids
  ids=$(far "docker ps -q --filter label=com.docker.compose.project=neirogonek --filter label=com.docker.compose.service=app") ||
    die "Не удалось проверить, остановлено ли приложение на втором сервере"
  [ -n "$ids" ]
}
idle() { ! alive || die "На втором сервере работает приложение: он уже ведёт эфир или идёт проверка. Ничего не трогаю"; }
last() { ls -1d "$data"/server/20* 2>/dev/null | tail -1; }
lock() {
  exec 7>"$data/server/.second.lock"
  flock -w "${1:-600}" 7 || die "Второй сервер уже занят другой командой"
}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
# Один поток туда идёт на полутора мегабитах: хостер режет входящие по соединениям, а соединения складываются.
# Поэтому всё большое везём пачками во много потоков, как песни в deploy/mirror.sh
streams=${SECOND_STREAMS:-8}
# haul ОТКУДА КУДА <список путей: везёт то, чего там нет или что отличается размером и датой. Дата до наносекунды:
# по ней приложение узнаёт версию клипа (app/server/files.ts)
haul() {
  local from=$1 into=$2 round batch=64 attempt
  [ "$into" != "$to/ship" ] || batch=1
  cat >"$tmp/list" || return 1
  (cd "$from" && xargs -r -d '\n' stat -L -c '%n %s %.9Y' -- 2>/dev/null) <"$tmp/list" >"$tmp/want" || { echo "Не удалось прочитать список исходных файлов" >&2; return 1; }
  for round in 1 2 3 4 5; do
    # После пачки соединений sshd может временно отказывать. Без описи нельзя считать, что там пусто.
    for attempt in 1 2 3; do
      far "mkdir -p $into && cd $into && xargs -r -d '\n' stat -c '%n %s %.9Y' -- 2>/dev/null; rc=\$?; [ \$rc = 0 ] || [ \$rc = 123 ]" <"$tmp/list" >"$tmp/have" && break
      [ "$attempt" -lt 3 ] || return 1
      sleep 10
    done
    grep -vxFf "$tmp/have" "$tmp/want" | sed 's/ [0-9]* [0-9.]*$//' >"$tmp/miss" || true
    [ -s "$tmp/miss" ] || return 0
    [ "$round" -lt 5 ] || break
    say "   Везу файлов: $(wc -l <"$tmp/miss"), потоков: $streams"
    # Код 255 от ssh останавливает всю очередь xargs. Повторить надо только пропущенные пачки.
    FROM=$from INTO=$into SECOND=$second xargs -d '\n' -n "$((round < 3 ? batch : 1))" -P "$streams" sh -c '
      tar -C "$FROM" --format=posix -chf - -- "$@" |
        ssh -o BatchMode=yes -o ConnectTimeout=15 -o ServerAliveInterval=10 "$SECOND" "tar -C $INTO --no-same-owner -xf -" || exit 1' sh <"$tmp/miss" 2>>"$tmp/why" || true
  done
  tail -3 "$tmp/why" >&2
  return 1
}

code() {
  lock 3600
  idle
  local src=$tmp/src id
  mkdir "$src"
  deploy/stage.sh "$src"
  say "Код: $(cat "$src/app/version")"
  far "mkdir -p $to/src $to/secrets $to/data/clips $to/data/karaoke"
  rsync -a --delete "$src/" "$second:$to/src/"
  # Образ собираем здесь, из того же кода, и везём готовым: сборка там тянула бы гигабайт по тонкой входящей.
  # Тег версии не ставим: по нему sync.sh решает, что главный уже обновлён
  docker build -q -f "$src/deploy/Dockerfile" -t neirogonek-second-app "$src" >/dev/null
  id=$(docker image inspect -f '{{.Id}}' neirogonek-second-app)
  if [ "$(far "docker image inspect -f '{{.Id}}' neirogonek-app 2>/dev/null" || true)" = "$id" ]; then
    say "Образ там уже этот"
  else
    local caddy
    caddy=$(sed -n 's/^ *image: \(caddy:.*\)/\1/p' "$src/deploy/compose.yaml")
    docker image inspect "$caddy" >/dev/null 2>&1 || docker pull -q "$caddy" >/dev/null
    say "Везу образ"
    mkdir "$tmp/ship"
    docker save neirogonek-second-app "$caddy" | gzip -1 | split -b 8M -d -a 4 - "$tmp/ship/p"
    far "rm -rf $to/ship"
    ls "$tmp/ship" | haul "$tmp/ship" "$to/ship" || die "Образ доехал не весь, повторите ту же команду"
    [ "$(cat "$tmp/ship"/p* | sha256sum)" = "$(far "cat $to/ship/p* | sha256sum")" ] || die "Образ доехал битым, повторите ту же команду"
    # Образ ехал минуты: за это время запас могли поднять по аварии. Тогда его контейнеры не трогаем
    idle
    far "cat $to/ship/p* | gunzip | docker load >/dev/null && rm -rf $to/ship && docker tag neirogonek-second-app neirogonek-app"
    rm -rf "$tmp/ship"
  fi
  # На чистой машине Compose читает env_file ещё до создания тома Caddy. Настройки привезёт data.
  far "[ -e $to/data/deploy.env ] || touch $to/data/deploy.env"
  idle
  # Прежние образы без имени убираем, как push.sh на главном. Занятый приёмником вечеров prune не тронет
  far "$compose create --no-build && docker image prune -f >/dev/null && docker images --format '{{.Repository}} {{.ID}} {{.Size}}' neirogonek-app"
  far "[ -n \"\$(find $vault -name '$site.crt' 2>/dev/null)\" ]" || cert
}

# Сертификат сайта и учётная запись Let's Encrypt с главного. С ними запас открывается под тем же именем сразу, а не ждёт
# нового сертификата, пока гости смотрят на ошибку. Ключ идёт из машины в машину, на диск этого компьютера не ложится
vault=/var/lib/docker/volumes/neirogonek_caddy/_data
cert() {
  far "[ -d $vault ]" || die "Тома Caddy там ещё нет: сначала second.sh code"
  ssh -o ConnectTimeout=10 "$main" "tar -C $vault -cf - caddy/certificates caddy/acme" | far "tar -C $vault -xpf -" ||
    die "Сертификат не доехал: главный не отвечает? Повторите: second.sh cert"
  say "Сертификат сайта: до $(far "openssl x509 -in \$(find $vault -name '$site.crt' | head -1) -noout -enddate" | cut -d= -f2)"
}

data() {
  lock 7200
  idle
  local from
  from=$(last)
  [ -s "$data/server/files" ] && [ -n "$from" ] || die "Нет списка песен или копии сервера: сначала ./deploy/sync.sh copy"
  far "mkdir -p $to/src $to/secrets $to/data/clips $to/data/karaoke"
  # Песни зеркала и песни сайта это одни и те же файлы: жёсткие ссылки, второй раз не везём и места не занимаем
  far "[ ! -d /srv/mirror/clips ] || { cd /srv/mirror/clips && cp -ln -- ./*.mp4 $to/data/clips/ 2>/dev/null; true; }"
  say "Песни, слова и обложки: $(awk 'END {print NR}' "$data/server/files") файлов"
  haul "$data" "$to/data" <"$data/server/files" || die "Доехало не всё, повторите ту же команду"
  say "Реплики Аркадия"
  if [ -d "$data/phrases" ]; then
    (cd "$data" && find phrases -type f) | haul "$data" "$to/data" || die "Реплики доехали не все, повторите ту же команду"
    # Старые записи убираем, новое уже там
    rsync -a --delete "$data/phrases/" "$second:$to/data/phrases/"
  fi
  say "Настройки, как на главном: $(basename "$from")"
  # .running не везём: по нему приложение решило бы, что упало. Список зеркал тоже: зеркало тут сама эта машина
  (cd "$from" && for f in .env deploy.env opener.mp4 tips.txt; do [ ! -e "$f" ] || echo "$f"; done) | haul "$from" "$to/data" ||
    die "Настройки не доехали, повторите ту же команду"
  far "chown -R 1000:1000 $to/data && chmod 700 $to/data && { [ ! -d /srv/mirror/clips ] || { cd $to/data/clips && cp -ln -- ./*.mp4 /srv/mirror/clips/ 2>/dev/null; true; }; }; du -sh $to/data | cut -f1"
  rooms
}

# Вечера, база и чат из последней копии. Копию с главного снимает sync.sh copy, сами к нему не ходим
rooms() {
  local from
  from=$(last)
  [ -n "$from" ] && [ -s "$from/copy.db" ] || die "Нет свежей копии сервера: ./deploy/sync.sh copy"
  idle
  # Вечера, базу и чат вторая машина уже забирает с главного сама, раз в секунды (deploy/front/rooms.sh). Копия отсюда
  # старше: ею свежее не затираем
  # Только подтверждённая остановка разрешает заменить свежие файлы домашней копией.
  local state
  state=$(far "systemctl show -p ActiveState --value neirogonek-rooms") || die "Не удалось проверить подвоз вечеров"
  if [ "$state" = active ]; then
    say "Вечера вторая машина забирает с главного сама: копию отсюда не везу"
    return 0
  fi
  [ "$state" = inactive ] || die "Подвоз вечеров: $state, копию не везу"
  # В первый раз там пусто: пачками, как всё большое. Потом rsync довозит изменившееся и убирает лишнее
  (cd "$from" && find rooms -type f) | haul "$from" "$to/data" || true
  rsync -a --delete "$from/rooms/" "$second:$to/data/rooms/"
  [ ! -e "$from/sms.json" ] || rsync -a "$from/sms.json" "$second:$to/data/sms.json"
  # База целиком и под своим именем: половинка рядом со старым журналом не дала бы приложению запуститься
  rsync -a "$from/copy.db" "$second:$to/data/show.db.new"
  far "cd $to/data && rm -f show.db-wal show.db-shm && mv show.db.new show.db && chown -R 1000:1000 rooms show.db && { [ ! -e sms.json ] || chown 1000:1000 sms.json; } && date +%s >$to/synced"
  say "Вечера на втором сервере: $(basename "$from"), файлов $(ls "$from/rooms" | wc -l)"
}

sync() {
  lock 60
  rooms
}

# Поднимаем приложение без Caddy: наружу оно не смотрит (127.0.0.1:2028), порты зеркала не трогает
check() {
  lock
  idle
  local bad=0 took
  far "[ -s $to/data/deploy.env ] && [ -d $to/src/deploy ]" || die "Запас не собран: сначала second.sh code и second.sh data"
  say "Запускаю приложение, гости его не видят"
  trap 'far "$compose stop app >/dev/null && rm -f $to/data/.running" || echo "Проверьте остановку приложения на $second" >&2; rm -rf "$tmp"' EXIT
  took=$(far "s=\$(date +%s); $compose up -d --no-build --no-deps app >/dev/null 2>&1; for i in \$(seq 120); do curl -fsS -m 3 -o /dev/null http://127.0.0.1:2028/tv 2>/dev/null && break; sleep 1; done; echo \$((\$(date +%s) - s))")
  if far "curl -fsS -m 5 -o /dev/null http://127.0.0.1:2028/tv"; then say "   Страница эфира отвечает, от запуска $took с"; else
    bad=1
    say "   ПЛОХО: за две минуты не ответило"
    far "$compose logs --tail 20 app" || true
  fi
  far "curl -fsS -m 5 -o /dev/null -H 'Host: $site' http://127.0.0.1:2028/pc" && say "   Эфир для компьютера отвечает" || bad=1
  far "$compose logs --tail 400 app 2>&1 | grep -ciE 'error|ошибк' || true" | sed 's/^/   Строк с ошибками в журнале: /'
  far "$compose stop app >/dev/null && rm -f $to/data/.running"
  trap 'rm -rf "$tmp"' EXIT
  alive && die "Приложение не остановилось: ssh $second, docker compose stop app"
  say "   Остановил. Вечера проверки сотрёт следующий sync"
  # Сертификат главного: с ним запас открывается под тем же именем сразу, не дожидаясь нового
  local till
  till=$(far "f=\$(find $vault -name '$site.crt' 2>/dev/null | head -1); [ -n \"\$f\" ] && openssl x509 -in \"\$f\" -noout -enddate" 2>/dev/null | cut -d= -f2 || true)
  [ -n "$till" ] && say "   Сертификат на месте, до $till" || { bad=1; say "   ПЛОХО: сертификата сайта нет, см. docs/second.md"; }
  return $bad
}

status() {
  local now
  now=$(date +%s)
  far "echo \"Машина: \$(nproc) ядра, память \$(free -m | awk '/^Mem/{print \$2}') МБ, диск свободно \$(df -h --output=avail /srv | tail -1 | tr -d ' ')\"
    echo \"Стена: \$(ufw status 2>/dev/null | head -1)\"
    echo \"Код: \$(cat $to/src/app/version 2>/dev/null || echo нет)\"
    echo \"Образ: \$(docker images --format '{{.ID}} {{.CreatedSince}}' neirogonek-app 2>/dev/null | head -1)\"
    echo \"Песен: \$(ls $to/data/clips 2>/dev/null | wc -l), вечеров: \$(ls $to/data/rooms 2>/dev/null | wc -l)\"
    echo \"Вечера привезены: \$([ -e $to/synced ] && echo \$(( ($now - \$(cat $to/synced)) / 60 )) мин назад || echo 'ещё не привозили')\"
    echo \"Приложение: \$(docker ps --filter name=neirogonek-app --format '{{.Status}}' | grep . || echo 'остановлено, как и должно быть')\"
    echo \"Зеркало: \$(systemctl is-active mirror 2>/dev/null || true)\""
}

# Раз в десять минут, следом за копией с главного (deploy/timer.sh). Свой юнит: тот сегодня не трогаем
timer() {
  local unit=neirogonek-second dir=$HOME/.config/systemd/user
  if [ "${1:-}" = off ]; then
    systemctl --user disable --now $unit.timer 2>/dev/null || true
    rm -f "$dir/$unit.timer" "$dir/$unit.service"
    systemctl --user daemon-reload
    echo "Выключен"
    return
  fi
  mkdir -p "$dir"
  printf '[Unit]\nDescription=Нейрогонёк: вечера на второй сервер\n\n[Service]\nType=oneshot\nEnvironment=SHOW_DATA=%s PATH=%s\nExecStart=%s/deploy/second.sh sync\n' "$data" "$PATH" "$PWD" >"$dir/$unit.service"
  printf '[Unit]\nDescription=Нейрогонёк: вечера на второй сервер, раз в 10 минут\n\n[Timer]\nOnCalendar=*:03/10\nPersistent=false\n\n[Install]\nWantedBy=timers.target\n' >"$dir/$unit.timer"
  systemctl --user daemon-reload
  systemctl --user enable --now $unit.timer
  echo "Включён: journalctl --user -u $unit"
}

case ${1:-} in
code | data | sync | check | cert | status | timer) "$@" ;;
*) sed -n '2,/^set /{/^set /d;s/^# \{0,1\}//;p}' "$0" ;;
esac
