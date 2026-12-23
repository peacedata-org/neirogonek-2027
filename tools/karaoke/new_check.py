"""Выборочная проверка готовых слов: режет клип ровно по строке и слушает только этот кусок.

new_check.py СКОЛЬКО_ПЕСЕН [ID ...]. Печатает только числа, без текстов.
"""
import random, subprocess, sys
import numpy as np
from rapidfuzz.fuzz import partial_ratio, ratio
from new_align import ROOT, W, norm, read, roman
from new_listen import hear, lang

random.seed(2027)
songs = {s["video"]: s for s in read(W / "list.json")}
mine = [v for v in read(W / "mine.json") if read(ROOT / f"data/karaoke/{v}.json")["lines"]]
pick = sys.argv[2:] or random.sample(mine, min(int(sys.argv[1]), len(mine)))
flat = lambda x: "".join(norm(w) for w in x.split())
total = good = 0
for v in pick:
    lines = read(ROOT / f"data/karaoke/{v}.json")["lines"]
    n = len(lines)
    out = []
    for k in sorted({int(n * q) for q in (0.05, 0.3, 0.55, 0.8, 0.97)}):
        a, b = lines[k]["start"], lines[k]["end"]
        cmd = ["ffmpeg", "-loglevel", "error", "-ss", str(max(0, a - 0.1)), "-t", str(b - a + 0.2), "-i", ROOT / f"data/clips/{v}.mp4", "-vn", "-ar", "16000", "-ac", "1", "-f", "f32le", "-"]
        full = np.frombuffer(subprocess.check_output(cmd), dtype="f")
        voice = np.load(W / f"{v}.voice.npy", mmap_mode="r")[int(max(0, a - 0.1) * 16000) : int((b + 0.1) * 16000)].astype("f")
        r = 0
        for x in (full, voice):  # в шумном концерте строку слышно только по отделённому голосу
            if r < 60:
                x = np.r_[np.zeros(4000, "f"), x, np.zeros(8000, "f")]
                got = flat(" ".join(w["word"] for w in hear(x, lang(songs[v]["song"]))))
                r = max(r, ratio(flat(lines[k]["text"]), got), ratio(roman(lines[k]["text"]), roman(got)))
        out.append(f"{int(a)}с:{r:.0f}")
        total, good = total + 1, good + (r >= 60)
    print(songs[v]["song"], "|", " ".join(out), flush=True)
print("кусков", total, "совпали", good, f"{100 * good / max(1, total):.0f}%")
