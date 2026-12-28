#!/usr/bin/env python3
"""Отрывок для «Кино наоборот» и «Рекламной паузы»: короткий кусок ролика или своего файла, который играет после ответа.

    tools/kino/cut.py "Мимино" ССЫЛКА_ИЛИ_ФАЙЛ 1:05 18      кладёт в data/kino/out и рисует лист кадров
    tools/kino/cut.py --take ["Фильм" …]                     проверенное переносит в data/clips, громкость как у песен

Название пишем как в app/server/questions.ts: из него получается имя файла, по нему игра отрывок и находит.
У рекламы вместо названия «реклама NN», номер из app/server/frames.ts.
Берём трейлеры и сцены с официальных каналов, не длиннее 22 секунд. В git ничего не попадает.
"""

import base64
import hashlib
import json
import re
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data"
OUT = DATA / "kino/out"
LONGEST = 22
LOUD = -16  # LUFS, как у песен: TARGET в app/server/songs.ts
# Мельче не надо: с мелкой шкалой нового ffmpeg Firefox держит первый кадр, если картинка началась позже звука
SCALE = ["-movie_timescale", "1000"]
RATE = "44100"  # не 48 кГц: на таком звуке приставка Яндекс ТВ роняет плеер
# Цвета BT.709 и пометка об этом: иначе телевизор на Android 9 теряет кадры, см. app/server/tint.ts
TINT = "setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv"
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


def looks(file, start=0):
    """Стандарт цвета из самого видео, а не из обёртки. Не подписан: мелкий кадр это BT.601"""
    shown = "frame=width,height,color_primaries,color_space"
    ask = ["ffprobe", "-v", "error", "-select_streams", "v:0", "-read_intervals", f"{start}%+#1", "-show_entries", shown]
    frame = json.loads(run(*ask, "-of", "json", file))["frames"][0]
    space = frame.get("color_space", "unknown")
    if space == "unknown" and (frame["width"] > 720 or frame["height"] > 480):
        space = "bt709"
    return frame.get("color_primaries"), space if space in ("bt709", "bt2020nc") else "smpte170m"


def cut(film, source, start, length):
    if not re.fullmatch(r"реклама \d\d", film) and f'"{film}"' not in (ROOT / "app/server/questions.ts").read_text():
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
        video = f"{crop}scale='min(854,2*trunc(iw*sar/2))':-2,scale=-2:'min(480,ih)',setsar=1,fps=25,"
        space = looks(raw, start)[1]
        matrix = "bt2020" if space == "bt2020nc" else space
        video += f"scale=in_color_matrix={matrix}:out_color_matrix=bt709:out_range=tv,format=yuv420p,{TINT}"
        sound = f"loudnorm=I=-16:TP=-1.5:LRA=11,afade=t=in:d=0.3,afade=t=out:st={max(0, length - 1)}:d=1"
        args = ["-c:v", "libx264", "-profile:v", "main", "-preset", "slow", "-crf", "22", "-maxrate", "1100k", "-bufsize", "2200k"]
        args += ["-g", "50", "-c:a", "aac", "-b:a", "128k", "-ar", RATE, "-ac", "2", *SCALE, "-movflags", "+faststart", "-map_metadata", "-1"]
        run("ffmpeg", "-y", "-ss", start, "-t", length, "-i", raw, "-vf", video, "-af", sound, *args, target)
    sheet = OUT / f"{name(film)}.jpg"
    run("ffmpeg", "-y", "-i", target, "-vf", f"fps=6/{length},scale=426:-2,tile=3x2", "-frames:v", "1", sheet)
    print(f"{film}: {target}\nлист кадров: {sheet}")


def loudness(file):
    return float(re.findall(r"I:\s+(-?[\d.]+) LUFS", run("ffmpeg", "-hide_banner", "-i", file, "-vn", "-af", "ebur128", "-f", "null", "-"))[-1])


def rate(file):
    return run("ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=sample_rate", "-of", "csv=p=0", file).strip()


def level(file, place):
    """За один проход loudnorm на коротком куске промахивается: меряем и дотягиваем до громкости песен, картинку не трогаем.
    Готовим рядом и ставим на место целиком: прежний отрывок в это время может идти в эфире"""
    with tempfile.TemporaryDirectory(dir=place.parent, prefix=".") as folder:
        target = Path(folder) / place.name
        shutil.copy2(file, target)
        fixed = target.with_suffix(".tmp.mp4")
        colors, space = looks(target)
        if colors != "bt709":
            # Отрывок нарезан раньше: ставим пометку, кадры не трогаем
            tag = f"h264_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients={1 if space == 'bt709' else 6}"
            run("ffmpeg", "-y", "-i", target, "-c", "copy", "-bsf:v", tag, *SCALE, "-movflags", "+faststart", fixed)
            fixed.replace(target)
        for _ in range(3):
            off = LOUD - loudness(target)
            if abs(off) <= 0.7 and rate(target) == RATE:
                break
            sound = f"volume={off:.2f}dB,alimiter=limit=0.84:level=false:attack=2:release=60"
            run("ffmpeg", "-y", "-i", target, "-c:v", "copy", "-af", sound, "-c:a", "aac", "-b:a", "128k", "-ar", RATE, *SCALE, "-movflags", "+faststart", fixed)
            fixed.replace(target)
        run("bun", ROOT / "tools/playlist/keyframes.ts", target)
        target.replace(place)


def take(films):
    files = [OUT / f"{name(x)}.mp4" for x in films] or list(OUT.glob("*.mp4"))
    with ThreadPoolExecutor(8) as pool:
        list(pool.map(lambda file: level(file, DATA / "clips" / file.name), files))
    print(f"Перенесено в data/clips: {len(files)}")


if __name__ == "__main__":
    if sys.argv[1:2] == ["--take"]:
        take(sys.argv[2:])
    elif len(sys.argv) == 5:
        cut(sys.argv[1], sys.argv[2], seconds(sys.argv[3]), float(sys.argv[4]))
    else:
        sys.exit(__doc__)
