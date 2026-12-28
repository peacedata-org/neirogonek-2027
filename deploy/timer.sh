#!/bin/sh
# Пока включён этот компьютер: копия сервера домой раз в 10 минут и сторож раз в минуту, он пишет на почту о поломках.
# Дежурство раз в пять минут: новое в журнале будит агента (deploy/duty.py). О поломке его сразу зовёт сторож
# Включить: deploy/timer.sh, выключить: deploy/timer.sh off. Почта для сторожа в data/.env, образец в .env.example
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
units=${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user
copy=neirogonek-copy
watch=neirogonek-watch
duty=neirogonek-duty
if [ "${1:-}" = off ]; then
  for name in $copy $watch $duty; do
    systemctl --user disable --now $name.timer || true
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
systemctl --user daemon-reload
systemctl --user enable --now $copy.timer
if grep -q '^MAIL_PASSWORD=.' "$root/data/.env" 2>/dev/null; then
  systemctl --user enable --now $watch.timer
else
  echo "Сторож не включён: в data/.env нет почты, образец в .env.example"
fi
if grep -q '^DUTY_HOOK=.' "$root/data/.env" 2>/dev/null; then
  systemctl --user enable --now $duty.timer
else
  echo "Дежурство не включено: в data/.env нет DUTY_HOOK, образец в .env.example"
fi
systemctl --user list-timers $copy.timer $watch.timer $duty.timer --no-pager
