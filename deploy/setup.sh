#!/bin/bash
# Начальная установка VPS «Нейрогонька» на чистый Debian 13. Можно запускать повторно.
# Сначала положите на сервер свой SSH-ключ: вход по паролю скрипт выключает.
# scp deploy/setup.sh neirogonek: && ssh neirogonek bash setup.sh
set -euxo pipefail
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a
O="-y -o Dpkg::Options::=--force-confold"
apt-get update
apt-get $O full-upgrade
apt-get $O install curl ca-certificates gnupg ufw unattended-upgrades rsync htop ncdu
# У части хостеров в свежем образе этой папки нет
mkdir -p /etc/apt/keyrings
curl -fsSL https://pkgs.tailscale.com/stable/debian/trixie.noarmor.gpg > /usr/share/keyrings/tailscale-archive-keyring.gpg
curl -fsSL https://pkgs.tailscale.com/stable/debian/trixie.tailscale-keyring.list > /etc/apt/sources.list.d/tailscale.list
curl -fsSL https://download.docker.com/linux/debian/gpg > /etc/apt/keyrings/docker.asc
echo "deb [arch=amd64 signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian trixie stable" > /etc/apt/sources.list.d/docker.list
chmod 644 /usr/share/keyrings/tailscale-archive-keyring.gpg /etc/apt/keyrings/docker.asc
apt-get update
apt-get $O install tailscale docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
# автообновления безопасности. Сам сервер не перезагружается, только руками: кто-то может смотреть
printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' > /etc/apt/apt.conf.d/20auto-upgrades
printf 'Unattended-Upgrade::Automatic-Reboot "false";\n' > /etc/apt/apt.conf.d/52neirogonek
# вход только по ключу; 00- читается раньше cloud-init, а sshd берёт первое значение
mkdir -p /etc/ssh/sshd_config.d
grep -qi '^Include /etc/ssh/sshd_config.d' /etc/ssh/sshd_config || sed -i '1i Include /etc/ssh/sshd_config.d/*.conf' /etc/ssh/sshd_config
printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin prohibit-password\nMaxAuthTries 3\nX11Forwarding no\n' > /etc/ssh/sshd_config.d/00-neirogonek.conf
# Новый sshd наказывает адрес отказами за рукопожатия, не успевшие в срок. Песни сюда едут десятками соединений разом,
# и на тонкой входящей наказанным оказывался наш же компьютер. Перебор паролей не грозит: вход только по ключу
! sshd -T 2>/dev/null | grep -q '^persourcepenalties' || printf 'PerSourcePenalties no\nLoginGraceTime 90\n' > /etc/ssh/sshd_config.d/00-0-haul.conf
sshd -t; systemctl reload ssh
[[ $(sshd -T) == *'passwordauthentication no'* ]] || { echo "Вход по паролю не выключился, смотрите /etc/ssh/sshd_config"; exit 1; }
# LLMNR наружу не нужен
# Где systemd-resolved не стоит, глушить нечего
mkdir -p /etc/systemd/resolved.conf.d; printf '[Resolve]\nLLMNR=no\nMulticastDNS=no\n' > /etc/systemd/resolved.conf.d/quiet.conf
! systemctl -q is-enabled systemd-resolved 2>/dev/null || systemctl restart systemd-resolved
if [ ! -e /swapfile ]; then fallocate -l 2G /swapfile; chmod 600 /swapfile; mkswap /swapfile; echo '/swapfile none swap sw 0 0' >> /etc/fstab; swapon -a; fi
printf 'vm.swappiness=10\nnet.core.default_qdisc=fq\nnet.ipv4.tcp_congestion_control=bbr\nnet.core.rmem_max=7500000\nnet.core.wmem_max=7500000\n' > /etc/sysctl.d/90-neirogonek.conf
echo tcp_bbr > /etc/modules-load.d/bbr.conf; modprobe tcp_bbr; sysctl --system >/dev/null
mkdir -p /etc/systemd/journald.conf.d; printf '[Journal]\nSystemMaxUse=300M\n' > /etc/systemd/journald.conf.d/size.conf
ufw default deny incoming; ufw default allow outgoing
ufw allow 22/tcp; ufw allow 80/tcp; ufw allow 443/tcp; ufw allow 443/udp; ufw allow 41641/udp
# страховка: если связь пропадёт, стена сама снимется
systemd-run --collect --unit=ufw-rescue --on-active=10min /usr/sbin/ufw disable
ufw --force enable
set +x; echo "Готово. Проверьте вход в новом окне, потом: systemctl stop ufw-rescue.timer && reboot"
