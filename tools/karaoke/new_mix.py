"""Второе, независимое распознавание: полный звук клипа, другие границы кусков."""
import json, subprocess, sys, time
import numpy as np
from new_listen import ROOT, W, lang, words

for s in json.loads((W / "list.json").read_text()):
    out = W / (s["video"] + ".mix.json")
    if out.exists() or (W / "stop-mix").exists():
        continue
    t = time.time()
    cmd = ["ffmpeg", "-loglevel", "error", "-threads", "1", "-i", ROOT / "data/clips" / (s["video"] + ".mp4"), "-vn", "-ar", "16000", "-ac", "1", "-f", "f32le", "-"]
    x = np.frombuffer(subprocess.check_output(cmd), dtype="f")
    try:
        r = words(x, lang(s["song"]), 25, 20)
    except Exception as e:
        print("ошибка", s["song"], repr(e)[:200], flush=True)
        continue
    tmp = out.with_suffix(".tmp")
    tmp.write_text(json.dumps(r, ensure_ascii=False))
    tmp.replace(out)
    print(len(r), round(time.time() - t, 1), s["song"], flush=True)
