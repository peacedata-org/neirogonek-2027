#!/bin/bash
# Работает на второй машине: ставит deploy/front.sh. Вход через неё живёт, пока жива дорога до главного сервера.
# Дорога пропала секунд на семь: новым соединениям на 443 отвечаем отказом. Браузер гостя получает его сразу и сам
# идёт по второму адресу домена, на главный. Ждать DNS не нужно. Дорога вернулась и держится десять секунд: открываем.
# Тот же выключатель руками: файл /etc/mirror/front/off (deploy/front.sh off).
# Закрывается и зеркало: сайт заметит это за десять секунд и отдаст песни с главного.
set -u
. /etc/mirror/front/env
shut() { iptables -C INPUT -p tcp --dport 443 -m conntrack --ctstate NEW -j REJECT --reject-with tcp-reset 2>/dev/null; }
close() { shut || iptables -I INPUT -p tcp --dport 443 -m conntrack --ctstate NEW -j REJECT --reject-with tcp-reset; }
open() { while shut; do iptables -D INPUT -p tcp --dport 443 -m conntrack --ctstate NEW -j REJECT --reject-with tcp-reset; done; }
bad=0 good=0
while :; do
  if curl -fsS -m 2 -o /dev/null --resolve "$FRONT_SITE:8444:$FRONT_UP" "https://$FRONT_SITE:8444/door" 2>/dev/null; then
    good=$((good + 1)) bad=0
  else
    bad=$((bad + 1)) good=0
  fi
  if [ -e /etc/mirror/front/off ]; then
    shut || { close; echo "Вход закрыт руками"; }
  elif [ $bad -ge 3 ]; then
    # Отказываем только новым соединениям. Кто уже вошёл, получит от Caddy ошибку с просьбой закрыть соединение
    # (handle_errors в deploy/front/Caddyfile), а следующее уйдёт на главный
    shut || { close; echo "Главный не отвечает, вход закрыт: гости идут на него напрямую"; }
  elif [ $good -ge 5 ] && shut; then
    open
    echo "Главный отвечает, вход открыт"
  fi
  date +%s >/run/neirogonek-front.beat
  sleep 1
done
