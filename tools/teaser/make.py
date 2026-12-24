"""Немой ролик для телевизора на лендинге: куски четырёх клипов со словами, как в эфире.
Запуск: python tools/teaser/make.py [папка data]. Результат лежит в data/clips и в git не попадает."""

import json
import subprocess
import sys
import tempfile
from pathlib import Path

DATA = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).parents[2] / "data")
# Имя из 11 знаков: по такому адресу клипы отдаёт и Caddy, и приложение
OUT = DATA / "clips" / "teaser-2027.mp4"
W, H, FPS = 640, 360, 25
# В этих файлах чёрные поля по бокам
BARS = {"jH8HCdDcRjI": "crop=652:480:101:0,"}
# Клип, с какой секунды, сколько, что играет
CUTS = [
    ("jH8HCdDcRjI", 47.9, 6.2, "Людмила Гурченко — Пять минут"),
    ("xviBEvbxgZ0", 37.9, 7.2, "Дискотека Авария — Новогодняя"),
    ("E8gmARGvPlI", 35.8, 7.0, "Wham! — Last Christmas"),
    ("pESX7mQwTNU", 46.8, 6.4, "Верка Сердючка — Новогодняя"),
]
STYLE = """[Script Info]
PlayResX: 640
PlayResY: 360
[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV
Style: words,Noto Sans,27,&H00FFFFFF,&H00160A05,&H00160A05,-1,3,6,0,2,20,20,24
Style: song,Noto Sans,21,&H00FFFFFF,&H00160A05,&H00160A05,-1,3,5,0,7,18,18,18
[Events]
Format: Layer, Start, End, Style, Text
"""


def clock(t: float) -> str:
    return f"0:{int(t // 60):02}:{t % 60:05.2f}"


with tempfile.TemporaryDirectory() as tmp:
    parts = []
    for n, (clip, at, long, song) in enumerate(CUTS):
        lines = json.loads((DATA / "karaoke" / f"{clip}.json").read_text())["lines"]
        rows = [f"Dialogue: 0,{clock(0)},{clock(long)},song,{song}"]
        for x in lines:
            start, end = max(0, x["start"] - at), min(long, x["end"] - at)
            if end - start > 0.4:
                rows.append(f"Dialogue: 1,{clock(start)},{clock(end)},words,{x['text']}")
        ass = Path(tmp, f"{n}.ass")
        ass.write_text(STYLE + "\n".join(rows) + "\n")
        part = Path(tmp, f"{n}.mp4")
        # Между клипами мелькают помехи, как при переключении канала
        look = (
            f"{BARS.get(clip, '')}fps={FPS},scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},setsar=1,"
            f"subtitles={ass},noise=alls=100:allf=t:enable='lt(t,0.2)',eq=brightness=0.25:saturation=0.2:enable='lt(t,0.2)'"
        )
        cmd = ["ffmpeg", "-v", "error", "-y", "-ss", str(at), "-t", str(long), "-i", str(DATA / "clips" / f"{clip}.mp4")]
        cmd += ["-an", "-vf", look, "-c:v", "libx264", "-preset", "slow", "-crf", "27", "-maxrate", "700k"]
        subprocess.run([*cmd, "-bufsize", "1400k", "-pix_fmt", "yuv420p", str(part)], check=True)
        parts.append(f"file '{part}'")
    Path(tmp, "list").write_text("\n".join(parts))
    join = ["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", f"{tmp}/list", "-c", "copy"]
    subprocess.run([*join, "-movflags", "+faststart", str(OUT)], check=True)
print(OUT, OUT.stat().st_size // 1024, "КБ")
