from data import *
import subprocess, re

out = {}
for s, v in songs.items():
    log = subprocess.run(
        [
            "ffmpeg",
            "-hide_banner",
            "-nostats",
            "-threads",
            "1",
            "-i",
            media / "clips" / (v + ".mp4"),
            "-vn",
            "-af",
            "silencedetect=n=-58dB:d=8",
            "-f",
            "null",
            "-",
        ],
        capture_output=True,
        text=True,
        check=True,
    ).stderr
    spans = re.findall(r"silence_(?:start|end): ([.0-9]+)", log)
    if spans:
        out[v] = list(map(float, spans))
        print(s, spans, flush=True)
save(cache / "silence.json", out)
