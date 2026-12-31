#!/bin/bash
# Вход домена через второй сервер. Что это и когда нажимать: docs/second.md
# Вторая машина принимает гостей под тем же именем сайта: песни отдаёт сама, а страницы, пульты и живую связь
# пересылает единственному приложению на главном. Вечера не раздваиваются: приложение одно.
# Гости приходят на неё, когда у домена появляется вторая запись A с её адресом. Убрать их можно сразу, не дожидаясь DNS:
# front.sh off закрывает вход отказом, и браузер гостя сам идёт по первому адресу, на главный.
#
#   deploy/front.sh install   дверь на главном (отдельный Caddy, живой не трогаем), вход и сторож на второй машине,
#                             подвоз вечеров раз в десять секунд. Можно повторять: обновит настройки и сертификат
#   deploy/front.sh status    жива ли дорога, открыт ли вход, сколько гостей и мегабит на каждой машине
#   deploy/front.sh off       закрыть вход руками: гости уходят на главный за секунды. Обратно: on
#   deploy/front.sh look      цифры раз в пять секунд, пока не прервёте
#   deploy/front.sh drop      убрать всё, что поставил install. Сначала уберите вторую запись A
set -euo pipefail
cd "$(dirname "$0")/.."
export LC_ALL=C.UTF-8
second=${SECOND:-neirogonek-msk}
main=${MIRROR_SERVER:-neirogonek}
site=${SECOND_SITE:-neirogonek.dorblustudio.ru}
say() { echo "$(date +%T) $*"; }
die() { echo "$*" >&2; exit 1; }
where() { ssh -G "$1" 2>/dev/null | awk '$1 == "hostname" {print $2}'; }
far() { ssh -o ConnectTimeout=10 -o ServerAliveInterval=10 -o BatchMode=yes "$second" "$@"; }
near() { ssh -o ConnectTimeout=10 -o ServerAliveInterval=10 -o BatchMode=yes "$main" "$@"; }
# Адреса машин в git не пишем: берём из ~/.ssh/config
there=$(where "$second") here=$(where "$main")
[[ $there =~ ^[0-9.]+$ && $here =~ ^[0-9.]+$ && $there != "$here" ]] || die "Нужны две разные машины в ~/.ssh/config: $main и $second, с адресами числами"
vault=/var/lib/docker/volumes/neirogonek_caddy/_data
door=/srv/neirogonek/door

install() {
  local image crt
  image=$(sed -n 's/^ *image: \(caddy:.*\)/\1/p' deploy/compose.yaml)
  far 'systemctl is-active -q mirror && [ -x /usr/local/bin/caddy ]' || die "На второй машине нет зеркала: сначала deploy/mirror.sh add (docs/mirrors.md)"

  # Память двери: живому Caddy 300 экранов и 1800 телефонов стоили 550 МБ (docs/decisions.md). Через дверь идёт только
  # связь и страницы гостей второй машины, без клипов, но в полночь их может быть половина зала
  say "1. Дверь на главном: отдельный Caddy на 8444, пускает только вторую машину"
  crt=$(near "cd $vault && find caddy/certificates -name '$site.crt' | head -1")
  [ -n "$crt" ] || die "Не нашёл сертификат сайта в томе Caddy на главном"
  near "mkdir -p $door && cat >$door/Caddyfile.new" <deploy/front/door.Caddyfile
  # Сначала проверяем настройку пробным запуском: с ошибкой прежняя дверь остаётся как была
  local run="--network host --read-only --tmpfs /config --tmpfs /data --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges \
    -e FRONT_IP=$there -e FRONT_SITE=$site -e DOOR_CERT=/certs/$crt -e DOOR_KEY=/certs/${crt%.crt}.key -e GOMEMLIMIT=330MiB \
    -v $door:/etc/caddy:ro -v neirogonek_caddy:/certs:ro"
  near "docker run --rm $run $image caddy validate --adapter caddyfile --config /etc/caddy/Caddyfile.new 2>&1 | tail -3 | grep -q 'Valid configuration'" ||
    die "Настройка двери с ошибкой, ничего не менял"
  near "mv $door/Caddyfile.new $door/Caddyfile
    ufw status | grep -q '8444/tcp.*ALLOW.*$there' || ufw allow from $there to any port 8444 proto tcp >/dev/null
    docker rm -f neirogonek-door >/dev/null 2>&1
    docker run -d --name neirogonek-door --restart unless-stopped -m 400m --log-opt max-size=10m --log-opt max-file=3 $run $image >/dev/null
    sleep 2; docker ps --filter name=neirogonek-door --format '   {{.Names}}: {{.Status}}'"

  # Вечера по живой связи: на главном рядом с приложением только читает его папку, памяти и процессора ему дано в обрез
  # Ключ знают только две машины: без него отправитель не отвечает, даже если запрос как-то дошёл до него через дверь
  near "mkdir -p $door/relay && cat >$door/relay/relay.ts && { [ -s $door/relay.key ] || (umask 077; openssl rand -hex 24 >$door/relay.key); }" <deploy/front/relay.ts
  # Папка вечеров ему дана на запись ради обратной дороги: кладёт он туда, только пока приложение здесь молчит
  # полминуты подряд, и только то, что новее здешнего (правила в начале relay.ts). В обычный день не пишет ничего
  near "docker rm -f neirogonek-rooms-relay neirogonek-rooms-send >/dev/null 2>&1
    docker run -d --name neirogonek-rooms-relay --restart unless-stopped -m 150m --cpus 0.3 --network host --read-only --tmpfs /tmp --tmpfs /cache \
      --cap-drop ALL --security-opt no-new-privileges --log-opt max-size=5m --log-opt max-file=2 \
      -e RELAY_KEY=\$(cat $door/relay.key) -v /srv/neirogonek/data/rooms:/data/rooms -v $door/relay:/relay:ro neirogonek-app bun /relay/relay.ts serve >/dev/null
    sleep 2; docker ps --filter name=neirogonek-rooms-relay --format '   {{.Names}}: {{.Status}}'"

  say "2. Ключ, которым вторая машина читает вечера с главного (только чтение, только data)"
  local pub
  pub=$(far "[ -e /root/.ssh/neirogonek-pull ] || ssh-keygen -q -t ed25519 -N '' -C neirogonek-second-pull -f /root/.ssh/neirogonek-pull; cat /root/.ssh/neirogonek-pull.pub")
  [[ $pub == ssh-ed25519\ * ]] || die "Не получил ключ со второй машины"
  near "grep -qF '${pub% *}' ~/.ssh/authorized_keys || echo 'command=\"/usr/bin/rrsync -ro /srv/neirogonek/data\",restrict $pub' >>~/.ssh/authorized_keys"

  say "3. Вход на второй машине: тот же Caddy, что у зеркала, плюс сайт"
  far "mkdir -p /etc/mirror/front /srv/neirogonek/data/rooms && chmod 755 /etc/mirror/front"
  # Новую настройку кладём рядом и ставим на место только после проверки: прежняя до тех пор цела и на диске
  far "cat >/etc/mirror/front/site.Caddyfile.new" <deploy/front/Caddyfile
  far "cat >/usr/local/sbin/neirogonek-front-watch && chmod 755 /usr/local/sbin/neirogonek-front-watch" <deploy/front/watch.sh
  far "cat >/usr/local/sbin/neirogonek-rooms && chmod 755 /usr/local/sbin/neirogonek-rooms" <deploy/front/rooms.sh
  # Сертификат и ключ идут из машины в машину, на диск этого компьютера не ложатся
  near "tar -C $vault/$(dirname "$crt") -cf - $site.crt $site.key" | far "tar -C /etc/mirror/front -xf - && cd /etc/mirror/front &&
    mv $site.crt site.crt && mv $site.key site.key && chown mirror: site.crt site.key && chmod 600 site.key" || die "Сертификат не доехал"
  # Ключ живой связи тоже из машины в машину
  near "cat $door/relay.key" | far "umask 077; cat >/etc/mirror/front/relay.key && [ -s /etc/mirror/front/relay.key ]" || die "Ключ живой связи не доехал"
  far "cd /etc/mirror/front
    printf 'FRONT_SITE=%s\nFRONT_UP=%s\n' '$site' '$here' >env.new
    printf 'import /etc/mirror/Caddyfile\nimport /etc/mirror/front/site.Caddyfile.new\n' >Caddyfile.new
    # Общие настройки зеркало читает из extra*: при остановке Caddy не ждёт, пока докачаются клипы, а отпускает гостей сразу
    printf 'grace_period 3s\n' >/etc/mirror/extra-front
    set -a; . /etc/mirror/env; . ./env.new; set +a
    /usr/local/bin/caddy validate --adapter caddyfile --config Caddyfile.new 2>&1 | tail -2 | grep -q 'Valid configuration' || { rm -f Caddyfile.new; exit 1; }
    mv site.Caddyfile.new site.Caddyfile && mv env.new env && rm Caddyfile.new &&
      printf 'import /etc/mirror/Caddyfile\nimport /etc/mirror/front/site.Caddyfile\n' >Caddyfile" ||
    die "Настройка входа с ошибкой: прежняя на месте, вход и зеркало работают как раньше"
  # Отдельной вставкой к юниту зеркала: повторный mirror.sh add переписывает сам юнит, а вставку не трогает
  far "mkdir -p /etc/systemd/system/mirror.service.d
    printf '[Service]\nEnvironmentFile=/etc/mirror/front/env\nExecStart=\nExecStart=/usr/local/bin/caddy run --config /etc/mirror/front/Caddyfile --adapter caddyfile\n' >/etc/systemd/system/mirror.service.d/front.conf
    unit() { printf '[Unit]\nDescription=Нейрогонёк: %s\nAfter=network-online.target\n\n[Service]\nExecStart=%s\nRestart=always\nRestartSec=3\n\n[Install]\nWantedBy=multi-user.target\n' \"\$2\" \"\$3\" >/etc/systemd/system/\$1.service; }
    unit neirogonek-front 'вход закрывается сам, если главный не отвечает' /usr/local/sbin/neirogonek-front-watch
    unit neirogonek-rooms 'вечера с главного раз в десять секунд' /usr/local/sbin/neirogonek-rooms
    mkdir -p /srv/neirogonek/live && chown 1000:1000 /srv/neirogonek/live && cp /dev/stdin /srv/neirogonek/live/relay.ts && chmod 644 /srv/neirogonek/live/relay.ts
    docker rm -f neirogonek-rooms-relay neirogonek-rooms-take >/dev/null 2>&1
    if docker image inspect neirogonek-app >/dev/null 2>&1; then
      docker run -d --name neirogonek-rooms-relay --restart unless-stopped -m 200m --network host --read-only --tmpfs /tmp --tmpfs /cache --cap-drop ALL \
        --security-opt no-new-privileges --log-opt max-size=5m --log-opt max-file=2 --add-host $site:$here -e RELAY=wss://$site:8444/door/rooms -e RELAY_KEY=\$(cat /etc/mirror/front/relay.key) \
        -v /srv/neirogonek/data/rooms:/data/rooms -v /srv/neirogonek/live:/live neirogonek-app bun /live/relay.ts join >/dev/null
    else echo '   Образа приложения здесь нет: вечера поедут только раз в десять секунд. Сначала deploy/second.sh code'; fi
    systemctl daemon-reload
    systemctl restart mirror
    systemctl enable -q --now neirogonek-front neirogonek-rooms
    systemctl restart neirogonek-front neirogonek-rooms
    sleep 3; systemctl is-active mirror neirogonek-front neirogonek-rooms | tr '\n' ' '" <deploy/front/relay.ts
  echo
  say "4. Проверяю вход под настоящим именем, мимо DNS"
  check
}

# Гость видит вход, только когда его адрес появится у домена. Здесь смотрим на него в упор
check() {
  local bad=0 card=() got
  if [[ $(ip -4 route get "$there" 2>/dev/null) =~ dev\ (tun|wg|ppp) ]]; then
    got=$(ip -4 route show default | grep -oP 'dev \K\S+' | grep -vE '^(tun|wg|ppp)' | head -1 || true)
    [ -z "$got" ] || card=(--interface "$got")
  fi
  look() { curl --noproxy '*' "${card[@]}" -sS -m 15 --resolve "$site:443:$there" "$@"; }
  [ "$(look -o /dev/null -w '%{http_code}' "https://$site/tv")" = 200 ] && say "   Страница эфира через вторую машину: открывается" || { bad=1; say "   ПЛОХО: страница эфира через вторую машину не открылась"; }
  # Тот же сертификат, что у главного: иначе гость увидел бы предупреждение
  [ "$(look -o /dev/null -w '%{ssl_verify_result}' "https://$site/robots.txt")" = 0 ] && say "   Сертификат настоящий" || { bad=1; say "   ПЛОХО: сертификат не прошёл проверку"; }
  # Приложение должно получить адрес гостя, а не второй машины: иначе все её гости один адрес, и сработают пределы на адрес
  local mine seen
  mine=$(curl --noproxy '*' "${card[@]}" -sS -m 10 https://ifconfig.me/ip 2>/dev/null || true)
  seen=$(look "https://$site/door/ip" || true)
  if [[ $seen =~ ^[0-9a-f.:]+$ ]] && [ "$seen" != "$there" ] && { [ -z "$mine" ] || [ "$seen" = "$mine" ]; }; then say "   Адрес гостя доезжает до главного настоящим"; else
    bad=1
    say "   ПЛОХО: главный видит гостя как «${seen:0:40}», а не его адресом"
  fi
  far "curl -fsS -m 5 -o /dev/null --resolve $site:8444:$here https://$site:8444/door" && say "   Дорога до главного жива" || { bad=1; say "   ПЛОХО: дверь на главном со второй машины не отвечает"; }
  return $bad
}

# Одна строка на машину: сколько соединений гостей и сколько мегабит она отдаёт прямо сейчас
line() {
  "$1" 'n=$(ip -o route get 1.1.1.1 | sed -n "s/.* dev \([^ ]*\).*/\1/p"); a=$(cat /sys/class/net/$n/statistics/tx_bytes); sleep 2; b=$(cat /sys/class/net/$n/statistics/tx_bytes)
    echo "соединений гостей: $(ss -Htn state established "( sport = :443 )" | wc -l), отдаёт $(( (b - a) * 4 / 1000000 )) Мбит/с, нагрузка $(cut -d" " -f1 /proc/loadavg), память занята $(free -m | awk "/^Mem/{printf \"%d%%\", (\$2-\$7)*100/\$2}")"'
}
status() {
  echo "Главный:  $(line near)"
  echo "Москва:   $(line far)"
  near "echo \"Дверь на главном: \$(docker ps --filter name=neirogonek-door --format '{{.Status}}' | grep . || echo 'НЕ РАБОТАЕТ'), соединений со второй машины: \$(ss -Htn state established '( sport = :8444 )' | wc -l)\""
  far "echo \"Вход на второй машине: \$(iptables -C INPUT -p tcp --dport 443 -m conntrack --ctstate NEW -j REJECT --reject-with tcp-reset 2>/dev/null && echo ЗАКРЫТ || echo открыт)\$([ -e /etc/mirror/front/off ] && echo ', закрыт руками')\"
    echo \"Сторож входа: \$(systemctl is-active neirogonek-front), последняя проверка \$(( \$(date +%s) - \$(cat /run/neirogonek-front.beat 2>/dev/null || echo 0) )) с назад\"
    beat=\$(cat /srv/neirogonek/live/beat 2>/dev/null); at=\$(echo \"\$beat\" | sed -nE 's/.*\"at\":([0-9]+).*/\\1/p'); old=\$(( \$(date +%s) - \${at:-0} / 1000 ))
    # Приёмник отмечается раз в пять секунд. Отметка старая: он остановлен или завис, что бы в ней ни стояло
    if [ -z \"\$at\" ]; then echo 'Вечера по живой связи: приёмника нет'
    elif [ \$old -gt 30 ]; then echo \"Вечера по живой связи: ПРИЁМНИК МОЛЧИТ \$old с\"
    else echo \"Вечера по живой связи: \$(echo \"\$beat\" | sed -E 's/.*\"on\":(true|false),\"got\":([0-9]+).*\"free\":(true|false).*/\\1, принято \\2, \\3/; s/^true/связь есть/; s/^false/СВЯЗИ НЕТ/; s/true\$/здесь запас: вечера с главного кладём/; s/false\$/здесь работает приложение: вечера идут на главный/')\"; fi
    echo \"Вечера с главного: \$(systemctl is-active neirogonek-rooms), привезены \$(( \$(date +%s) - \$(cat /srv/neirogonek/synced 2>/dev/null || echo 0) )) с назад, файлов \$(ls /srv/neirogonek/data/rooms 2>/dev/null | wc -l)\"
    journalctl -u neirogonek-front -o cat --no-pager --since '-6 hours' | grep -E 'Вход|вход' | grep -v service | tail -3 | sed 's/^/   /'"
  echo "Домен сейчас ведёт на: $(dig +short "$site" A | tr '\n' ' ')"
}

case ${1:-} in
install | status | check) "$@" ;;
look) while :; do echo "$(date +%T)  главный: $(line near)  |  Москва: $(line far)"; sleep 3; done ;;
off)
  # Правило ставим сами, сторожа не ждём: он мог и не работать. Файл держит вход закрытым после его перезапуска
  far "touch /etc/mirror/front/off
    iptables -C INPUT -p tcp --dport 443 -m conntrack --ctstate NEW -j REJECT --reject-with tcp-reset 2>/dev/null ||
      iptables -I INPUT -p tcp --dport 443 -m conntrack --ctstate NEW -j REJECT --reject-with tcp-reset
    systemctl restart mirror
    iptables -C INPUT -p tcp --dport 443 -m conntrack --ctstate NEW -j REJECT --reject-with tcp-reset" &&
    echo "Вход закрыт: гости уходят на главный. Зеркало тоже молчит, песни отдаёт главный" || die "ВХОД НЕ ЗАКРЫТ: до второй машины не достучался или правило не встало. Тогда убрать её запись A у регистратора"
  ;;
on) far "rm -f /etc/mirror/front/off" && echo "Сторож откроет вход секунд через десять, если главный отвечает" ;;
drop)
  far "systemctl disable -q --now neirogonek-front neirogonek-rooms 2>/dev/null; rm -f /etc/systemd/system/neirogonek-front.service /etc/systemd/system/neirogonek-rooms.service /etc/systemd/system/mirror.service.d/front.conf
    while iptables -D INPUT -p tcp --dport 443 -m conntrack --ctstate NEW -j REJECT --reject-with tcp-reset 2>/dev/null; do :; done
    systemctl daemon-reload; rm -f /etc/mirror/extra-front; systemctl restart mirror; rm -rf /etc/mirror/front"
  far "docker rm -f neirogonek-rooms-relay >/dev/null 2>&1; rm -rf /srv/neirogonek/live" || true
  near "docker rm -f neirogonek-door neirogonek-rooms-relay >/dev/null 2>&1; ufw delete allow from $there to any port 8444 proto tcp >/dev/null 2>&1; sed -i '/neirogonek-second-pull/d' ~/.ssh/authorized_keys; rm -rf $door"
  echo "Убрано: вторая машина снова только зеркало и запас"
  ;;
*) sed -n '2,/^set /{/^set /d;s/^# \{0,1\}//;p}' "$0" ;;
esac
