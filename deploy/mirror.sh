#!/bin/bash
# Зеркала клипов: ещё машины, с которых гости берут песни, когда главному серверу не хватает канала. Сайт не перезапускается.
# Кто и что делает в новогоднюю ночь: docs/mirrors.md
#
#   deploy/mirror.sh add АДРЕС [МБИТ] [СВОЁ.ИМЯ]   чистый Debian 12 или 13 → готовое зеркало. Оборвалось: ту же команду ещё раз
#   deploy/mirror.sh status                        что с ними и сколько отдают
#   deploy/mirror.sh off [ИМЯ]                     клипы сразу снова отдаёт главный сервер. Обратно: on
#   deploy/mirror.sh drop [ИМЯ]                    убрать из списка насовсем, потом машину можно удалить у хостера
#   deploy/mirror.sh from ЧИСЛО                    с какого числа вечеров делить клипы, сейчас 100. 0: всегда, для репетиции
#   deploy/mirror.sh sync                          доложить новые песни, это делает и sync.sh
#
# На машину пускают только по паролю root: положите его в файл и передайте путь, MIRROR_PASSWORD_FILE=файл.
# МБИТ: сколько ей можно отдавать, без него 500. Берите половину от того, что обещает хостер
set -euo pipefail
cd "$(dirname "$0")/.."
# Дата файла с точкой, а не с запятой: иначе здешний список не сойдётся со списком машины
export LC_ALL=C.UTF-8
# Смотрим на зеркало так же, как гости: мимо прокси
unset http_proxy https_proxy all_proxy HTTP_PROXY HTTPS_PROXY ALL_PROXY
server=${MIRROR_SERVER:-neirogonek}
list=${MIRROR_LIST:-/srv/neirogonek/data/mirrors.json}
export MIRROR_SITE=${MIRROR_SITE:-https://neirogonek.dorblustudio.ru}
export SHOW_DATA=${SHOW_DATA:-$PWD/data}
clips=$SHOW_DATA/clips
streams=${MIRROR_STREAMS:-6}
say() { echo "$(date +%T) $*"; }
die() { echo "$*" >&2; exit 1; }
[ -d "$clips" ] || die "Клипов здесь нет ($clips): запускайте из основной папки проекта"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# ——— Список лежит на главном сервере, и только там ———
main() { ssh ${MIRROR_SSH:-} -o ConnectTimeout=10 "$server" "$@"; }
edit() {
  # Сначала прочитать, потом писать: оборвалось чтение, прежний список останется
  main "cat $list 2>/dev/null || true" >"$tmp/list" || die "Главный сервер не отвечает, список зеркал не изменён"
  bun deploy/mirror/list.ts "$@" <"$tmp/list" >"$tmp/list.new" || exit 1
  main "cat >$list.part && chmod 644 $list.part && mv $list.part $list" <"$tmp/list.new" || die "Список не записался, прежний цел"
}
rows() {
  main "cat $list 2>/dev/null || true" >"$tmp/list" || die "Главный сервер не отвечает"
  bun deploy/mirror/list.ts rows <"$tmp/list"
}

# ——— Машина ———
# aim АДРЕС[:ПОРТ]: дальше $m это вход на неё, одной командой
aim() {
  ip=${1%:*}
  local port=22 key
  [ "$ip" = "$1" ] || port=${1##*:}
  key=${MIRROR_KEY:-$(ssh ${MIRROR_SSH:-} -G "$server" 2>/dev/null | awk '$1 == "identityfile" {print $2; exit}')}
  key=${key/#\~/$HOME}
  [ -r "$key.pub" ] || die "Нет ключа $key.pub, передайте другой: MIRROR_KEY=файл"
  pub=$(cat "$key.pub")
  door=(-p "$port" -o StrictHostKeyChecking=accept-new -o ConnectTimeout=10 -o ServerAliveInterval=15 -o ServerAliveCountMax=3 -o LogLevel=ERROR)
  m=$tmp/m
  printf '#!/bin/sh\nexec ssh' >"$m"
  printf ' %q' ${MIRROR_SSH:-} "${door[@]}" -i "$key" -o IdentitiesOnly=yes -o BatchMode=yes "root@$ip" >>"$m"
  printf ' "$@"\n' >>"$m"
  chmod 700 "$m"
}
# Кладёт наш ключ, если его там ещё нет
enter() {
  "$m" true 2>"$tmp/why" && return
  local put="mkdir -p -m 700 ~/.ssh && echo '$pub' >>~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys"
  # Хостер мог положить другой наш ключ
  if ! ssh ${MIRROR_SSH:-} "${door[@]}" -o BatchMode=yes "root@$ip" "$put" 2>>"$tmp/why"; then
    [ -n "${MIRROR_PASSWORD_FILE:-}" ] || {
      cat "$tmp/why" >&2
      grep -q "HOST KEY\|Host key" "$tmp/why" && die "Систему там переустанавливали. Уберите старую запись: ssh-keygen -R $ip"
      die "По ключу не пускают. Есть пароль root: MIRROR_PASSWORD_FILE=файл $0 add $ip"
    }
    printf '#!/bin/sh\nexec cat %q\n' "$MIRROR_PASSWORD_FILE" >"$tmp/pass"
    chmod 700 "$tmp/pass"
    SSH_ASKPASS="$tmp/pass" SSH_ASKPASS_REQUIRE=force ssh ${MIRROR_SSH:-} "${door[@]}" -o PubkeyAuthentication=no \
      -o PreferredAuthentications=password,keyboard-interactive -o NumberOfPasswordPrompts=1 "root@$ip" "$put" ||
      die "Пароль не подошёл или вход под root закрыт"
  fi
  "$m" true || die "Ключ положили, а по нему всё равно не пускают"
}

# ——— Клипы ———
# В каком порядке везти. Не посчиталось: просто всё, что выложено на сервер
order() {
  bun deploy/mirror/order.ts 2>&1 | grep -xE '[A-Za-z0-9_-]{11}' >"$tmp/order" ||
    sed -n 's|^clips/\(.\{11\}\)\.mp4$|\1|p' "$SHOW_DATA/server/files" >"$tmp/order"
  [ -s "$tmp/order" ] || die "Не нашёл ни одной песни"
  # Номер клипа бывает и с дефиса: команда приняла бы его за ключ, отсюда -- и ./
  sed 's/$/.mp4/' "$tmp/order" | (cd "$clips" && xargs -d '\n' stat -L -c '%n %s %.9Y' -- 2>/dev/null) >"$tmp/want" || true
  [ -s "$tmp/want" ] || die "Не нашёл клипов в $clips"
}
have() { "$m" 'export LC_ALL=C; cd /srv/mirror/clips && ls | xargs -r -d "\n" stat -c "%n %s %.9Y" --'; }
missing() {
  have >"$tmp/have" || return 1
  grep -vxFf "$tmp/have" "$tmp/want" | cut -d' ' -f1 | sed 's|^|./|' >"$tmp/miss" || true
}
# Везём по три песни в несколько потоков. На место файл встаёт, только когда докачан целиком: в перечень половинка не попадёт
send() {
  local round
  "$m" 'rm -rf /srv/mirror/part/*'
  for round in 1 2 3 4 5 6; do
    missing && [ ! -s "$tmp/miss" ] && return 0
    [ "$round" = 1 ] || sleep 5
    M=$m DONE=$tmp/done xargs -d '\n' -n 3 -P "$streams" sh -c '
      tar -C "$0" --format=posix -chf - "$@" | "$M" "d=\$(mktemp -d /srv/mirror/part/XXXXXX) &&
        tar -C \$d --no-same-owner -xf - && chmod 644 \$d/* && mv \$d/* /srv/mirror/clips/ && rmdir \$d" && echo "$#" >>"$DONE"' \
      "$clips" <"$tmp/miss" 2>>"$tmp/why" || true
  done
  missing && [ ! -s "$tmp/miss" ]
}
lock() {
  mkdir -p "$SHOW_DATA/server"
  exec 9>"$SHOW_DATA/server/.mirror.lock"
  flock -w 60 9 || die "Песни на зеркала уже везёт другая команда"
}

# ——— Команды ———
add() {
  [ $# -ge 1 ] || die "Нужен адрес машины: $0 add АДРЕС [МБИТ] [СВОЁ.ИМЯ]"
  local ssh=${1#root@} mbit=${2:-500} own=${3:-}
  [[ $ssh =~ ^[0-9]+(\.[0-9]+){3}(:[0-9]+)?$ ]] || die "Адрес машины это четыре числа через точку, а не «$ssh»"
  [[ $mbit =~ ^[0-9]+$ ]] || die "Канал пишем числом, в мегабитах, а не «$mbit»"
  lock
  aim "$ssh"
  say "1. Вхожу на машину и считаю, какие песни везти первыми"
  order 9>&- &
  local counting=$!
  enter
  wait $counting || exit 1

  say "2. Ставлю Caddy, тот же, что на главном сервере"
  local image box magic names need
  image=$(sed -n 's/^ *image: \(caddy:.*\)/\1/p' deploy/compose.yaml)
  "$m" 'mkdir -p /etc/mirror'
  if ! "$m" "test -x /usr/local/bin/caddy"; then
    box=$(docker create "$image") || die "Не взял Caddy из $image: работает ли здесь Docker?"
    docker cp -q "$box:/usr/bin/caddy" "$tmp/caddy" 2>/dev/null
    docker rm "$box" >/dev/null
    gzip -1c "$tmp/caddy" | "$m" 'gunzip >/etc/mirror/caddy.part && mv /etc/mirror/caddy.part /etc/mirror/caddy'
  fi
  "$m" 'cat >/etc/mirror/Caddyfile' <deploy/mirror/Caddyfile
  magic=${ip//./-}
  names="$magic.sslip.io, $magic.nip.io${own:+, $own}"
  need=$(awk '{s += $2} END {print s + 2000000000}' "$tmp/want")
  "$m" "bash -s '$ip' '$names' $need" <deploy/mirror/setup.sh || die "Машина не подошла, причина выше"

  local total
  total=$(wc -l <"$tmp/want")
  say "3. Везу песни, их $total. Первыми те, что играют чаще"
  : >"$tmp/done"
  send &
  sending=$!
  # Прервали нас: перевозку тоже, доедут только начатые песни
  trap 'pkill -P $sending; kill $sending 2>/dev/null; rm -rf "$tmp"' EXIT

  say "4. Жду сертификат"
  local host='' try name till=$((SECONDS + 180))
  while [ -z "$host" ] && [ $SECONDS -lt $till ]; do
    # Своё имя лучше всех, за ним голый адрес: ему не нужен DNS. Имена sslip.io и nip.io ждём, только если на адрес не дают
    for name in $own "$ip" $([ $((till - SECONDS)) -gt 140 ] || echo "$magic.sslip.io $magic.nip.io"); do
      curl -fsS -m 4 --noproxy '*' --resolve "$name:443:$ip" -o /dev/null "https://$name/sent" 2>"$tmp/curl" && host=$name && break
    done
    [ -n "$host" ] || sleep 3
  done
  [ -n "$host" ] || {
    cat "$tmp/curl" >&2
    "$m" 'journalctl -u mirror --no-pager -o cat -n 5' >&2 || true
    die "Сертификат не дали. Что можно сделать, по порядку:
  1. Порты 80 и 443 закрыты у хостера: откройте их в его панели и повторите ту же команду
  2. Заведите своё имя: DNS-запись A с адресом $ip, потом $0 add $ssh $mbit ИМЯ
  3. Возьмите машину у другого хостера"
  }
  [ -z "$own" ] || [ "$host" = "$own" ] || say "   На $own сертификата пока нет: проверьте DNS-запись A с адресом $ip. Работаю как $host"

  say "5. Проверяю снаружи: $host"
  local clip='' version speed on=on
  for try in $(seq 60); do
    clip=$(have | cut -d. -f1 | grep -xFf - "$tmp/order" | head -1 || true)
    [ -z "$clip" ] || break
    sleep 2
  done
  [ -n "$clip" ] || { cat "$tmp/why" >&2; die "Ни одна песня не доехала. Повторите ту же команду, продолжит с этого места"; }
  version=$(bun -e 'const { version } = await import(process.argv[1]); console.log(version(process.argv[2]))' "$PWD/app/server/files.ts" "$clips/$clip.mp4")
  main "curl -fsS -m 10 -r 0-1 -o /dev/null 'https://$host/clip/$clip'" ||
    die "Главный сервер зеркало не видит. Подождите минуту и повторите ту же команду"
  if speed=$(curl -fsS -m 90 --noproxy '*' -D "$tmp/head" -o "$tmp/clip" -w '%{speed_download}' "https://$host/clip/$clip?v=$version"); then
    cmp -s "$tmp/clip" "$clips/$clip.mp4" || die "Песня пришла испорченной, зеркало не включаю"
    grep -qi '^access-control-allow-origin: \*' "$tmp/head" && grep -qi 'max-age=2592000' "$tmp/head" ||
      { cat "$tmp/head" >&2; die "Ответ не такой, как у главного сервера, зеркало не включаю"; }
    say "   Песня пришла целой, $(awk "BEGIN {printf \"%.0f\", $speed * 8 / 1e6}") Мбит/с"
  else
    on=off
  fi

  edit add "$host" "$ssh" "$mbit" "$on"
  name=$(bun deploy/mirror/list.ts rows <"$tmp/list.new" | awk -v s="$ssh" '$3 == s {print $1}')
  if [ "$on" = on ]; then
    say "6. Зеркало $name в работе: сайт заметит его секунд через 15. Песни ещё едут, команду не прерывайте"
  else
    say "6. ВНИМАНИЕ: главный сервер зеркало видит, а отсюда песня не скачалась. У гостей с таким же провайдером будет так же,
   их клипы отдаст главный сервер. Зеркало записал выключенным. Лучше взять машину у другого хостера.
   Всё равно включить: $0 on $name"
  fi
  while kill -0 $sending 2>/dev/null; do
    sleep "${MIRROR_TICK:-20}"
    say "   Доехало $(awk '{s += $1} END {print s + 0}' "$tmp/done") песен"
  done
  wait $sending || { tail -3 "$tmp/why" >&2; die "Доехали не все песни, остальные отдаёт главный сервер. Повторите ту же команду, продолжит с этого места"; }
  say "7. Все песни на месте"
  "$m" 'ufw status 2>/dev/null | grep -q "Status: active"' && say "   Стена стоит" ||
    say "   Стена ещё ставится: система обновляется сама и держит apt. Проверить позже: $0 status"
  status
}

status() {
  local name host ssh mbit on said
  rows >"$tmp/rows"
  [ -s "$tmp/rows" ] || { echo "Зеркал нет, все клипы отдаёт главный сервер"; return; }
  while read -r name host ssh mbit on; do
    said=$(curl -fsS -m 8 --noproxy '*' -o /dev/null "https://$host/sent" 2>&1 && echo "отсюда видно") || said="ОТСЮДА НЕ ВИДНО"
    aim "$ssh"
    "$m" 'ufw status 2>/dev/null | grep -q "Status: active"' </dev/null 2>/dev/null || said="$said, СТЕНЫ НЕТ или не войти"
    echo "   $name: https://$host, до $mbit Мбит/с, $on, $said"
  done <"$tmp/rows"
  echo "Что видит сайт:"
  bun deploy/mirror/list.ts seen || true
}

sync() {
  local name host ssh rest bad=0
  rows >"$tmp/rows"
  [ -s "$tmp/rows" ] || return 0
  lock
  order
  while read -r name host ssh rest; do
    aim "$ssh"
    if send </dev/null; then echo "   $name: все песни на месте"; else bad=1; echo "   $name: доехало не всё, остальное отдаёт главный сервер"; fi
  done <"$tmp/rows"
  return $bad
}

case ${1:-} in
add | status | sync) "$@" ;;
on | off) edit turn ${2:-} "$1" && echo "Готово, сайт заметит это секунд за десять" ;;
drop) edit drop ${2:-} && echo "Готово. Песни теперь отдаёт главный сервер, машину можно удалить у хостера минут через пять" ;;
from) edit from "${2:?Нужно число вечеров}" && echo "Готово" ;;
*) sed -n '2,/^set /{/^set /d;s/^# \{0,1\}//;p}' "$0" ;;
esac
