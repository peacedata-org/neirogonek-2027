#!/usr/bin/env python3
"""Сторож: раз в минуту смотрит на сайт с домашнего компьютера и пишет хозяину на почту, если он сломался.

Письмо приходит после двух неудач подряд и ещё одно, когда всё наладилось. Обычная выкладка в две неудачи не укладывается.
Отдельное письмо, когда занято много комнат: пора думать о втором сервере. И отдельное, когда страницы открываются, а клипы нет.
Дежурного агента зовёт раньше письма, уже после первой неудачи: см. wake.
Настройки в data/.env, образец в .env.example. MAIL_PAUSE там выключает письма, но не дежурного. Запускает его deploy/timer.sh.
--test: прислать пробное письмо.
"""

import http.client
import json
import os
import queue
import re
import select
import shlex
import smtplib
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from email.message import EmailMessage
from email.utils import formatdate, make_msgid
from pathlib import Path

SITE = os.environ.get("WATCH_SITE", "https://neirogonek.dorblustudio.ru")
DATA = Path(os.environ.get("WATCH_DATA", Path(__file__).resolve().parents[1] / "data"))
BOOK = DATA / "watch.json"
# Не открываются и они: пропал интернет дома, сайт ни при чём
OTHERS = ("https://ya.ru", "https://www.google.com/generate_204")
# Столько проверок подряд, прежде чем поверить поломке или починке
SURE = 2
DOWN = "Сайт не открывается"
CLIPS = "Клипы не отдаются"
# Отдельная поломка, и не на «Клипы »: дело в дороге от дома, а жалобу самих зрителей она глушить не должна
HOME = "Из дома клипы не отдаются, а сервер отвечает"
# У домена два адреса, когда гостей принимает и второй сервер (docs/second.md). Гость попадает на любой из них
SECOND = "Один из входов на сайт молчит"
FINE = "Наладилось"
# Беда с клипами бывает видна по-разному: не отдаются, не открываются, подолгу стоят. Письмо о ней одно, первое. Остальные
# молчат, пока она не прошла, и ещё столько проверок после: у экранов в счёте лежат последние минуты
SAME, TAIL = "Клипы ", 5
# Сроки в секундах, каждый на всё дело целиком. Сайт лежит: сайт 10, интернет 6, другие дороги 5, звонок 4, письмам 25.
# Открывается, но всё тянет: сайт 10, здоровье 10, клип 6, интернет и другие дороги 6, звонок 4, письмам 14.
# Весь запуск не дольше END: systemd гасит на 55-й секунде (deploy/timer.sh), а на 60-й следующая проверка
SITED, NET, LAUNCH, ROADS, BELL, CLIP, END = 10, 6, 3, 5, 4, 6, 50
# Входы домена спрашиваем первыми и ждём не дольше этого. Молчит один: письмам остаётся на столько же меньше
DOOR = 4.5
# Занято столько комнат: пишем хозяину. Второе письмо только после того, как их станет меньше CALM
CROWD, CALM = 150, 100
CROWDED = "Много гостей"


def settings():
    lines = (DATA / ".env").read_text().splitlines() if (DATA / ".env").exists() else []
    pairs = (line.split("=", 1) for line in lines if "=" in line and not line.startswith("#"))
    return {k.strip(): v.strip() for k, v in pairs}


def ask(url, data=None, headers=None):
    # Мимо прокси: смотрим на сайт так же, как гости
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    return opener.open(urllib.request.Request(url, data, headers or {}), timeout=10)


def within(seconds, work):
    """Ответ work за срок или TimeoutError. У urllib и smtplib срок свой на каждый шаг: имя, связь, ключи, порция ответа. Вместе набегает минута"""
    said = queue.SimpleQueue()

    def run():
        try:
            said.put((work(), None))
        except Exception as e:
            said.put((None, e))

    threading.Thread(target=run, daemon=True).start()
    try:
        answer, error = said.get(timeout=seconds)
    except queue.Empty:
        raise TimeoutError(f"не ответил за {seconds:.0f} с") from None
    if error:
        raise error
    return answer


def online():
    """Отвечает ли хоть кто-то ещё. Спрашиваем всех разом"""
    said = queue.SimpleQueue()

    def reach(url):
        try:
            ask(url).close()
        except urllib.error.HTTPError:
            pass
        except OSError:
            return said.put(False)
        said.put(True)

    for url in OTHERS:
        threading.Thread(target=reach, args=(url,), daemon=True).start()
    try:
        return within(NET, lambda: any(said.get() for _ in OTHERS))
    except TimeoutError:
        return False


def why(e):
    """Причина для журнала и письма, без адресов"""
    if isinstance(e, urllib.error.HTTPError):
        return f"HTTP {e.code}"
    e = getattr(e, "reason", None) or e
    text = e if isinstance(e, str) else f"{type(e).__name__}: {e}"
    return re.sub(r"\S*(\w\.\w|:\d|//)\S*", "…", text)


def roads(path="/tv"):
    """Просит страницу или начало клипа другими дорогами: через прокси этого компьютера и прямо на сервере. Не ждёт, ответ заберёт opened"""
    # Страница открылась, и ладно. А начало клипа opened посмотрит: вместо него может прийти страница ошибки
    want, out = (["-o", "/dev/null"], subprocess.DEVNULL) if path == "/tv" else (["-r", "0-1023"], subprocess.PIPE)
    page = ["curl", "-fsS", "-m", "4", *want, f"{SITE}{path}"]
    asks = {"server": ["ssh", "-oBatchMode=yes", "-oConnectTimeout=3", "neirogonek", shlex.join([*page, "--connect-to", "::127.0.0.1:"])]}
    ways = urllib.request.getproxies()
    if ways.get(SITE.split(":")[0]) or ways.get("all"):
        asks["proxy"] = [*page, "--noproxy", ""]
    going = {}
    for road, ask in asks.items():
        try:
            going[road] = subprocess.Popen(ask, stdin=subprocess.DEVNULL, stdout=out, stderr=subprocess.DEVNULL)
        except OSError as e:
            print(f"Другой дорогой не спросил: {type(e).__name__}")
    return going


def addresses():
    """Адреса домена. Больше одного, когда гостей принимает и второй сервер"""
    try:
        found = socket.getaddrinfo(urllib.parse.urlsplit(SITE).hostname, 443, socket.AF_INET, socket.SOCK_STREAM)
    except UnicodeError as e:
        raise OSError("Неверное имя сайта") from e
    return sorted({a[4][0] for a in found})


def direct(address):
    """VPN может принять соединение сам и оборвать TLS вместо отказа TCP. Как front.sh check, спрашиваем напрямую."""
    def route(*args):
        return subprocess.check_output(["ip", "-4", "route", *args], stderr=subprocess.DEVNULL, text=True, timeout=0.25)

    try:
        if re.search(r"\bdev (tun|wg|ppp)", route("get", address)):
            for dev in re.findall(r"\bdev (\S+)", route("show", "default")):
                if not dev.startswith(("tun", "wg", "ppp")):
                    return ["--interface", dev]
    except (OSError, subprocess.SubprocessError):
        pass
    return []


def knock(address):
    """Просит страницу эфира по одному адресу домена, мимо остальных. Не ждёт"""
    to = f"{urllib.parse.urlsplit(SITE).hostname}:443:{address}"
    page = ["curl", "-fsS", "-m", "4", "--noproxy", "*", *direct(address), "-o", "/dev/null", "--resolve", to, f"{SITE}/tv"]
    return subprocess.Popen(page, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def doors():
    """Стучится в каждый адрес домена, если их несколько. Не ждёт, ответ заберёт entered. None: спросить не вышло"""
    going = {}
    try:
        found = within(2, addresses)
        for address in found if len(found) > 1 else []:
            going[address] = knock(address)
    except (OSError, TimeoutError) as e:
        print(f"Входы не проверил: {type(e).__name__}")
        return None
    return going


def entered(going, end):
    """Поломка или {} и адреса, которые страницу открыли. Не открыл ни один: это уже «Сайт не открывается»"""
    good = opened(going, end)
    # Отказ в соединении, у curl это 7: вход закрыт нарочно, руками или сторожем второй машины (deploy/front.sh off,
    # deploy/front/watch.sh). Гость получает отказ сразу и идёт на другой адрес, никто не ждёт: это не поломка
    silent = [a for a, p in going.items() if a not in good and p.returncode != 7]
    if good and len(good) + len(silent) < len(going):
        print(f"Входов закрыто отказом: {len(going) - len(good) - len(silent)}, гости идут на другой адрес")
    if not good or not silent:
        return {}, good
    todo = (
        "Кому из гостей достался молчащий адрес, тот ждёт страницу дольше. Сначала откройте сайт с телефона без Wi-Fi: "
        "молчать может и одна дорога от дома. Потом deploy/front.sh status. Молчит вторая машина, а ssh на неё есть: "
        "deploy/front.sh off, гости уйдут на главный за секунды. Нет и ssh: убрать её запись A у регистратора домена, "
        "это может только Саша"
    )
    return {SECOND: f"Адресов у домена {len(going)}, не ответили за 4 с: {len(silent)}. {todo}"}, good


def pin(address):
    """Дальше в этом запуске ходим на сайт только по этому адресу. Другой молчит, а urllib пробует адреса по очереди и ждал
    бы молчащий до своего срока: тогда здоровье и клипы мы бы видели через раз"""
    host = urllib.parse.urlsplit(SITE).hostname
    try:
        socket.inet_aton(address)
    except (OSError, TypeError):
        return
    real = socket.getaddrinfo
    socket.getaddrinfo = lambda name, *more, **kind: real(address if name == host else name, *more, **kind)


def opened(going, end):
    """Какими дорогами открылось. Ждёт не дольше end, опоздавших гасит"""
    good, left = [], dict(going)
    while True:
        for road, p in list(left.items()):
            if p.poll() is not None:
                del left[road]
                # Ответ уже целиком в трубе. Пусто: не ждём, трубу может держать открытой чужой потомок
                if p.returncode == 0 and (not p.stdout or select.select([p.stdout], [], [], 0)[0] and video(p.stdout.read1(1024))):
                    good.append(road)
        # Прокси важнее: по нему видно, что сайт открывается снаружи
        if not left or "proxy" in good or time.monotonic() >= end:
            break
        time.sleep(0.1)
    for p in left.values():
        p.kill()
        p.wait()
    return good


def explain(broken, going):
    """Сайт не открылся. Открылся другой дорогой: значит, сервер жив, так и скажем"""
    good = opened(going, time.monotonic() + (ROADS if DOWN in broken else 0))
    if DOWN not in broken:
        return broken
    if not good:
        return {DOWN: f"{broken[DOWN]}. Другой дорогой тоже не открылся. Проверьте сервер: docker compose ps и docker compose logs app"}
    about = (
        "Через прокси открывается: пропала дорога от дома до сервера, сам он ни при чём"
        if "proxy" in good
        else "Сервер свою страницу открывает: беда в дороге до него. Проверьте с телефона без Wi-Fi, у всех ли так"
    )
    return {f"{DOWN} из дома, а сервер отвечает": f"{broken[DOWN]}. {about}"}


def admin(key, page):
    with ask(f"{SITE}/admin/enter", key.encode(), {"Origin": SITE}) as r:
        cookie = r.headers["Set-Cookie"].split(";")[0]
    with ask(f"{SITE}/admin/{page}", headers={"Cookie": cookie}) as r:
        return json.load(r)


def video(head):
    """Начало ли это клипа, а не страницы ошибки"""
    return b"ftyp" in head[:16]


def clip(path):
    """Первый килобайт клипа, как его просит телевизор. Отдаёт его Caddy, а не приложение, поэтому страница может открываться, а клипы нет.
    Какой клип спросить, говорит сервер, каждый раз другой: пропал один файл, второй раз подряд не попадём"""
    with ask(f"{SITE}{path}", headers={"Range": "bytes=0-1023"}) as r:
        head = r.read(1024)
    if not video(head):
        raise ValueError(f"вместо клипа пришло другое, байт: {len(head)}")


def probe(path):
    """Отдаются ли клипы: {} или поломка. None: сказать нельзя, дома нет интернета"""
    fix = "Страницы при этом открываются, а песни у зрителей не начнутся. Проверьте на сервере Caddy, диск и папку с клипами"
    try:
        within(CLIP, lambda: clip(path))
    except (OSError, ValueError, http.client.HTTPException) as e:
        print(f"Клип не отдался: {why(e)}")
        # Ответил сам сервер: дорога ни при чём
        if isinstance(e, (urllib.error.HTTPError, ValueError)):
            return {CLIPS: f"Причина: {why(e)}. {fix}"}
        # Другие дороги спрашиваем, пока ждём соседей: срок NET на всё вместе
        end, going = time.monotonic() + NET, roads(path)
        # Страница только что открылась. Но интернет дома мог пропасть и в эту секунду
        here = online()
        good = opened(going, end if here else 0)
        if not here:
            return None
        if "proxy" in good:
            return {HOME: f"Причина: {why(e)}. Через прокси тот же клип отдаётся: барахлит дорога от дома до сервера, сам он ни при чём"}
        if good:
            return {HOME: f"Причина: {why(e)}. Сам себе сервер этот клип отдаёт: беда в дороге до него. Проверьте с телефона без Wi-Fi, идут ли песни"}
        return {CLIPS: f"Причина: {why(e)}. Другой дорогой клип тоже не пришёл. {fix}"}
    return {}


def look(key):
    """Что сломано: {название: что делать}, что ещё не в порядке: {название: с какого времени или None} и сколько комнат занято:
    (занято, всего) или None, если не узнать. Вместо всего None: сказать нельзя, дома нет интернета."""
    # Сначала в каждый адрес домена отдельно. Обычно это доли секунды; молчит один: ждём его не дольше DOOR
    going = doors()
    second, good = entered(going or {}, time.monotonic() + DOOR)
    # Что со входами, неизвестно: спросить не вышло или не ответил ни один. Прежнюю запись о них тогда не трогаем
    blind = {SECOND: None} if going is None or (going and not good) else {}
    if good and len(good) < len(going):
        pin(good[0])
    try:
        within(SITED, lambda: ask(f"{SITE}/tv").close())
    except (OSError, ValueError) as e:
        print(f"Сайт не открылся: {why(e)}")
        if not online():
            return None
        # Один адрес страницу только что открыл: сайт жив, сломан вход
        return second or {DOWN: f"Причина: {why(e)}"}, blind, None
    if not key:
        return second, blind, None
    try:
        data = within(SITED, lambda: admin(key, "data"))
        signs = data["signs"]
        rooms = data["census"]["taken"], data["limit"]
        # warn гости не замечают, ради него не будим. Но пока он есть, поломка не прошла
        broken = {s["what"]: s["todo"] for s in signs if s["level"] == "bad"}
        near = {s["what"]: s["since"] / 1000 if s.get("since") else None for s in signs}
        path = data.get("probe")
    except urllib.error.HTTPError as e:
        print(f"/admin ответил {e.code}: ключ в data/.env тот же, что на сервере?")
        return second, blind, None
    except (OSError, ValueError, KeyError, AttributeError) as e:
        print(f"Здоровье не узнал: {why(e)}")
        return second, blind, None
    # Прежний сервер о пробе не знает
    clips = probe(path) if path else {}
    return None if clips is None else ({**clips, **broken, **second}, {**near, **blind}, rooms)


def name(what):
    # «Обрывов: 7» и «Обрывов: 9» это одна и та же поломка. И «не открывается», какой дорогой ни спроси
    return next((x for x in (DOWN, CROWDED) if what.startswith(x)), None) or re.sub(r"\d+([.,]\d+)?", "N", what)


def load():
    """Что сломано по мнению сторожа. Читает и дежурство: clean говорит, когда поломки ещё не было, так оно узнаёт повторную"""
    try:
        book = json.loads(BOOK.read_text())
    except (OSError, ValueError):
        return {}
    if book.get(CROWDED) is True:  # так писали до 28 декабря 2026
        book[CROWDED] = {"clean": 0, "told": True}
    return book


def save(book):
    part = BOOK.with_suffix(".part")
    try:
        part.write_text(json.dumps(book, ensure_ascii=False))
        os.replace(part, BOOK)
    except OSError as e:
        print(f"Состояние не записал: {type(e).__name__}")


def crowd(told, rooms):
    """Наплыв ли это. Уже сказали: он длится, пока не станет меньше CALM"""
    return rooms[0] >= (CALM if told else CROWD)


def crowded(rooms):
    taken, limit = rooms
    return (
        f"{CROWDED}: занято {taken} комнат из {limit}",
        f"Занято {taken} комнат из {limit}. Когда места кончатся, новые гости увидят «Студия полна», "
        f"а у тех, кто уже смотрит, всё продолжится.\n\n"
        f"Будет 200 и число растёт: пора брать второй сервер под клипы. Debian 13, от 1 ядра и 2 ГБ памяти, диск от 30 ГБ, "
        f"канал 1 Гбит/с, трафик без лимита.\nКак поставить: docs/mirrors.md\n\n{SITE}/admin",
    )


def quiet(book, found, key):
    """О той же беде с клипами уже сказано под другим именем. О том, что они не отдаются совсем, говорим всегда"""
    if key == CLIPS or not key.startswith(SAME) or book.get(key, {}).get("told"):
        return False
    return CLIPS in found or any(k != key and k.startswith(SAME) and p.get("told") for k, p in book.items())


def count(book, found, near, rooms, last, now):
    """found: сломано, near: ещё не в порядке, last: прошлая проверка. Обновляет книгу поломок, отдаёт новые"""
    found = {name(what): (what, todo) for what, todo in found.items()}
    near = {name(what): since for what, since in near.items()}
    # Сайт лежит или /admin не ответил: обо всём, кроме самого сайта и его входов, ничего не известно
    unsure = rooms is None
    for key in found:
        # Успела пройти, а «Наладилось» так и не ушло: теперь это другая поломка
        if book.get(key, {}).get("clear", 0) >= SURE:
            del book[key]
    held = {key for key in found if quiet(book, found, key)}
    # Что клипы не отдаются совсем, видели пока один раз. Может и не подтвердиться, остальные до тех пор считаем как обычно
    once = CLIPS in found and book.get(CLIPS, {}).get("seen", 0) + 1 < SURE
    fresh = [key for key in found if not book.get(key, {}).get("seen") and key not in held]
    for key, (what, todo) in found.items():
        p = book.setdefault(key, {"clean": last, "seen": 0, "told": False})
        if not p["seen"]:
            # Сервер знает начало точнее: сам он видит беду, когда её уже набралось
            p["since"] = min(now, near.get(key) or now)
        p.update(what=what, todo=todo, seen=-TAIL if key in held and not once else p["seen"] + 1, clear=0)
    for key, p in list(book.items()):
        if key in found:
            p.pop("ended", None)
        elif key == CROWDED or (unsure and key not in (DOWN, SECOND)):
            # Лёг сайт: две неудачи подряд уже не выйдут, счёт начинаем заново. Не ответил один /admin: ничего не меняем
            if DOWN in found and 0 < p.get("seen", 0) < SURE:
                p["seen"] = 0
        elif key == HOME and once and p["seen"] and not p["told"]:
            # Не пришёл ниоткуда, значит, и домой. Иначе, чередуясь, они не дали бы друг другу двух раз подряд.
            # Подтвердилось, что ниоткуда, или счёт сбил лёгший сайт: о дороге домой забываем
            p["seen"] += 1
        elif not p["told"]:
            del book[key]
        # Память была 97%, стала 96%: ещё не наладилось. И с клипами не наладилось, раз они не отдаются совсем
        elif (key in near or CLIPS in found and (key == HOME or key.startswith(SAME))) and p["clear"] < SURE:
            p["clear"] = 0
            p.pop("ended", None)
        else:
            p["clear"] += 1
            p.setdefault("ended", now)
    if rooms and crowd(book.get(CROWDED, {}).get("told"), rooms):
        book.setdefault(CROWDED, {"clean": last, "told": False})
    elif rooms:
        book.pop(CROWDED, None)
    return fresh


def letters(book, rooms):
    """Что пора написать хозяину: [(поломка, тема, текст)]"""
    out, lies = [], DOWN in book and not book[DOWN]["clear"]
    for key, p in book.items():
        if key == CROWDED:
            if rooms and not p["told"]:
                out.append((key, *crowded(rooms)))
        elif lies and key != DOWN:
            continue
        elif p["told"] and p["clear"] >= SURE:
            minutes = max(1, round((p["ended"] - p["since"]) / 60))
            out.append((key, f"{FINE}: {p['what']}", f"Поломка длилась около {minutes} мин.\n\n{SITE}/admin"))
        elif not p["told"] and p["seen"] >= SURE:
            # Домашний компьютер живёт по своему поясу, а сервер и страница хозяина по Москве
            at = time.strftime("%H:%M", time.gmtime(p["since"] + 3 * 3600))
            out.append((key, p["what"], f"{p['what']}, с {at} МСК.\n\n{p['todo']}.\n\n{SITE}/admin"))
    return out


def post(env, subject, text, seconds=30):
    # Письмо считаем отправленным: дежурного зовём как обычно, а каждую минуту о том же не пробуем
    if env.get("MAIL_PAUSE"):
        return print(f"Письма на паузе, не шлю: {subject}")
    m = EmailMessage()
    m["Subject"] = f"Нейрогонёк: {subject}"
    m["From"] = env["MAIL_USER"]
    m["To"] = env.get("MAIL_TO") or env["MAIL_USER"]
    m["Date"] = formatdate(localtime=True)
    m["Message-ID"] = make_msgid(domain=env["MAIL_USER"].split("@")[-1])
    m.set_content(text)

    def send():
        with smtplib.SMTP_SSL(env["MAIL_HOST"], 465, timeout=seconds) as s:
            s.login(env["MAIL_USER"], env["MAIL_PASSWORD"])
            s.send_message(m)

    within(seconds, send)
    print(f"Письмо: {subject}")


def wake(env, call, words, wait=0):
    """Запускает дежурство, не дожидаясь пятиминутки. Отдельной задачей: простой потомок погас бы вместе со сторожем.
    fast: мы увидели поломку в первый раз, перепроверь и звони. letter: только words. Это темы и тексты писем, которые сейчас уйдут, о них звони сразу.
    wait: столько секунд ждём, пока позвонит. Зовём один раз за запуск, сколько бы всего ни сломалось: письма ждать не могут"""
    if not env.get("DUTY_HOOK"):
        return
    # Сторожа запустили на пробу с другим сайтом и папкой: дежурство возьмёт их же, а не настоящие
    same = [f"--setenv=WATCH_SITE={SITE}", f"--setenv=WATCH_DATA={DATA.resolve()}"]
    task = ["systemd-run", "--user", "--quiet", "--collect", f"--unit=neirogonek-duty-{call}-{time.time_ns()}", "--description=Нейрогонёк: быстрый звонок дежурному"]
    limits = ["--property=RuntimeMaxSec=4min", "--property=Nice=10", *(["--wait"] if wait else [])]
    try:
        subprocess.run([*task, *limits, *same, str(Path(__file__).resolve().with_name("duty.py")), call, *words], check=True, timeout=wait or LAUNCH)
    except (OSError, subprocess.SubprocessError) as e:
        print(f"Быстрый звонок дежурному не вышел: {type(e).__name__}")


def main():
    env = settings()
    if not all(env.get(k) for k in ("MAIL_HOST", "MAIL_USER", "MAIL_PASSWORD")):
        sys.exit("В data/.env нет почты: MAIL_HOST, MAIL_USER, MAIL_PASSWORD, образец в .env.example")
    if "--test" in sys.argv:
        return post(env, "проверка почты", f"Сторож умеет писать. Сломается сайт, письмо придёт сюда.\n\n{SITE}/admin")
    end = time.monotonic() + END
    found = look(env.get("ADMIN_KEY"))
    if found is None:
        return print("Дома нет интернета, пропускаю")
    broken, near, rooms = found
    now = time.time()
    last = BOOK.stat().st_mtime if BOOK.exists() else now
    book = load()
    fresh = count(book, broken, near, rooms, last, now)
    # Сразу: дежурство прочитает отсюда, а мы не потеряем счёт, что бы ни случилось с письмом
    save(book)
    words = lambda: [x for _, subject, text in letters(book, rooms) if not subject.startswith(FINE) for x in (subject, text)]
    if fresh:
        wake(env, "fast", words())
    if DOWN in broken:
        broken = explain(broken, roads())
        [(what, todo)] = broken.items()
        book[DOWN].update(what=what, todo=todo)
        save(book)
    for what, todo in broken.items():
        print(f"Сломано: {what}. {todo}")
    if words() and not fresh:
        wake(env, "letter", words(), wait=BELL)
    mail = letters(book, rooms)
    for i, (key, subject, text) in enumerate(mail):
        # Письма делят оставшееся время поровну: застряло одно, успеет другое
        share = max(0.1, end - time.monotonic()) / (len(mail) - i)
        try:
            post(env, subject, text, share)
        except (OSError, smtplib.SMTPException) as e:
            print(f"Письмо не ушло, повторю через минуту: {why(e)}")
            continue
        if subject.startswith(FINE):
            del book[key]
        else:
            book[key]["told"] = True
        save(book)


if __name__ == "__main__":
    main()
