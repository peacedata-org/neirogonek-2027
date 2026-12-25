#!/usr/bin/env python3
"""Отрывок для «Кино наоборот»: короткий кусок ролика или своего файла, который играет после ответа.

    tools/kino/cut.py "Мимино" ССЫЛКА_ИЛИ_ФАЙЛ 1:05 18      кладёт в data/kino/out и рисует лист кадров
    tools/kino/cut.py --take                                 проверенное переносит в data/clips

Название пишем как в app/server/questions.ts: из него получается имя файла, по нему игра отрывок и находит.
Берём трейлеры и сцены с официальных каналов, не длиннее 22 секунд. В git ничего не попадает.
"""

import base64
import hashlib
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data"
OUT = DATA / "kino/out"
LONGEST = 22
LOAD = ["uvx", "--with", "yt-dlp[default]", "yt-dlp", "--proxy", "", "-q", "--no-warnings", "--no-playlist"]
LOAD += ["--js-runtimes", "node", "--force-keyframes-at-cuts", "--merge-output-format", "mp4"]
LOAD += ["-f", "bv*[height<=480][vcodec^=avc1]+ba[ext=m4a]/b[height<=480]/bv*[height<=720]+ba/b"]


def name(film):
    """То же, что sceneId в app/server/game.ts"""
    digest = hashlib.sha256(f"кино {film}".encode()).digest()
    return base64.urlsafe_b64encode(digest).decode()[:11]


def seconds(text):
    total = 0.0
    for part in str(text).split(":"):
        total = total * 60 + float(part)
    return total


def run(*command):
    done = subprocess.run([str(x) for x in command], capture_output=True, text=True)
    if done.returncode:
        sys.exit(f"Не вышло: {done.stderr.strip()[-600:]}")
    return done.stdout + done.stderr


def cut(film, source, start, length):
    if f'"{film}"' not in (ROOT / "app/server/questions.ts").read_text():
        print(f"Внимание: в questions.ts нет фильма «{film}»")
    length = min(length, LONGEST)
    OUT.mkdir(parents=True, exist_ok=True)
    target = OUT / f"{name(film)}.mp4"
    with tempfile.TemporaryDirectory() as folder:
        raw = Path(folder) / "raw.mp4"
        if source.startswith("http"):
            run(*LOAD, "--download-sections", f"*{start}-{start + length}", "-o", raw, "--", source)
            start = 0
        else:
            raw = Path(source)
        # Чёрные поля: рамку ищем по всему куску
        found = run("ffmpeg", "-hide_banner", "-ss", start, "-t", length, "-i", raw, "-vf", "cropdetect=24:2:0", "-an", "-f", "null", "-")
        crops = re.findall(r"crop=(\d+:\d+:\d+:\d+)", found)
        crop = f"crop={crops[-1]}," if crops else ""
        video = f"{crop}scale='min(854,2*trunc(iw*sar/2))':-2,scale=-2:'min(480,ih)',setsar=1,fps=25,format=yuv420p"
        sound = f"loudnorm=I=-16:TP=-1.5:LRA=11,afade=t=in:d=0.3,afade=t=out:st={max(0, length - 1)}:d=1"
        args = ["-c:v", "libx264", "-profile:v", "main", "-preset", "slow", "-crf", "22", "-maxrate", "1100k", "-bufsize", "2200k"]
        args += ["-g", "50", "-c:a", "aac", "-b:a", "128k", "-ar", "48000", "-ac", "2", "-movflags", "+faststart", "-map_metadata", "-1"]
        run("ffmpeg", "-y", "-ss", start, "-t", length, "-i", raw, "-vf", video, "-af", sound, *args, target)
    sheet = OUT / f"{name(film)}.jpg"
    run("ffmpeg", "-y", "-i", target, "-vf", f"fps=6/{length},scale=426:-2,tile=3x2", "-frames:v", "1", sheet)
    print(f"{film}: {target}\nлист кадров: {sheet}")


def take():
    n = 0
    for file in OUT.glob("*.mp4"):
        shutil.copy2(file, DATA / "clips" / file.name)
        n += 1
    print(f"Перенесено в data/clips: {n}")


if __name__ == "__main__":
    if sys.argv[1:] == ["--take"]:
        take()
    elif len(sys.argv) == 5:
        cut(sys.argv[1], sys.argv[2], seconds(sys.argv[3]), float(sys.argv[4]))
    else:
        sys.exit(__doc__)
