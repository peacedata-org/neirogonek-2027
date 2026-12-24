#!/usr/bin/env python3
"""Сторож: раз в минуту смотрит на сайт с домашнего компьютера и пишет хозяину на почту, если он сломался.

Письмо приходит после двух неудач подряд и ещё одно, когда всё наладилось. Обычная выкладка в две неудачи не укладывается.
Настройки в data/.env, образец в .env.example. Запускает его deploy/timer.sh.
--test: прислать пробное письмо.
"""

import json
import os
import re
import smtplib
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


def look(key):
    """Что сломано: {название: что делать}, и что ещё не в порядке. None: сказать нельзя, дома нет интернета."""
    try:
        ask(f"{SITE}/tv").close()
    except (OSError, ValueError) as e:
        if not online():
            return None
        return {DOWN: f"Причина: {e}. Проверьте сервер: docker compose ps и docker compose logs app"}, ()
    if not key:
        return {}, ()
    try:
        with ask(f"{SITE}/admin/enter", key.encode(), {"Origin": SITE}) as r:
            cookie = r.headers["Set-Cookie"].split(";")[0]
        with ask(f"{SITE}/admin/data", headers={"Cookie": cookie}) as r:
            signs = json.load(r)["signs"]
            # warn гости не замечают, ради него не будим. Но пока он есть, поломка не прошла
            return {s["what"]: s["todo"] for s in signs if s["level"] == "bad"}, [s["what"] for s in signs]
    except urllib.error.HTTPError as e:
        print(f"/admin ответил {e.code}: ключ в data/.env тот же, что на сервере?")
        return {}, ()
    except (OSError, ValueError, KeyError, AttributeError) as e:
        print(f"Здоровье не узнал: {e}")
        return {}, ()


def name(what):
    # «Обрывов: 7» и «Обрывов: 9» это одна и та же поломка
    return re.sub(r"\d+([.,]\d+)?", "N", what)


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
                tell(f"Наладилось: {p['what']}", f"Поломка длилась около {minutes} мин.\n\n{SITE}/admin")
                del book[key]
            continue
        p.pop("ended", None)
        if p["seen"] >= SURE and not p["told"]:
            # Домашний компьютер живёт по своему поясу, а сервер и страница хозяина по Москве
            at = time.strftime("%H:%M", time.gmtime(p["since"] + 3 * 3600))
            tell(p["what"], f"{p['what']}, с {at} МСК.\n\n{p['todo']}.\n\n{SITE}/admin")
            p["told"] = True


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
    try:
        step(book, *found, time.time(), lambda subject, text: post(env, subject, text))
    except (OSError, smtplib.SMTPException) as e:
        print(f"Письмо не ушло, повторю через минуту: {e}")
    part = BOOK.with_suffix(".part")
    part.write_text(json.dumps(book, ensure_ascii=False))
    os.replace(part, BOOK)


if __name__ == "__main__":
    main()
