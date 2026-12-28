#!/bin/bash
# Выполняется на самом зеркале, зовёт его deploy/mirror.sh. Можно повторять.
# setup.sh АДРЕС "ИМЕНА" СКОЛЬКО_БАЙТ_НУЖНО
# Сначала всё, чему не нужен apt: на свежей машине его минутами держит первое обновление системы. Стена встаёт следом, в фоне.
set -euo pipefail
ip=$1 names=$2 need=$3
. /etc/os-release
[ "$ID" = debian ] && [ "${VERSION_ID%%.*}" -ge 12 ] || { echo "Нужен Debian 12 или 13, а здесь ${PRETTY_NAME:-неизвестно что}"; exit 1; }
[ "$(uname -m)" = x86_64 ] || { echo "Нужен обычный процессор x86_64, а здесь $(uname -m)"; exit 1; }
mkdir -p /srv/mirror/clips /srv/mirror/part /etc/mirror
free=$(($(df --output=avail -B1 /srv/mirror | tail -1) + $(du -sb /srv/mirror/clips | cut -f1)))
[ "$free" -gt "$need" ] || { echo "На диске мало места: нужно $((need / 1000000000)) ГБ, а есть $((free / 1000000000))"; exit 1; }
busy=$(ss -Hltnp '( sport = :80 or sport = :443 )' | grep -v '"caddy"' || true)
[ -z "$busy" ] || { echo "Порты 80 и 443 здесь уже заняты, освободите их и запустите снова:"; echo "$busy"; exit 1; }

# Вход только по ключу: наш уже лежит, иначе мы бы сюда не попали. 00- читается раньше cloud-init, а sshd берёт первое значение
mkdir -p /etc/ssh/sshd_config.d
grep -qi '^Include /etc/ssh/sshd_config.d' /etc/ssh/sshd_config || sed -i '1i Include /etc/ssh/sshd_config.d/*.conf' /etc/ssh/sshd_config
printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin prohibit-password\nMaxAuthTries 3\nX11Forwarding no\nMaxStartups 30:30:100\n' >/etc/ssh/sshd_config.d/00-mirror.conf
sshd -t
systemctl reload ssh
[[ $(sshd -T) == *'passwordauthentication no'* ]] || { echo "Вход по паролю не выключился, смотрите /etc/ssh/sshd_config"; exit 1; }

# Как в deploy/setup.sh: ровный поток на дальние и плохие линии. Не вышло, зеркало работает и так
printf 'net.core.default_qdisc=fq\nnet.ipv4.tcp_congestion_control=bbr\nnet.core.rmem_max=7500000\nnet.core.wmem_max=7500000\n' >/etc/sysctl.d/90-mirror.conf
echo tcp_bbr >/etc/modules-load.d/bbr.conf
modprobe tcp_bbr 2>/dev/null || true
sysctl --system >/dev/null 2>&1 || true

id mirror >/dev/null 2>&1 || useradd --system --home-dir /var/lib/mirror --shell /usr/sbin/nologin mirror
[ ! -e /etc/mirror/caddy ] || mv /etc/mirror/caddy /usr/local/bin/caddy
chmod 755 /usr/local/bin/caddy
net=$(ip -o route get 1.1.1.1 | sed -n 's/.* dev \([^ ]*\).*/\1/p')
memory=$(awk '/^MemTotal/{print int($2 / 1024 * 0.6)}' /proc/meminfo)
printf 'MIRROR_IP=%s\nMIRROR_NAMES="%s"\nMIRROR_NET=%s\nGOMEMLIMIT=%sMiB\n' "$ip" "$names" "$net" "$memory" >/etc/mirror/env
cat >/etc/systemd/system/mirror.service <<'END'
[Unit]
Description=Нейрогонёк: зеркало клипов
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=0

[Service]
User=mirror
EnvironmentFile=/etc/mirror/env
Environment=XDG_DATA_HOME=/var/lib/mirror XDG_CONFIG_HOME=/var/lib/mirror
StateDirectory=mirror
ExecStart=/usr/local/bin/caddy run --config /etc/mirror/Caddyfile --adapter caddyfile
Restart=always
RestartSec=1
LimitNOFILE=1048576
AmbientCapabilities=CAP_NET_BIND_SERVICE
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes

[Install]
WantedBy=multi-user.target
END
systemctl daemon-reload
systemctl enable -q mirror
systemctl restart mirror

# Сама машина не перезагружается никогда, только руками. Пишем сразу: у хостера обновления могли стоять и до нас
printf 'Unattended-Upgrade::Automatic-Reboot "false";\n' >/etc/apt/apt.conf.d/52mirror
cat >/usr/local/sbin/mirror-wall <<'END'
#!/bin/bash
# Стена и обновления безопасности. Система может ещё обновляться сама и держать apt: повторяем до получаса
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a
for _ in $(seq 180); do
  command -v ufw >/dev/null && [ -e /usr/bin/unattended-upgrade ] && break
  apt-get -q update && apt-get -qy -o Dpkg::Options::=--force-confold install ufw unattended-upgrades && break
  sleep 10
done
printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' >/etc/apt/apt.conf.d/20auto-upgrades
ufw default deny incoming && ufw default allow outgoing
ufw allow 80/tcp && ufw allow 443/tcp && ufw allow 443/udp || exit 1
# Без двери для ssh стена заперла бы и нас: сначала убеждаемся, что она в правилах
ports=$(sshd -T | awk '$1 == "port" {print $2}')
[ -n "$ports" ] || { echo "Не узнал порт ssh, стену не включаю"; exit 1; }
for port in $ports; do
  ufw allow "$port/tcp"
  ufw show added | grep -qx "ufw allow $port/tcp" || { echo "Правило для ssh не добавилось, стену не включаю"; exit 1; }
done
ufw --force enable
END
chmod 755 /usr/local/sbin/mirror-wall
systemctl is-active -q mirror-wall || { systemctl reset-failed mirror-wall 2>/dev/null || true; systemd-run -q --collect --unit=mirror-wall /usr/local/sbin/mirror-wall; }
