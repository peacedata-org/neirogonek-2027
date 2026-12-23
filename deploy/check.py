#!/usr/bin/env python3
"""Зеркало: песни и реплики лежат дома и на сервере, испорченную копию лечим целой.

Сам файл портится молча: размер и дата прежние, а содержимое другое, поэтому rsync такого не видит.
Сверяем отпечатки обеих сторон с эталоном data/server/sums.json. Зовёт sync.sh, можно и отдельно.
--dry: только рассказать, ничего не менять.
"""

import json
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HOST = "neirogonek"
FAR = os.environ.get("CHECK_FAR", "/srv/neirogonek/data")
NEAR = Path(
    sys.argv[1] if len(sys.argv) > 1 and sys.argv[1][0] != "-" else Path(__file__).parents[1] / "data"
).resolve()
DRY = "--dry" in sys.argv
BOOK = NEAR / "server/sums.json"
# Строка на файл: отпечаток, размер, дата, имя. Пропавшие просто не попадут в ответ
SCRIPT = r"""cd "$1" && tr '\n' '\0' | xargs -0 -r -n 40 -P "$2" sh -c 'for f; do
[ -f "$f" ] && s=$(sha256sum <"$f") && echo "${s%% *} $(stat -c "%s %Y" "$f") $f"; done; true' sh"""


def look(command, names):
    out = subprocess.run(command, input="\n".join(names), capture_output=True, text=True, check=True).stdout
    found = {}
    for line in out.splitlines():
        digest, size, at, name = line.split(" ", 3)
        found[name] = (digest, int(size), int(at))
    return found


def copy(names, source, target):
    if names and not DRY:
        # -c: размер и дата совпадают, без него rsync испорченный файл пропустит
        subprocess.run(
            ["rsync", "-ac", "--files-from=-", source, target], input="\n".join(names), text=True, check=True
        )


def judge(near, far, known):
    """Что делать с файлом: ok, near (лечим дом), far (лечим сервер), skip (ещё не синхронизирован), lost."""
    if not near and not far:
        return "gone"  # убрали с обеих сторон
    if near and far and near[0] == far[0]:
        return "ok"
    if near and far and near[1:] != far[1:]:
        return "skip"  # файл дома заменили нарочно, на сервер его отнесёт sync.sh
    if near and near[0] == known or near and not far and not known:
        return "far"
    if far and far[0] == known:
        return "near"
    return "lost"


def main():
    names = (NEAR / "server/files").read_text().split("\n")
    book = json.loads(BOOK.read_text()) if BOOK.exists() else {}
    # Песню, пропавшую дома, список уже не покажет, а эталон помнит. Старые реплики sync.sh убирает нарочно
    names = {n for n in names if n} | {n for n in book if not n.startswith("phrases/")}
    names = sorted(names | {f"phrases/{p.name}" for p in (NEAR / "phrases").glob("*.mp3")})
    with ThreadPoolExecutor() as pool:
        near = pool.submit(look, ["sh", "-c", SCRIPT, "sh", str(NEAR), "4"], names)
        remote = "nice -n 19 ionice -c3 sh -c '" + SCRIPT.replace("'", "'\\''") + f"' sh {FAR} 2"
        far = pool.submit(look, ["ssh", HOST, remote], names)
        near, far = near.result(), far.result()
    todo = {"ok": [], "near": [], "far": [], "skip": [], "lost": [], "gone": []}
    for n in names:
        todo[judge(near.get(n), far.get(n), book.get(n))].append(n)
    copy(todo["far"], f"{NEAR}/", f"{HOST}:{FAR}/")
    copy(todo["near"], f"{HOST}:{FAR}/", f"{NEAR}/")
    if not DRY:
        part = BOOK.with_suffix(".part")
        part.write_text(
            json.dumps(
                {n: near[n][0] for n in todo["ok"]}
                | {n: book[n] for n in names if n in book and n not in todo["ok"] and n not in todo["gone"]}
            )
        )
        os.replace(part, BOOK)
    print(f"   Одинаковы дома и на сервере: {len(todo['ok'])} из {len(names)}")
    for key, text in (
        ("far", "вылечено на сервере"),
        ("near", "вылечено дома"),
        ("skip", "ждут отправки"),
        ("lost", "НЕЧЕМ ЛЕЧИТЬ"),
    ):
        if todo[key]:
            print(f"   {text}: {len(todo[key])}, например {todo[key][0]}")
    sys.exit(1 if todo["lost"] else 0)


if __name__ == "__main__":
    main()
