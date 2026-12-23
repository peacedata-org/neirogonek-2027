from data import *
import sys, re, subprocess
from faster_whisper import WhisperModel, BatchedInferencePipeline

m = BatchedInferencePipeline(
    model=WhisperModel(
        sys.argv[1], device="cuda", compute_type="float16", cpu_threads=2
    )
)
for i, (s, v) in enumerate(songs.items()):
    out = cache / (v + ".json")
    if out.exists() or (len(sys.argv) > 2 and str(i) not in sys.argv[2:]):
        continue
    lang = next(
        (
            l
            for name, l in [
                ("Desireless", "fr"),
                ("Alizée", "fr"),
                ("In-Grid", "fr"),
                ("O-Zone", "ro"),
                ("Kaoma", "pt"),
                ("Los del", "es"),
                ("Feliz", "es"),
            ]
            if name in s
        ),
        "ru" if re.search("[а-я]", s.lower()) else "en",
    )
    clip = media / "clips" / (v + ".mp4")
    d = float(
        subprocess.check_output(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "csv=p=0",
                clip,
            ]
        )
    )
    segments, _ = m.transcribe(
        __import__("numpy").frombuffer(
            subprocess.check_output(
                [
                    "ffmpeg",
                    "-loglevel",
                    "error",
                    "-threads",
                    "1",
                    "-i",
                    clip,
                    "-vn",
                    "-ar",
                    "16000",
                    "-ac",
                    "1",
                    "-f",
                    "f32le",
                    "-",
                ]
            ),
            dtype="float32",
        ),
        language=lang,
        batch_size=8,
        beam_size=1,
        word_timestamps=True,
        clip_timestamps=[
            dict(start=a, end=min(a + 25, d)) for a in range(0, int(d), 25)
        ],
        vad_filter=False,
    )
    words = [
        [w.start, w.end, w.word.strip(), round(w.probability, 3)]
        for seg in segments
        for w in seg.words
    ]
    save(out, dict(duration=d, words=words))
    print(i, s, len(words), flush=True)
