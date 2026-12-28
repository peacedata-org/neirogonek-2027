#!/usr/bin/env python3
"""Сторож: раз в минуту смотрит на сайт с домашнего компьютера и пишет хозяину на почту, если он сломался.

Письмо приходит после двух неудач подряд и ещё одно, когда всё наладилось. Обычная выкладка в две неудачи не укладывается.
Отдельное письмо, когда занято много комнат: пора думать о втором сервере.
Дежурного агента зовёт раньше письма, уже после первой неудачи: см. wake.
Настройки в data/.env, образец в .env.example. Запускает его deploy/timer.sh.
--test: прислать пробное письмо.
"""

import json
import os
import re
import shlex
import smtplib
import subprocess
import sys
import time
import urllib.error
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
FINE = "Наладилось"
# Столько секунд ждём ответа другой дорогой
ROADS = 6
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


def online():
    for url in OTHERS:
        try:
            ask(url).close()
            return True
        except urllib.error.HTTPError:
            return True
        except OSError:
            pass
    return False


def why(e):
    """Причина для журнала и письма, без адресов"""
    if isinstance(e, urllib.error.HTTPError):
        return f"HTTP {e.code}"
    e = getattr(e, "reason", None) or e
    text = e if isinstance(e, str) else f"{type(e).__name__}: {e}"
    return re.sub(r"\S*(\w\.\w|:\d|//)\S*", "…", text)


def roads():
    """Спрашивает сайт другими дорогами: через прокси этого компьютера и прямо на сервере. Не ждёт, ответ заберёт explain"""
    page = ["curl", "-fsS", "-m", "5", "-o", "/dev/null", f"{SITE}/tv"]
    asks = {"server": ["ssh", "-oBatchMode=yes", "-oConnectTimeout=4", "neirogonek", shlex.join([*page, "--connect-to", "::127.0.0.1:"])]}
    ways = urllib.request.getproxies()
    if ways.get(SITE.split(":")[0]) or ways.get("all"):
        asks["proxy"] = [*page, "--noproxy", ""]
    going = {}
    for road, ask in asks.items():
        try:
            going[road] = subprocess.Popen(ask, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except OSError as e:
            print(f"Другой дорогой не спросил: {type(e).__name__}")
    return going


def explain(broken, going):
    """Сайт не открылся. Открылся другой дорогой: значит, сервер жив, так и скажем"""
    end = time.monotonic() + ROADS
    # Прокси важнее: по нему видно, что сайт открывается снаружи
    while DOWN in broken and time.monotonic() < end and any(p.poll() is None for p in going.values()):
        if "proxy" in going and going["proxy"].poll() == 0:
            break
        time.sleep(0.1)
    good = [road for road, p in going.items() if p.poll() == 0]
    for p in going.values():
        if p.poll() is None:
            p.kill()
            p.wait()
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


def look(key):
    """Что сломано: {название: что делать}, что ещё не в порядке и сколько комнат занято: (занято, всего) или None, если не узнать.
    Вместо всего None: сказать нельзя, дома нет интернета."""
    try:
        ask(f"{SITE}/tv").close()
    except (OSError, ValueError) as e:
        print(f"Сайт не открылся: {why(e)}")
        if not online():
            return None
        return {DOWN: f"Причина: {why(e)}"}, (), None
    if not key:
        return {}, (), None
    try:
        with ask(f"{SITE}/admin/enter", key.encode(), {"Origin": SITE}) as r:
            cookie = r.headers["Set-Cookie"].split(";")[0]
        with ask(f"{SITE}/admin/data", headers={"Cookie": cookie}) as r:
            data = json.load(r)
            signs = data["signs"]
            rooms = data["census"]["taken"], data["limit"]
            # warn гости не замечают, ради него не будим. Но пока он есть, поломка не прошла
            return {s["what"]: s["todo"] for s in signs if s["level"] == "bad"}, [s["what"] for s in signs], rooms
    except urllib.error.HTTPError as e:
        print(f"/admin ответил {e.code}: ключ в data/.env тот же, что на сервере?")
        return {}, (), None
    except (OSError, ValueError, KeyError, AttributeError) as e:
        print(f"Здоровье не узнал: {why(e)}")
        return {}, (), None


def name(what):
    # «Обрывов: 7» и «Обрывов: 9» это одна и та же поломка. И «не открывается», какой дорогой ни спроси
    return DOWN if what.startswith(DOWN) else re.sub(r"\d+([.,]\d+)?", "N", what)


def step(book, found, near, now, tell):
    """found: сломано, near: ещё не в порядке. Обновляет книгу поломок. tell(тема, текст) бросает OSError, если письмо не ушло: тогда повторим через минуту."""
    found = {name(what): (what, todo) for what, todo in found.items()}
    near = {name(what) for what in near}
    for key, (what, todo) in found.items():
        p = book.setdefault(key, {"since": now, "seen": 0, "told": False})
        p.update(what=what, todo=todo, seen=p["seen"] + 1, clear=0)
    for key, p in list(book.items()):
        if key not in found:
            # Пока сайт лежит, об остальном ничего не известно
            if DOWN in found:
                continue
            # Память была 97%, стала 96%: ещё не наладилось
            if p["told"] and key in near:
                p["clear"] = 0
                p.pop("ended", None)
                continue
            p["clear"] += 1
            p.setdefault("ended", now)
            if not p["told"]:
                del book[key]
            elif p["clear"] >= SURE:
                minutes = max(1, round((p["ended"] - p["since"]) / 60))
                tell(f"{FINE}: {p['what']}", f"Поломка длилась около {minutes} мин.\n\n{SITE}/admin")
                del book[key]
            continue
        p.pop("ended", None)
        if p["seen"] >= SURE and not p["told"]:
            # Домашний компьютер живёт по своему поясу, а сервер и страница хозяина по Москве
            at = time.strftime("%H:%M", time.gmtime(p["since"] + 3 * 3600))
            tell(p["what"], f"{p['what']}, с {at} МСК.\n\n{p['todo']}.\n\n{SITE}/admin")
            p["told"] = True


def crowd(told, rooms, tell):
    """Писали ли уже о наплыве. rooms: (занято, всего) или None"""
    if not rooms:
        return told
    taken, limit = rooms
    if taken >= CROWD and not told:
        tell(
            f"{CROWDED}: занято {taken} комнат из {limit}",
            f"Занято {taken} комнат из {limit}. Когда места кончатся, новые гости увидят «Студия полна», "
            f"а у тех, кто уже смотрит, всё продолжится.\n\n"
            f"Будет 200 и число растёт: пора брать второй сервер под клипы. Debian 13, от 1 ядра и 2 ГБ памяти, диск от 30 ГБ, "
            f"канал 1 Гбит/с, трафик без лимита.\nКак поставить: docs/mirrors.md\n\n{SITE}/admin",
        )
        return True
    return told and taken >= CALM


def post(env, subject, text):
    m = EmailMessage()
    m["Subject"] = f"Нейрогонёк: {subject}"
    m["From"] = env["MAIL_USER"]
    m["To"] = env.get("MAIL_TO") or env["MAIL_USER"]
    m["Date"] = formatdate(localtime=True)
    m["Message-ID"] = make_msgid(domain=env["MAIL_USER"].split("@")[-1])
    m.set_content(text)
    with smtplib.SMTP_SSL(env["MAIL_HOST"], 465, timeout=20) as s:
        s.login(env["MAIL_USER"], env["MAIL_PASSWORD"])
        s.send_message(m)
    print(f"Письмо: {subject}")


def wake(env, *call):
    """Запускает дежурство, не дожидаясь пятиминутки. Отдельной задачей: простой потомок погас бы вместе со сторожем.
    "fast": мы увидели поломку в первый раз, перепроверь и звони. "letter", тема, текст: сейчас уйдёт письмо, звони сразу. Этого звонка ждём, но не дольше пяти секунд"""
    if not env.get("DUTY_HOOK"):
        return
    # Сторожа запустили на пробу с другим сайтом и папкой: дежурство возьмёт их же, а не настоящие
    same = [f"--setenv=WATCH_SITE={SITE}", f"--setenv=WATCH_DATA={DATA.resolve()}"]
    task = ["systemd-run", "--user", "--quiet", "--collect", f"--unit=neirogonek-duty-{call[0]}-{time.time_ns()}", "--description=Нейрогонёк: быстрый звонок дежурному"]
    limits = ["--property=RuntimeMaxSec=4min", "--property=Nice=10", *(["--wait"] if call[0] == "letter" else [])]
    try:
        subprocess.run([*task, *limits, *same, str(Path(__file__).resolve().with_name("duty.py")), *call], check=True, timeout=5)
    except (OSError, subprocess.SubprocessError) as e:
        print(f"Быстрый звонок дежурному не вышел: {type(e).__name__}")


def main():
    env = settings()
    if not all(env.get(k) for k in ("MAIL_HOST", "MAIL_USER", "MAIL_PASSWORD")):
        sys.exit("В data/.env нет почты: MAIL_HOST, MAIL_USER, MAIL_PASSWORD, образец в .env.example")
    if "--test" in sys.argv:
        return post(env, "проверка почты", f"Сторож умеет писать. Сломается сайт, письмо придёт сюда.\n\n{SITE}/admin")
    found = look(env.get("ADMIN_KEY"))
    if found is None:
        return print("Дома нет интернета, пропускаю")
    try:
        book = json.loads(BOOK.read_text())
    except (OSError, ValueError):
        book = {}
    broken, near, rooms = found
    if any(name(what) not in book for what in broken):
        wake(env, "fast")
    if DOWN in broken:
        broken = explain(broken, roads())
    for what, todo in broken.items():
        print(f"Сломано: {what}. {todo}")

    def tell(subject, text):
        if not subject.startswith(FINE):
            wake(env, "letter", subject, text)
        post(env, subject, text)

    told = book.pop(CROWDED, False)
    # Врозь: не ушло одно письмо, другое всё равно пробуем
    try:
        told = crowd(told, rooms, tell)
    except (OSError, smtplib.SMTPException) as e:
        print(f"Письмо о гостях не ушло, повторю через минуту: {e}")
    try:
        step(book, broken, near, time.time(), tell)
    except (OSError, smtplib.SMTPException) as e:
        print(f"Письмо не ушло, повторю через минуту: {e}")
    if told:
        book[CROWDED] = True
    part = BOOK.with_suffix(".part")
    part.write_text(json.dumps(book, ensure_ascii=False))
    os.replace(part, BOOK)


if __name__ == "__main__":
    main()
