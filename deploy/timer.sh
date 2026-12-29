#!/bin/sh
# Пока включён этот компьютер: копия сервера домой раз в 10 минут и сторож раз в минуту, он пишет на почту о поломках.
# Дежурство раз в пять минут: новое в журнале будит агента (deploy/duty.py). О поломке его сразу зовёт сторож
# Бот команды в Telegram слушает чат всё время (deploy/chat.py)
# Включить: deploy/timer.sh, выключить: deploy/timer.sh off. Почта для сторожа в data/.env, образец в .env.example
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
units=${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user
copy=neirogonek-copy
watch=neirogonek-watch
duty=neirogonek-duty
chat=neirogonek-chat
# Гасит таймер и то, что он уже запустил. Быстрые звонки дежурному сторож запускает сам, в конце их имени число (wake в deploy/watch.py):
# по нему маска и узнаёт своих
quit() {
  systemctl --user disable --now "$1.timer" || true
  systemctl --user stop "$1.service" || true
  [ "$1" != $duty ] || systemctl --user stop "$duty-fast-[0-9]*.service" "$duty-letter-[0-9]*.service" || true
}
if [ "${1:-}" = off ]; then
  # Копию на полпути не обрываем: она доделается сама
  systemctl --user disable --now $copy.timer || true
  # Сторожа раньше дежурства: иначе успел бы позвать его снова
  quit $watch
  quit $duty
  systemctl --user disable --now $chat.service || true
  for name in $copy $watch $duty $chat; do
    rm -f "$units/$name.service" "$units/$name.timer"
  done
  systemctl --user daemon-reload
  exit
fi
mkdir -p "$units"
# имя, описание, команда, предел времени, расписание
unit() {
  cat >"$units/$1.service" <<END
[Unit]
Description=Нейрогонёк: $2

[Service]
Type=oneshot
ExecStart=$3
TimeoutStartSec=$4
Nice=10
END
  cat >"$units/$1.timer" <<END
[Unit]
Description=Нейрогонёк: $2

[Timer]
OnCalendar=$5
AccuracySec=5s
Persistent=true

[Install]
WantedBy=timers.target
END
}
unit $copy "копия сервера домой" "\"$root/deploy/sync.sh\" copy" 5min "*:0/10"
unit $watch "сторож сайта" "\"$root/deploy/watch.py\"" 55s "*:*:20"
unit $duty "дежурство по журналу" "\"$root/deploy/duty.py\"" 4min "*:2/5"
cat >"$units/$chat.service" <<END
[Unit]
Description=Нейрогонёк: бот команды в Telegram

[Service]
ExecStart="$root/deploy/chat.py" listen
Environment=PYTHONUNBUFFERED=1
Restart=always
RestartSec=30
Nice=10

[Install]
WantedBy=default.target
END
systemctl --user daemon-reload
systemctl --user enable --now $copy.timer
if grep -q '^MAIL_PASSWORD=.' "$root/data/.env" 2>/dev/null; then
  systemctl --user enable --now $watch.timer
else
  quit $watch
  echo "Сторож не включён: в data/.env нет почты, образец в .env.example"
fi
if grep -q '^DUTY_HOOK=.' "$root/data/.env" 2>/dev/null; then
  systemctl --user enable --now $duty.timer
else
  quit $duty
  echo "Дежурство не включено: в data/.env нет DUTY_HOOK, образец в .env.example"
fi
if grep -q '^TG_TOKEN=.' "$root/data/.env" 2>/dev/null && grep -q '^TG_HOOK=.' "$root/data/.env"; then
  systemctl --user enable $chat.service
  systemctl --user restart $chat.service # новый код служба берёт только при запуске
else
  systemctl --user disable --now $chat.service || true
  echo "Бот команды не включён: в data/.env нет TG_TOKEN или TG_HOOK, образец в .env.example"
fi
systemctl --user list-timers $copy.timer $watch.timer $duty.timer --no-pager
