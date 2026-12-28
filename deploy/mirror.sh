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
# Прокси нужен, только если прямой вход по ssh режут: см. brisk
proxy=${ALL_PROXY:-${all_proxy:-${HTTPS_PROXY:-${https_proxy:-}}}}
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
sending=''
tidy() {
  # Прервали посреди перевозки: её тоже, доедут только начатые песни
  [ -z "$sending" ] || { pkill -P "$sending" || true; kill "$sending" 2>/dev/null || true; }
  rm -rf "$tmp"
}
trap tidy EXIT

# ——— Список лежит на главном сервере, и только там ———
main() { ssh ${MIRROR_SSH:-} -o ConnectTimeout=10 -o ServerAliveInterval=10 "$server" "$@"; }
fetch() { main "[ ! -e $list ] || cat $list" >"$tmp/list" || die "Главный сервер не отвечает, список зеркал не изменён"; }
# Прочитать и записать подряд: две команды разом вернули бы то, что убрала другая. Замок свой, не тот, под которым везут песни:
# off срабатывает сразу и посреди add
edit() {
  mkdir -p "$SHOW_DATA/server"
  exec 8>"$SHOW_DATA/server/.mirrors-list.lock"
  flock -w 60 8 || die "Список зеркал держит другая команда"
  fetch
  bun deploy/mirror/list.ts "$@" <"$tmp/list" >"$tmp/list.new" 8>&- || exit 1
  # Связь оборвалась на полпути: сумма не сойдётся, и прежний список останется
  local sum
  sum=$(sha256sum <"$tmp/list.new")
  main "t=\$(mktemp $list.XXXXXX) && cat >\$t && [ \"\$(sha256sum <\$t)\" = '$sum' ] && chmod 644 \$t && mv \$t $list || { rm -f \"\$t\"; exit 1; }" \
    <"$tmp/list.new" || die "Список не записался, прежний цел"
  exec 8>&-
}
rows() {
  fetch
  bun deploy/mirror/list.ts rows <"$tmp/list"
}

# ——— Машина ———
# aim АДРЕС[:ПОРТ] [КЛЮЧИ_SSH]: дальше $m это вход на неё, одной командой
aim() {
  target=$1
  ip=${1%:*}
  local port=22 key
  [ "$ip" = "$1" ] || port=${1##*:}
  key=${MIRROR_KEY:-$(ssh ${MIRROR_SSH:-} -G "$server" 2>/dev/null | awk '$1 == "identityfile" {print $2; exit}')}
  key=${key/#\~/$HOME}
  [ -r "$key.pub" ] || die "Нет ключа $key.pub, передайте другой: MIRROR_KEY=файл"
  pub=$(cat "$key.pub")
  door=("${@:2}" -p "$port" -o StrictHostKeyChecking=accept-new -o ConnectTimeout=10 -o ServerAliveInterval=15 -o ServerAliveCountMax=3 -o LogLevel=ERROR)
  m=$tmp/m
  printf '#!/bin/sh\nexec ssh' >"$m.part"
  printf ' %q' ${MIRROR_SSH:-} "${door[@]}" -i "$key" -o IdentitiesOnly=yes -o BatchMode=yes "root@$ip" >>"$m.part"
  printf ' "$@"\n' >>"$m.part"
  chmod 700 "$m.part"
  mv "$m.part" "$m"
  # Гость смотрит без VPN. Если здесь всё идёт через него, на зеркало глядим мимо: через саму сетевую карту
  near=()
  if [[ $(ip -4 route get "$ip" 2>/dev/null) =~ dev\ (tun|wg|ppp) ]]; then
    local card
    card=$(ip -4 route show default | grep -oP 'dev \K\S+' | grep -vE '^(tun|wg|ppp)' | head -1 || true)
    [ -z "$card" ] || near=(--interface "$card")
  fi
}
look() { curl --noproxy '*' "${near[@]}" "$@"; }
# Другой путь: через здешний прокси
detour() {
  [ -n "$proxy" ] && command -v nc >/dev/null || return 1
  local kind=connect
  [[ $proxy != socks* ]] || kind=5
  aim "$target" -o "ProxyCommand=nc -X $kind -x ${proxy##*/} %h %p"
}
# Прямой ssh за границу провайдеры режут в сотни раз. Пробуем 30 МБ за восемь секунд одним потоком: таких потом шесть, на 13 ГБ хватит
quick() {
  sed -n '1,2p' "$tmp/want" | cut -d' ' -f1 | sed "s|^|$clips/|" >"$tmp/probe"
  (set +o pipefail && xargs -d '\n' cat <"$tmp/probe" 2>/dev/null | head -c 30000000 | timeout 8 "$m" 'cat >/dev/null' 2>/dev/null)
}
paved=''
brisk() {
  paved=1
  quick && return
  cp "$m" "$m.was"
  if detour && quick; then
    say "   Напрямую ssh режут, везу через прокси"
  else
    mv "$m.was" "$m"
    say "   ВНИМАНИЕ: по ssh отсюда медленно, песни поедут долго. Включите VPN и повторите ту же команду, продолжит с этого места"
  fi
}
# Пускают ли по ключу. Не соединились вовсе: может, отсюда туда не пройти, а через прокси выйдет
away() { grep -qiE 'timed out|refused|reset|closed|unreachable|no route' "$tmp/why"; }
knock() {
  "$m" true </dev/null 2>"$tmp/why" && return
  away && detour && "$m" true </dev/null 2>"$tmp/why"
}
# Кладёт наш ключ, если его там ещё нет
enter() {
  knock && return
  ! away || {
    cat "$tmp/why" >&2
    die "До машины не достучаться по ssh. Проверьте адрес, включена ли она, и включите VPN: за границу ssh отсюда режут"
  }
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
  if bun deploy/mirror/order.ts 2>"$tmp/order.why" >"$tmp/order.all" && grep -xE '[A-Za-z0-9_-]{11}' "$tmp/order.all" >"$tmp/order"; then
    [ ! -s "$tmp/order.why" ] || say "$(tail -1 "$tmp/order.why")"
  else
    say "   Какие песни играют чаще, посчитать не вышло, везу подряд: $(grep -im1 error "$tmp/order.why" || tail -1 "$tmp/order.why")"
    sed -n 's|^clips/\(.\{11\}\)\.mp4$|\1|p' "$SHOW_DATA/server/files" >"$tmp/order"
  fi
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
# Везём по три песни в несколько потоков. На место файл встаёт, только когда докачан целиком: в перечень половинка не попадёт.
# Последней едет метка: файл здесь не дочитался, tar добил бы его нулями, а размер и дата сошлись бы. Нет метки: всё, что приехало
# вместе с ней, выбрасываем
send() {
  local round
  : >"$tmp/whole"
  [ -n "$paved" ] || { missing && [ "$(wc -l <"$tmp/miss")" -lt 10 ]; } || brisk
  "$m" 'rm -rf /srv/mirror/part/*'
  for round in 1 2 3 4 5 6; do
    missing && [ ! -s "$tmp/miss" ] && return 0
    [ "$round" = 1 ] || sleep 5
    # Одна больная песня держит двух соседок: с третьего круга каждая едет сама
    M=$m TMP=$tmp xargs -d '\n' -n $((round < 3 ? 3 : 1)) -P "$streams" sh -c '
      { tar -C "$0" --format=posix -chf - "$@" && tar -C "$TMP" --format=posix -cf - whole; } |
        "$M" "d=\$(mktemp -d /srv/mirror/part/XXXXXX) && tar -C \$d --no-same-owner -ixf - && rm \$d/whole 2>/dev/null &&
          chmod 644 \$d/* && mv \$d/* /srv/mirror/clips/ && rmdir \$d || { rm -rf \"\$d\"; exit 1; }" && echo "$#" >>"$TMP/done"' \
      "$clips" <"$tmp/miss" 2>>"$tmp/why" || true
  done
  missing && [ ! -s "$tmp/miss" ]
}
# Песни считает и список правит код приложения, а в основной папке его пакеты бывают старыми
deps() { (cd app && timeout 120 bun install --frozen-lockfile) >"$tmp/deps" 2>&1 9>&- || say "   Пакеты не обновились, иду дальше: $(tail -1 "$tmp/deps")"; }
lock() {
  mkdir -p "$SHOW_DATA/server"
  exec 9>"$SHOW_DATA/server/.mirror.lock"
  flock -w 60 9 || die "Песни на зеркала уже везёт другая команда"
}

# ——— Команды ———
add() {
  [ $# -ge 1 ] || die "Нужен адрес машины: $0 add АДРЕС [МБИТ] [СВОЁ.ИМЯ]"
  local ssh=${1#root@} mbit=${2:-500} own=${3:-} word='[A-Za-z0-9][A-Za-z0-9-]*'
  [[ $ssh =~ ^[0-9]+(\.[0-9]+){3}(:[0-9]+)?$ ]] || die "Адрес машины это четыре числа через точку, а не «$ssh»"
  [[ $mbit =~ ^[1-9][0-9]*$ ]] || die "Канал пишем числом, в мегабитах, а не «$mbit»"
  [[ -z $own || $own =~ ^($word\.)+$word$ ]] || die "Своё имя это латинские буквы, цифры, дефисы и точки, а не «$own»"
  # Каким зеркало было до нас: выключат или уберут его, пока ждём замок и ставим, значит так и надо
  local was name state
  fetch
  was=$(bun deploy/mirror/list.ts one "$ssh" <"$tmp/list")
  lock
  deps
  aim "$ssh"
  say "1. Вхожу на машину и считаю, какие песни везти первыми"
  order 9>&- &
  local counting=$!
  enter
  wait $counting || exit 1
  brisk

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

  say "4. Жду сертификат"
  local host='' try till=$((SECONDS + 180))
  while [ -z "$host" ] && [ $SECONDS -lt $till ]; do
    # Своё имя лучше всех, за ним голый адрес: ему не нужен DNS. Имена sslip.io и nip.io ждём, только если на адрес не дают.
    # Спрашивает главный сервер: у здешнего провайдера машина может быть закрыта, и сертификат тут ни при чём
    names="$own $ip $([ $((till - SECONDS)) -gt 140 ] || echo "$magic.sslip.io $magic.nip.io")"
    host=$(main "for n in $names; do curl -fsS -m 4 --resolve \$n:443:$ip -o /dev/null https://\$n/sent && echo \$n && break; done" 2>"$tmp/curl" || true)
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
  if [ ${#near[@]} -gt 0 ] && ! look -sS -m 8 -o /dev/null https://ya.ru 2>/dev/null; then
    near=()
    say "   Мимо VPN отсюда не выйти: видно ли зеркало обычным гостям, проверить не могу. Откройте с телефона https://$host/clip/$clip"
  fi
  if speed=$(look -fsS -m 90 -D "$tmp/head" -o "$tmp/clip" -w '%{speed_download}' "https://$host/clip/$clip?v=$version"); then
    cmp -s "$tmp/clip" "$clips/$clip.mp4" || die "Песня пришла испорченной, зеркало не включаю"
    grep -qi '^access-control-allow-origin: \*' "$tmp/head" && grep -qi 'max-age=2592000' "$tmp/head" ||
      { cat "$tmp/head" >&2; die "Ответ не такой, как у главного сервера, зеркало не включаю"; }
    say "   Песня пришла целой, $(awk "BEGIN {printf \"%.0f\", $speed * 8 / 1e6}") Мбит/с"
  else
    on=off
  fi

  edit add "$host" "$ssh" "$mbit" "$on" "$was"
  read -r name state < <(bun deploy/mirror/list.ts rows <"$tmp/list.new" | awk -v s="$ssh" '$3 == s {print $1, $5}') || true
  [ -n "${name:-}" ] || die "Пока ставил, зеркало убрали из списка, поэтому останавливаюсь. Нужно снова: та же команда"
  if [ "$on$state" = onoff ]; then
    say "6. Пока ставил, зеркало $name выключили, поэтому не включаю. Песни довезу. Включить: $0 on $name"
  elif [ "$state" = on ]; then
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
  local sent=0
  wait $sending || sent=$?
  sending=''
  [ $sent = 0 ] || { tail -3 "$tmp/why" >&2; die "Доехали не все песни, остальные отдаёт главный сервер. Повторите ту же команду, продолжит с этого места"; }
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
    aim "$ssh"
    said=$(look -fsS -m 8 -o /dev/null "https://$host/sent" 2>&1 && echo "отсюда видно") || said="ОТСЮДА НЕ ВИДНО"
    if ! knock; then said="$said, по ssh не войти"; else
      "$m" 'ufw status 2>/dev/null | grep -q "Status: active"' </dev/null 2>/dev/null || said="$said, СТЕНЫ НЕТ"
    fi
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
  deps
  order
  while read -r name host ssh rest; do
    aim "$ssh"
    if knock && send </dev/null; then echo "   $name: все песни на месте"; else
      bad=1
      echo "   $name: доехало не всё, остальное отдаёт главный сервер. $(tail -1 "$tmp/why")"
    fi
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
