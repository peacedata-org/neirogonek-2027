#!/bin/sh
# Копия сервера домой раз в 10 минут, пока включён этот компьютер. Включить: deploy/timer.sh, выключить: deploy/timer.sh off
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
units=${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user
name=neirogonek-copy
if [ "${1:-}" = off ]; then
  systemctl --user disable --now $name.timer
  rm -f "$units/$name.service" "$units/$name.timer"
  systemctl --user daemon-reload
  exit
fi
mkdir -p "$units"
cat >"$units/$name.service" <<END
[Unit]
Description=Нейрогонёк: копия сервера домой

[Service]
Type=oneshot
ExecStart="$root/deploy/sync.sh" copy
TimeoutStartSec=5min
Nice=10
END
cat >"$units/$name.timer" <<END
[Unit]
Description=Нейрогонёк: копия сервера раз в 10 минут

[Timer]
OnCalendar=*:0/10
Persistent=true

[Install]
WantedBy=timers.target
END
systemctl --user daemon-reload
systemctl --user enable --now $name.timer
systemctl --user list-timers $name.timer --no-pager
