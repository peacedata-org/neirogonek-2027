"""Музыка «Особого момента»: сочинена и синтезирована здесь, без чужих записей и сэмплов.

Запуск: python3 tools/moment/music.py ПАПКА_ДЛЯ_WAV
Пишет app/web/parts/moment/theme.mp3 (тема с хвостом: следующий круг начинается на LOOP-й секунде, поверх затухания)
и finale.mp3 (короткий финал на «Да»). Нужны numpy, scipy и ffmpeg.
"""

import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, fftconvolve, sosfilt

SR = 44100
BEAT = 60 / 63
BAR = 3 * BEAT
BARS = 24
LOOP = BARS * BAR  # это же число стоит в app/web/parts/moment-tv.ts
TAIL = 6.0
rng = np.random.default_rng(2027)
OUT = Path(__file__).resolve().parents[2] / "app/web/parts/moment"

NAMES = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


def midi(note: str) -> int:
    sharp = note.count("#") - note.count("b")
    return 12 * (int(note[-1]) + 1) + NAMES[note[0]] + sharp


def hz(note: str) -> float:
    return 440 * 2 ** ((midi(note) - 69) / 12)


class Mix:
    """Стереодорожка: сухой звук и посыл в общий зал."""

    def __init__(self, seconds: float):
        self.dry = np.zeros((int(seconds * SR), 2))
        self.wet = np.zeros_like(self.dry)

    def add(self, x: np.ndarray, at: float, gain: float, pan: float, send: float):
        i = int(at * SR)
        x = x[: max(0, len(self.dry) - i)]
        side = np.array([np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)])
        both = gain * x[:, None] * side
        self.dry[i : i + len(x)] += both
        self.wet[i : i + len(x)] += send * both

    def render(self) -> np.ndarray:
        n = int(3.6 * SR)
        t = np.arange(n) / SR
        hall = rng.standard_normal((n, 2)) * np.exp(-t / 0.62)[:, None]
        hall *= np.minimum(1, t / 0.03)[:, None]
        hall = sosfilt(butter(2, [180, 4200], "band", fs=SR, output="sos"), hall, axis=0)
        hall /= np.sqrt((hall**2).sum(axis=0))
        room = np.stack([fftconvolve(self.wet[:, k], hall[:, k])[: len(self.dry)] for k in (0, 1)], axis=1)
        x = sosfilt(butter(2, 32, "high", fs=SR, output="sos"), self.dry + room, axis=0)
        fade = int(1.5 * SR)
        x[-fade:] *= np.cos(np.linspace(0, np.pi / 2, fade))[:, None] ** 2
        return x


def strings(f: float, length: float, bright: float = 1.0, attack: float = 0.7, release: float = 1.3) -> np.ndarray:
    """Группа струнных: пять чуть расстроенных голосов со своим вибрато."""
    n = int((length + release) * SR)
    t = np.arange(n) / SR
    out = np.zeros(n)
    for _ in range(5):
        cents = rng.normal(0, 5)
        rate, depth = rng.uniform(4.6, 5.6), rng.uniform(3, 6)
        bend = cents + depth * np.minimum(1, t / 1.2) * np.sin(2 * np.pi * rate * t + rng.uniform(0, 6.28))
        phase = 2 * np.pi * np.cumsum(f * 2 ** (bend / 1200)) / SR
        for k in range(1, 15):
            if f * k > 9000:
                break
            tone = 1 / k**1.15 / np.sqrt(1 + (f * k / (1300 * bright)) ** 4)
            out += tone * np.sin(k * phase + rng.uniform(0, 6.28))
    rise = np.sin(np.pi / 2 * np.minimum(1, t / attack)) ** 2
    fall = np.cos(np.pi / 2 * np.clip((t - length) / release, 0, 1)) ** 2
    return out * rise * fall / 5


def harp(f: float, length: float = 3.2) -> np.ndarray:
    t = np.arange(int(length * SR)) / SR
    out = np.zeros(len(t))
    life = 1.5 * (220 / f) ** 0.35
    for k in range(1, 11):
        fk = f * k * np.sqrt(1 + 0.00012 * k * k)
        if fk > 9000:
            break
        # щипок ближе к середине струны: чётные обертоны слабее
        out += abs(np.sin(np.pi * k * 0.38)) / k**1.5 * np.exp(-t * (0.8 + 0.42 * k) / life) * np.sin(2 * np.pi * fk * t)
    return out * np.minimum(1, t / 0.004) * np.cos(np.pi / 2 * np.clip(t / length, 0, 1)) ** 0.5


def celesta(f: float, length: float = 2.8) -> np.ndarray:
    t = np.arange(int(length * SR)) / SR
    out = np.zeros(len(t))
    for ratio, amp, life in ((1, 1, 0.95), (2, 0.16, 0.5), (4, 0.22, 0.28), (6.1, 0.04, 0.09)):
        if f * ratio < 12000:
            out += amp * np.exp(-t / life) * np.sin(2 * np.pi * f * ratio * t)
    return out * np.minimum(1, t / 0.003) * np.cos(np.pi / 2 * t / length)


# Гармония: бас, три-четыре голоса струнных, ноты арфы по восьмым
CHORDS = {
    "D": ("D2", ["A3", "D4", "F#4"], ["D3", "A3", "D4", "F#4", "D4", "A3"]),
    "G/D": ("D2", ["B3", "D4", "G4"], ["D3", "B3", "D4", "G4", "D4", "B3"]),
    "Bm": ("B1", ["B3", "D4", "F#4"], ["B2", "F#3", "B3", "D4", "B3", "F#3"]),
    "G": ("G2", ["B3", "D4", "G4"], ["G2", "D3", "G3", "B3", "D4", "B3"]),
    "Gmaj": ("G2", ["B3", "D4", "F#4"], ["G2", "D3", "B3", "D4", "F#4", "D4"]),
    "D/F#": ("F#2", ["A3", "D4", "F#4"], ["F#2", "D3", "A3", "D4", "A3", "D3"]),
    "Em": ("E2", ["B3", "E4", "G4"], ["E3", "B3", "E4", "G4", "E4", "B3"]),
    "Em7": ("E2", ["B3", "D4", "G4"], ["E3", "B3", "D4", "G4", "D4", "B3"]),
    "Asus": ("A2", ["A3", "D4", "E4"], ["A2", "E3", "A3", "D4", "A3", "E3"]),
    "A": ("A2", ["A3", "C#4", "E4"], ["A2", "E3", "A3", "C#4", "A3", "E3"]),
    "F#m": ("F#2", ["A3", "C#4", "F#4"], ["F#2", "C#3", "A3", "C#4", "A3", "C#3"]),
    "Gm": ("G2", ["Bb3", "D4", "G4"], ["G2", "D3", "Bb3", "D4", "G4", "D4"]),
    "D/A": ("A2", ["A3", "D4", "F#4"], ["A2", "F#3", "A3", "D4", "A3", "F#3"]),
}
# 24 такта на три четверти: тема, середина, тема с тёплым минорным вздохом
PLAN = "D G/D D Bm Gmaj D/F# Em7 A Bm F#m G D/F# Em Bm G Asus D G/D Bm D/F# G Gm D/A D".split()
# Мелодия: такт, доля, нота, длина в долях
FIRST = [
    (0, 0, "F#5", 2), (0, 2, "A5", 1), (1, 0, "G5", 1.5), (1, 1.5, "F#5", 0.5), (1, 2, "D5", 1),
    (2, 0, "E5", 1), (2, 1, "F#5", 2), (3, 0, "D5", 2), (3, 2, "C#5", 1),
    (4, 0, "B4", 1), (4, 1, "D5", 1), (4, 2, "F#5", 1), (5, 0, "A5", 2), (5, 2, "F#5", 1),
    (6, 0, "G5", 1), (6, 1, "E5", 1), (6, 2, "D5", 1), (7, 0, "E5", 3),
]
MIDDLE = [
    (8, 0, "D5", 1.5), (8, 1.5, "C#5", 0.5), (8, 2, "B4", 1), (9, 0, "A4", 2), (9, 2, "C#5", 1),
    (10, 0, "B4", 1), (10, 1, "D5", 1), (10, 2, "G5", 1), (11, 0, "F#5", 3),
    (12, 0, "G5", 1.5), (12, 1.5, "F#5", 0.5), (12, 2, "E5", 1), (13, 0, "D5", 2), (13, 2, "F#5", 1),
    (14, 0, "B5", 2), (14, 2, "A5", 1), (15, 0, "E5", 3),
]
LAST = [
    (16, 0, "F#5", 2), (16, 2, "A5", 1), (17, 0, "B5", 1.5), (17, 1.5, "A5", 0.5), (17, 2, "G5", 1),
    (18, 0, "F#5", 1), (18, 1, "D5", 2), (19, 0, "A5", 2), (19, 2, "F#5", 1),
    (20, 0, "G5", 1), (20, 1, "B5", 1), (20, 2, "D6", 1), (21, 0, "Bb5", 2), (21, 2, "G5", 1),
    (22, 0, "F#5", 2), (22, 2, "E5", 1), (23, 0, "D5", 2.6),
]


def human(at: float) -> float:
    return max(0.0, at + rng.normal(0, 0.006))


def theme() -> np.ndarray:
    m = Mix(LOOP + TAIL)
    # Середина громче краёв: начало и конец круга одинаково тихие
    swell = lambda bar: 0.72 + 0.28 * np.sin(np.pi * min(1, max(0, bar / (BARS - 1)))) ** 0.8  # noqa: E731
    for bar, name in enumerate(PLAN):
        bass, voices, plucks = CHORDS[name]
        at, loud = bar * BAR, swell(bar)
        m.add(strings(hz(bass), BAR, 0.6), at, 0.085 * loud, 0.15, 0.25)
        for k, v in enumerate(voices):
            m.add(strings(hz(v), BAR, 0.75), at, 0.043 * loud, (-0.55, 0.0, 0.5)[k], 0.5)
        for k, v in enumerate(plucks):
            if bar == BARS - 1 and k > 3:
                break  # последний такт выдыхает
            m.add(harp(hz(v)), human(at + k * BEAT / 2), (0.17 if k == 0 else 0.11) * loud, -0.3, 0.45)
    for bar, beat, note, _ in FIRST:
        m.add(celesta(hz(note)), human(bar * BAR + beat * BEAT), 0.12, 0.3, 0.7)
    for bar, beat, note, length in MIDDLE + LAST:
        at = bar * BAR + beat * BEAT
        m.add(strings(hz(note), length * BEAT * 0.96, 1.15, 0.22, 0.6), at, 0.085, 0.1, 0.6)
        if bar >= 16:
            m.add(strings(hz(note) / 2, length * BEAT * 0.96, 0.9, 0.25, 0.6), at, 0.05, -0.15, 0.5)
            m.add(celesta(hz(note) * (1 if midi(note) > 81 else 2)), human(at), 0.035, 0.35, 0.8)
    return m.render()


def finale() -> np.ndarray:
    m = Mix(22.0)
    # Взлёт арфы и колокольчики, потом три широких аккорда и покой
    run = "D3 F#3 A3 D4 E4 F#4 A4 D5 E5 F#5 A5 D6".split()
    for k, v in enumerate(run):
        m.add(harp(hz(v)), k * 0.085, 0.1 + 0.006 * k, -0.5 + k * 0.08, 0.6)
    at = 1.05
    line = [("G", 2, "B5"), ("A", 1, "C#6"), ("Bm", 2, "D6"), ("G", 1, "B5"), ("D/A", 2, "A5"), ("A", 1, "E5"), ("D", 6, "D5")]
    m.add(strings(hz("D2"), 2 * BEAT, 0.7, 0.3), at, 0.11, 0.1, 0.4)
    for k, v in enumerate(["A3", "D4", "F#4", "A4", "F#5"]):
        m.add(strings(hz(v), 2 * BEAT, 1.2, 0.25), at, 0.06, -0.5 + k * 0.25, 0.6)
    for k, v in enumerate(["D6", "F#6", "A6"]):
        m.add(celesta(hz(v)), at + k * 0.12, 0.07, 0.3, 0.8)
    at += 2 * BEAT
    for name, beats, top in line:
        bass, voices, plucks = CHORDS[name]
        long = beats * BEAT
        last = name == "D"
        m.add(strings(hz(bass), long, 0.7, 0.3, 2.6 if last else 0.9), at, 0.11, 0.1, 0.4)
        for k, v in enumerate(voices):
            m.add(strings(hz(v), long, 1.0, 0.3, 2.6 if last else 0.9), at, 0.055, (-0.55, 0.0, 0.5)[k], 0.6)
        m.add(strings(hz(top), long, 1.2, 0.2, 2.6 if last else 0.6), at, 0.095, 0.1, 0.6)
        for k in range(min(beats * 2, 6)):
            m.add(harp(hz(plucks[k])), human(at + k * BEAT / 2), 0.12, -0.3, 0.5)
        m.add(celesta(hz(top)), at, 0.06, 0.35, 0.8)
        if last:
            for k, v in enumerate(["A5", "D6", "F#6", "A6", "D7"]):
                m.add(celesta(hz(v)), at + 1.2 + k * 0.28, 0.055, 0.4 - 0.15 * k, 0.9)
        at += long
    return m.render()


def loudness(path: Path) -> tuple[float, float]:
    cmd = ["ffmpeg", "-hide_banner", "-nostats", "-i", path, "-af", "ebur128=peak=true", "-f", "null", "-"]
    lines = subprocess.run(cmd, capture_output=True, text=True, check=True).stderr.rsplit("Summary:", 1)[1].split("\n")
    get = lambda key: float(next(x for x in lines if x.strip().startswith(key)).split(":")[1].split()[0])  # noqa: E731
    return get("I:"), get("Peak:")


def write(name: str, x: np.ndarray, target: float, rate: str, tmp: Path):
    """Ровный множитель на всю запись: динамику не трогаем, компрессора нет."""
    wav = tmp / f"{name}.wav"
    x = x / np.abs(x).max() * 0.5
    wavfile.write(wav, SR, x.astype(np.float32))
    level, peak = loudness(wav)
    gain = min(target - level, -1.5 - peak)
    wavfile.write(wav, SR, (x * 10 ** (gain / 20)).astype(np.float32))
    mp3 = OUT / f"{name}.mp3"
    clean = ["-map_metadata", "-1", "-fflags", "+bitexact"]
    cmd = ["ffmpeg", "-v", "error", "-y", "-i", wav, "-c:a", "libmp3lame", "-b:a", rate, *clean, mp3]
    subprocess.run(cmd, check=True)
    level, peak = loudness(mp3)
    print(f"{name}: {len(x) / SR:.2f} с, {level} LUFS, пик {peak} dBTP, {mp3.stat().st_size // 1024} КБ")


def make(name: str, folder: Path):
    if name == "theme":
        write(name, theme(), -18, "128k", folder)
    else:
        write(name, finale(), -17, "128k", folder)


if __name__ == "__main__":
    folder = Path(sys.argv[1])
    folder.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    print(f"LOOP = {LOOP:.4f}")
    with ProcessPoolExecutor(2) as pool:  # две записи считаются одновременно
        jobs = [pool.submit(make, name, folder) for name in ("theme", "finale")]
        for job in jobs:
            job.result()
