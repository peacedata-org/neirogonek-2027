from data import cache, songs, save
from faster_whisper import WhisperModel
from pathlib import Path
import numpy as np, sys, re

m = WhisperModel(
    str(
        next(
            (
                Path.home()
                / ".cache/huggingface/hub/models--Systran--faster-whisper-base/snapshots"
            ).iterdir()
        )
    ),
    device="cpu",
    compute_type="int8",
    cpu_threads=1,
)
for arg in sys.argv[1:]:
    i, t, n = map(int, arg.split(":"))
    s = list(songs)[i]
    v = songs[s]
    p = cache / "v2" / (v + ".voice.npy")
    lang = (
        "ru"
        if re.search("[а-я]", s.lower())
        else "fr"
        if "Alizée" in s or "In-Grid" in s
        else "en"
    )
    x = np.load(p, mmap_mode="r")[t * 16000 : (t + n) * 16000].astype("f")
    seg, _ = m.transcribe(
        x,
        language=lang,
        beam_size=2,
        temperature=0,
        condition_on_previous_text=False,
        word_timestamps=True,
    )
    w = [
        [round(t + word.start, 2), word.word, round(word.probability, 2)]
        for z in seg
        for word in z.words
    ]
    save(cache / "v2" / f"{v}.{t}.second", w)
    print(i, t, " ".join(a[1] for a in w)[:110], flush=True)
