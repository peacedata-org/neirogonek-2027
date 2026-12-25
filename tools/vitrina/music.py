"""Фоновая музыка «Витрины»: три пьесы под речь ведущего. Сочинены и синтезированы здесь, без чужих мелодий,
записей и сэмплов, поэтому на стриме к ним не придут за правами.

Запуск: python3 tools/vitrina/music.py [ПАПКА_ДЛЯ_WAV]
Пишет app/web/vitrina/one.m4a (свинг), two.m4a (вальс), three.m4a (лаунж). Нужны numpy, scipy и ffmpeg.

Мелодия записана тактами через «|»: нота:доли, r это пауза. Нота мелодии на сильной доле обязана входить в аккорд,
иначе скрипт падает.
"""

import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor
from itertools import combinations
from pathlib import Path

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfilt

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
from moment import music as moment  # струнные, арфа, челеста и зал уже написаны там

SR = moment.SR
OUT = ROOT / "app/web/vitrina"
LEVEL = -20.0  # LUFS: одинаково у всех трёх
PEAK = -2.5  # dBTP, с запасом до -2: сжатие в AAC чуть поднимает пики

# ---------- Ноты и аккорды ----------

CHORDS = {
    "": (0, 4, 7), "m": (0, 3, 7), "6": (0, 4, 9, 7), "m6": (0, 3, 9, 7), "maj7": (0, 4, 11, 7),
    "maj9": (0, 4, 11, 7, 2), "m7": (0, 3, 10, 7), "m9": (0, 3, 10, 7, 2), "7": (0, 4, 10, 7),
    "9": (0, 4, 10, 7, 2), "13": (0, 4, 10, 9, 2, 7), "7b9": (0, 4, 10, 1, 7), "dim7": (0, 3, 9, 6),
    "m7b5": (0, 3, 10, 6),
}  # fmt: skip


class Chord:
    def __init__(self, name: str):
        head, _, low = name.partition("/")
        cut = 2 if head[1:2] in ("b", "#") else 1
        root = moment.midi(head[:cut] + "4") % 12
        self.name = name
        self.tones = [(root + k) % 12 for k in CHORDS[head[cut:]]]
        self.bass = moment.midi(low + "4") % 12 if low else root


def near(pitch: int, to: float, low: int, high: int) -> int:
    """Нота с этим именем, ближайшая к `to`, внутри диапазона."""
    return min((n for n in range(low, high + 1) if n % 12 == pitch), key=lambda n: abs(n - to))


def voicing(chord: Chord, before: tuple[int, ...] | None) -> tuple[int, ...]:
    """Три ноты между D3 и F4: терция, септима или секста и ещё одна. Ходят плавно и лежат ниже мелодии и речи."""
    must = set(chord.tones[1:3])
    pool = [n for n in range(50, 66) if n % 12 in chord.tones]
    fits = [v for v in combinations(pool, 3) if must <= {n % 12 for n in v} and v[1] - v[0] > 2 and v[2] - v[1] > 2]
    fits = [v for v in fits if len({n % 12 for n in v}) == 3]
    goal = before or (53, 57, 62)
    # При равном ходе лучше обойтись без основного тона: он уже есть у баса
    return min(fits, key=lambda v: sum(abs(a - b) for a, b in zip(v, goal)) + (chord.bass in {n % 12 for n in v}))


class Part:
    """Кусок пьесы: аккорды по тактам и мелодия к ним."""

    def __init__(self, meter: int, chords: str, melody: str = ""):
        self.meter = meter
        self.chords = [[Chord(x) for x in bar.split()] for bar in chords.split("|")]
        self.notes: list[tuple[float, int, float]] = []
        strong = (0, 2) if meter == 4 else (0,)
        bars = melody.split("|") if melody else []
        assert len(bars) in (0, len(self.chords)), (len(bars), chords)
        for k, bar in enumerate(bars):
            beat = 0.0
            for token in bar.split():
                note, length = token.split(":")
                if note != "r":
                    pitch = moment.midi(note)
                    for s in strong:
                        if beat <= s < beat + float(length):
                            chord = self.at(k * meter + s)
                            assert pitch % 12 in chord.tones, f"{note} не из {chord.name}, такт {k + 1}: {bar}"
                    self.notes.append((k * meter + beat, pitch, float(length)))
                beat += float(length)
            assert beat == meter, f"не сошёлся такт {k + 1}: {bar}"

    @property
    def beats(self) -> int:
        return len(self.chords) * self.meter

    def at(self, beat: float) -> Chord:
        bar = self.chords[int(beat // self.meter)]
        return bar[int(beat % self.meter * len(bar) / self.meter)]


# ---------- Инструменты: частота, секунды, сила ----------


def clock(seconds: float) -> np.ndarray:
    return np.arange(int(seconds * SR)) / SR


def close(x: np.ndarray, seconds: float, release: float) -> np.ndarray:
    """Глушим ноту плавно, без щелчка."""
    x = x[: int((seconds + release) * SR)]
    tail = min(len(x), int(release * SR))
    x[len(x) - tail :] *= np.cos(np.linspace(0, np.pi / 2, tail)) ** 2
    return x / np.abs(x).max()


def vibes(f: float, seconds: float, loud: float) -> np.ndarray:
    t = clock(seconds + 1.6)
    out = np.zeros(len(t))
    for ratio, amp, life in ((1, 1, 1.5), (3.98, 0.2 * loud, 0.4), (9.9, 0.05 * loud, 0.07)):
        if f * ratio < 8000:
            out += amp * np.exp(-t / life) * np.sin(2 * np.pi * f * ratio * t)
    motor = 1 - 0.14 * np.minimum(1, t / 0.4) * (1 + np.sin(2 * np.pi * 4.6 * t + moment.rng.uniform(0, 6.28))) / 2
    return close(out * motor * np.minimum(1, t / 0.006), seconds + 0.5, 1.1)


def epiano(f: float, seconds: float, loud: float) -> np.ndarray:
    """Электропианино: тон, который чем сильнее нажат, тем ярче вначале, и короткий звон язычка."""
    t = clock(seconds + 0.7)
    bright = 1.5 * loud * (300 / f) ** 0.4
    body = np.sin(2 * np.pi * f * t + bright * np.exp(-t / 0.45) * np.sin(2 * np.pi * f * t))
    body += 0.25 * np.sin(np.pi * 2 * f * 1.0012 * t)
    tine = 0.035 * loud * np.exp(-t / 0.09) * np.sin(2 * np.pi * f * 7.02 * t) * (f * 7 < 7000)
    sway = 1 - 0.1 * (1 + np.sin(2 * np.pi * 3.7 * t)) / 2
    return close((body * np.exp(-t * (0.75 + f / 900)) + tine) * sway * np.minimum(1, t / 0.007), seconds, 0.3)


def flute(f: float, seconds: float, loud: float) -> np.ndarray:
    t = clock(seconds + 0.35)
    sway = 9 * np.clip((t - 0.25) / 0.5, 0, 1) * np.sin(2 * np.pi * 4.9 * t)
    phase = 2 * np.pi * np.cumsum(f * 2 ** (sway / 1200)) / SR
    out = np.sin(phase) + 0.2 * loud * np.sin(2 * phase) + 0.05 * np.sin(3 * phase)
    air = sosfilt(butter(2, [f, 3.5 * f], "band", fs=SR, output="sos"), moment.rng.standard_normal(len(t)))
    rise = np.sin(np.pi / 2 * np.minimum(1, t / 0.09)) ** 2
    return close((out + 0.05 * air) * rise * (1 - 0.15 * np.minimum(1, t / 2)), seconds, 0.3)


def contrabass(f: float, seconds: float, loud: float) -> np.ndarray:
    """Щипок контрабаса. Обертоны заметны, чтобы бас читался и на телефоне, а низ не гудел."""
    t = clock(seconds + 0.2)
    out = np.zeros(len(t))
    for k, amp in enumerate((0.8, 0.62, 0.34, 0.17, 0.09, 0.05), 1):
        out += amp * np.exp(-t * (1.5 + 0.9 * k)) * np.sin(2 * np.pi * f * k * t + 0.4 * k)
    return close(out * np.minimum(1, t / 0.011), seconds, 0.12)


def guitar(f: float, seconds: float, loud: float) -> np.ndarray:
    return close(moment.harp(f, 3.0), seconds, 0.25)


def harp(f: float, seconds: float, loud: float) -> np.ndarray:
    return close(moment.harp(f, 3.2), 2.2, 1.0)


def celesta(f: float, seconds: float, loud: float) -> np.ndarray:
    return close(moment.celesta(f), seconds + 1.0, 0.8)


def strings(f: float, seconds: float, loud: float) -> np.ndarray:
    x = moment.strings(f, seconds, 0.6, min(0.6, seconds / 2), 0.9)
    return 0.3 * x / x.std()


def violins(f: float, seconds: float, loud: float) -> np.ndarray:
    x = moment.strings(f, seconds * 0.97, 0.9, 0.2, 0.5)
    return 0.3 * x / x.std()


def noise(low: float, high: float, seconds: float) -> np.ndarray:
    x = sosfilt(butter(2, [low, high], "band", fs=SR, output="sos"), moment.rng.standard_normal(int(seconds * SR)))
    return x / np.abs(x).max()


def swish(f: float, seconds: float, loud: float) -> np.ndarray:
    """Щётка по кругу: шорох нарастает к середине доли."""
    x = noise(900, 4200, seconds)
    return x * np.sin(np.pi * np.arange(len(x)) / len(x)) ** 1.5


def tap(f: float, seconds: float, loud: float) -> np.ndarray:
    x = noise(700, 5200, 0.16)
    t = np.arange(len(x)) / SR
    return close(x * np.minimum(1, t / 0.004) * np.exp(-t / 0.035), 0.1, 0.05)


def shaker(f: float, seconds: float, loud: float) -> np.ndarray:
    x = noise(3500, 7500, 0.12)
    t = np.arange(len(x)) / SR
    return close(x * np.minimum(1, t / 0.022) ** 2 * np.exp(-t / 0.028), 0.08, 0.03)


# ---------- Ансамбль ----------


class Band:
    """Кто играет, где сидит и как громко: {имя: (звук, громкость, сторона, посыл в зал)}. Время считаем в долях."""

    def __init__(self, bpm: float, beats: float, seats: dict, swing: float = 0.5, slow: float = 6):
        self.beat, self.seats, self.swing = 60 / bpm, seats, swing
        self.slow = beats - slow  # отсюда плавно замедляемся
        self.mix = moment.Mix(self.time(beats) + 1.8)
        self.held: dict[str, tuple[int, ...]] = {}

    def time(self, beat: float) -> float:
        whole, part = divmod(beat, 1)
        part = part * 2 * self.swing if part < 0.5 else self.swing + (part - 0.5) * 2 * (1 - self.swing)
        late = max(0.0, beat - self.slow)
        return 0.12 + (whole + part + 0.035 * late**2) * self.beat

    def play(self, who: str, pitch: int, beat: float, length: float, loud: float = 1.0):
        sound, gain, pan, send = self.seats[who]
        at, end = self.time(beat), self.time(beat + length)
        loud *= moment.rng.uniform(0.87, 1.1)
        x = sound(440 * 2 ** ((pitch - 69) / 12), end - at, loud)
        self.mix.add(x, max(0.0, at + moment.rng.normal(0, 0.007)), gain * loud, pan, send)

    def melody(self, who: str, part: Part, start: float, loud: float = 1.0, shift: int = 0):
        for beat, pitch, length in part.notes:
            # Фраза дышит: к середине четырёх тактов чуть громче, сильная доля весомее
            arch = 0.9 + 0.16 * np.sin(np.pi * (beat / part.meter % 4) / 4)
            self.play(who, pitch + shift, start + beat, length, loud * arch * (1.05 if beat % 2 == 0 else 0.95))

    def chord(self, who: str, chord: Chord, beat: float, length: float, loud: float = 1.0, roll: float = 0.012):
        self.held[who] = voicing(chord, self.held.get(who))
        for k, pitch in enumerate(self.held[who]):
            self.play(who, pitch, beat + k * roll, length, loud)

    def walk(self, part: Part, start: float, loud: float, after: Chord, two: bool):
        """Бас: на две или на четыре. Первая нота аккорда основная, последняя перед сменой подводит к следующей."""
        spot = 40.0
        for beat in range(0, part.beats, 2 if two else 1):
            chord = part.at(beat)
            fresh = beat % part.meter == 0 or part.at(beat - 1) is not chord
            coming = part.at(beat + 1) if beat + 1 < part.beats else after
            if fresh:
                pitch = near(chord.bass, 0.6 * spot + 0.4 * 40, 33, 48)
            elif not two and coming is not chord:
                goal = near(coming.bass, spot, 33, 48)
                pitch = goal + (1 if spot >= goal else -1)
            else:
                pool = [n for n in range(33, 51) if n % 12 in chord.tones[:4] and 2 < abs(n - spot) < 8]
                pitch = int(moment.rng.choice(pool))
            self.play("bass", int(pitch), start + beat, 1.75 if two else 0.93, loud * (1.0 if fresh else 0.86))
            spot = pitch


def brushes(band: Band, part: Part, start: float, loud: float, busy: bool):
    for beat in range(part.beats):
        band.play("swish", 60, start + beat, 0.95, loud * (0.8 if beat % 2 else 1.0))
        if beat % 2:
            band.play("tap", 60, start + beat, 0.2, loud)
            if busy:
                band.play("tap", 60, start + beat + 0.5, 0.2, 0.45 * loud)


# ---------- Пьеса первая: свинг, вибрафон и щётки, фа мажор ----------

ONE_A = Part(
    4,
    "F6 | Abdim7 | Gm7 | C7 | Am7 D7b9 | Gm7 | Bbm6 C7 | F6",
    "C5:1.5 A4:.5 D5:1 r:1 | B4:1.5 Ab4:.5 D5:1 r:1 | Bb4:.5 D5:.5 F5:1 D5:.5 Bb4:.5 A4:1 | G4:3 r:1 |"
    "C5:1.5 G4:.5 F#4:1 A4:1 | Bb4:1.5 A4:.5 G4:1 D5:1 | Db5:1 F5:1 E5:1.5 D5:.5 | C5:3 r:1",
)
ONE_A2 = Part(
    4,
    "F6 | Abdim7 | Gm7 | C7 | Am7 D7b9 | Gm7 | Bbm6 C7 | F6 F7",
    "C5:1.5 A4:.5 D5:1 C5:1 | B4:1.5 Ab4:.5 F5:1 D5:1 | Bb4:.5 D5:.5 F5:1 D5:.5 Bb4:.5 A4:1 | G4:2.5 E4:.5 G4:1 |"
    "C5:1.5 G4:.5 F#4:1 A4:1 | Bb4:.5 D5:.5 G5:1 F5:.5 D5:.5 Bb4:1 | Db5:.5 Bb4:.5 G4:1 E4:1 G4:1 | F4:3 r:1",
)
ONE_B = Part(
    4,
    "Bbmaj7 | Eb9 | Am7 | Abmaj7 | Gm7 | A7 | Dm7 G7 | Gm7 C7",
    "D5:2 F5:1 A5:1 | G5:2.5 F5:.5 Db5:1 | E5:1.5 C5:.5 G4:1 C5:1 | Eb5:3 r:1 |"
    "r:.5 D5:.5 F5:1 D5:1 Bb4:1 | C#5:2 E5:1 G5:1 | F5:1.5 D5:.5 B4:1 D5:1 | Bb4:1 D5:1 C5:1 G4:1",
)
ONE_SOLO = Part(
    4,
    "F6 | Abdim7 | Gm7 | C7 | Am7 D7b9 | Gm7 | Bbm6 C7 | F6 F7",
    "r:.5 C5:.5 D5:.5 F5:.5 A5:1 F5:1 | Ab5:.5 F5:.5 D5:.5 B4:.5 Ab4:1 r:1 | r:.5 G4:.5 Bb4:.5 D5:.5 F5:1.5 D5:.5 |"
    "E5:.5 C5:.5 D5:.5 Bb4:.5 G4:1 r:1 | A4:.5 C5:.5 E5:.5 G5:.5 F#5:1 Eb5:1 | D5:1.5 Bb4:.5 G4:1 A4:1 |"
    "Bb4:.5 Db5:.5 F5:.5 G5:.5 E5:1.5 C5:.5 | A4:2 C5:1 r:1",
)
ONE_IN = Part(4, "F6 | Abdim7 | Gm7 | C7")
ONE_OUT = Part(
    4,
    "Gm7 C7 | Am7 D7b9 | Gm7 C7b9 | F6",
    "Bb4:1.5 D5:.5 E5:1 C5:1 | C5:1.5 A4:.5 F#4:1 A4:1 | Bb4:1 G4:1 Db5:1 E4:1 | F4:4",
)


def one() -> np.ndarray:
    seats = {
        "lead": (vibes, 0.16, 0.12, 0.4), "second": (guitar, 0.19, -0.3, 0.3), "comp": (epiano, 0.07, -0.45, 0.25),
        "bass": (contrabass, 0.3, 0.0, 0.05), "swish": (swish, 0.08, 0.3, 0.1), "tap": (tap, 0.12, 0.3, 0.15),
    }  # fmt: skip
    plan = [
        (ONE_IN, None, 1.0), (ONE_A, "lead", 0.92), (ONE_A2, "lead", 0.96), (ONE_B, "lead", 1.0), (ONE_A2, "lead", 0.96),
        (ONE_SOLO, "lead", 1.0), (ONE_B, "second", 1.0), (ONE_A, "lead", 0.94), (ONE_OUT, "lead", 0.86),
    ]  # fmt: skip
    band = Band(116, sum(p.beats for p, _, _ in plan), seats, swing=0.63)
    start = 0
    for k, (part, lead, loud) in enumerate(plan):
        last = k == len(plan) - 1
        lively = part in (ONE_B, ONE_SOLO)
        after = plan[k + 1][0].at(0) if not last else part.at(part.beats - 1)
        body = Part(4, "Gm7 C7 | Am7 D7b9 | Gm7 C7b9") if last else part
        band.walk(body, start, loud, after, two=not lively)
        brushes(band, body, start, loud * (0.8 if k == 0 else 1.0), lively)
        for bar in range(len(body.chords)):
            hits = ((0, 1.5), (1.5,), (1, 2.5), (0, 2.5))[int(moment.rng.integers(4))]
            if len(body.chords[bar]) == 2:
                hits = (0, 2) if bar % 2 else (0.5, 2.5)
            for hit in hits:
                beat = bar * 4 + hit
                band.chord("comp", body.at(beat), start + beat, 1.2 if hit < 2 else 0.8, loud * 0.95)
        if lead:
            band.melody(lead, part, start, loud, -12 if lead == "second" else 0)
        else:  # вступление: вибрафон намечает краски, мелодии ещё нет
            for beat, pitch in ((2, "A4"), (3, "C5"), (6, "Ab4"), (7, "B4"), (10, "Bb4"), (11, "D5"), (13, "G4")):
                band.play("lead", moment.midi(pitch), start + beat, 1.5, 0.6)
        if last:
            band.play("bass", moment.midi("F2"), start + 12, 3.5, 0.9)
            band.chord("comp", part.at(12), start + 12, 4, 0.9, 0.06)
            for n, pitch in enumerate(("A4", "C5", "G5")):
                band.play("lead", moment.midi(pitch), start + 13 + n * 0.5, 2.5, 0.5)
        start += part.beats
    return band.mix.render()


# ---------- Пьеса вторая: вальс, челеста и струнные, си-бемоль мажор ----------

TWO_CHORDS = "Bb | F/A | Gm7 | Dm7 | Ebmaj7 | Bb/D | Cm7 | F7 | Bb | D7 | Gm7 | C9 | Cm7 | Ebm6 | F9 | Bb"
TWO_A = Part(
    3,
    TWO_CHORDS,
    "F5:1 D5:.5 F5:.5 Bb5:1 | A5:2 C5:1 | D5:1 Bb4:.5 D5:.5 G5:1 | F5:2 A4:1 | G5:1.5 F5:.5 C5:1 | D5:1 F5:1 Bb4:1 |"
    "Eb5:1.5 D5:.5 C5:1 | A4:2 r:1 | F5:1 D5:.5 F5:.5 Bb5:1 | A5:1.5 F#5:.5 C5:1 | D5:1 G5:1 F5:1 | E5:3 |"
    "Eb5:1 G5:1 Bb5:1 | Gb5:2 Eb5:1 | C5:1.5 Eb5:.5 A4:1 | Bb4:2 r:1",
)
TWO_B = Part(
    3,
    "Gm | Gm7/F | Ebmaj7 | Bb/D | Cm7 | F7 | Bbmaj7 | D7 | Gm | C7 | Fm7 | Bb7 | Ebmaj7 | Ebm6 | Bb/F | F7",
    "D5:2 Bb4:1 | G4:1 A4:1 Bb4:1 | D5:2 C5:1 | Bb4:1 F4:2 | G4:1 C5:1 Eb5:1 | A4:2 C5:1 | D5:3 | F#4:1 A4:1 C5:1 |"
    "Bb4:2 D5:1 | E5:1.5 D5:.5 C5:1 | Ab4:1 C5:1 Eb5:1 | D5:2 Ab4:1 | G4:1 Bb4:1 D5:1 | C5:2 Bb4:1 |"
    "Bb4:1 F4:1 D5:1 | C5:3",
)
TWO_A2 = Part(
    3,
    TWO_CHORDS,
    "F5:.5 G5:.5 F5:.5 D5:.5 Bb5:1 | A5:1 F5:.5 C5:.5 F5:1 | D5:.5 Eb5:.5 D5:.5 Bb4:.5 G5:1 | F5:1.5 D5:.5 A4:1 |"
    "G5:.5 Bb5:.5 G5:1 F5:1 | F5:1.5 D5:.5 Bb4:1 | C5:.5 D5:.5 Eb5:1 G5:1 | F5:1 C5:1 A4:1 |"
    "F5:1 D5:.5 F5:.5 Bb5:1 | C6:1 A5:1 F#5:1 | G5:2 D5:1 | E5:1 G5:1 C5:1 | Eb5:1 G5:1 Bb5:1 |"
    "Gb5:1.5 F5:.5 Eb5:1 | C5:1 Eb5:1 A4:1 | Bb4:3",
)
# Подголосок скрипок к вариации: ниже челесты и вдвое медленнее
TWO_UNDER = Part(
    3,
    TWO_CHORDS,
    "D4:3 | C4:3 | Bb3:2 C4:1 | D4:3 | G4:2 F4:1 | D4:1 F4:2 | Eb4:3 | C4:3 | D4:3 | F#4:3 | G4:2 F4:1 | E4:3 |"
    "Eb4:3 | Gb4:2 Eb4:1 | Eb4:1 C4:2 | D4:3",
)
TWO_IN = Part(3, "Bb | F/A | Ebmaj7 | F7")
TWO_OUT = Part(
    3,
    "Ebmaj7 | Bb/D | Cm7 | F7 | Gm | Ebm6 | Bb | Bb",
    "G5:2 Bb5:1 | F5:3 | Eb5:1.5 D5:.5 C5:1 | A4:3 | Bb4:1 D5:1 G5:1 | Gb5:3 | F5:3 | r:3",
)


def two() -> np.ndarray:
    seats = {
        "lead": (celesta, 0.17, 0.25, 0.55), "bows": (violins, 0.15, -0.1, 0.5), "pad": (strings, 0.06, 0.35, 0.6),
        "harp": (harp, 0.12, -0.4, 0.4), "bass": (contrabass, 0.27, 0.0, 0.1), "swish": (swish, 0.06, 0.2, 0.2),
    }  # fmt: skip
    plan = [(TWO_IN, 0.85), (TWO_A, 0.95), (TWO_B, 1.0), (TWO_A2, 1.02), (TWO_OUT, 0.88)]
    band = Band(92, sum(p.beats for p, _ in plan), seats, slow=9)
    start, spot = 0, 40
    for part, loud in plan:
        for bar, (chord,) in enumerate(part.chords):
            at = start + bar * 3
            final = part is TWO_OUT and bar == 7
            spot = near(chord.bass, 0.6 * spot + 16, 33, 48)
            if not final:  # последний такт только дозвучивает
                band.play("bass", spot, at, 5 if part is TWO_OUT and bar == 6 else 1.9, loud)
                band.chord("pad", chord, at, 5.5 if part is TWO_OUT and bar == 6 else 2.9, loud, 0)
            arpeggio = part in (TWO_IN, TWO_B, TWO_OUT)
            shape = voicing(chord, band.held.get("pad"))
            if final:
                for k, pitch in enumerate(("F4", "Bb4", "D5", "F5", "Bb5")):
                    band.play("lead", moment.midi(pitch), at + k * 0.4, 2, 0.6 - 0.05 * k)
            elif arpeggio:
                for k, pitch in enumerate((shape[0], shape[1], shape[2], shape[0] + 12, shape[2])):
                    band.play("harp", pitch, at + 0.5 + k * 0.5, 1, loud * 0.75)
            else:
                for beat in (1, 2):
                    for pitch in shape[1:]:
                        band.play("harp", pitch, at + beat, 1, loud * (0.75 if beat == 1 else 0.62))
            if part is TWO_A2:
                band.play("swish", 60, at + 1, 0.95, 1)
                band.play("swish", 60, at + 2, 0.95, 0.7)
        band.melody("bows" if part is TWO_B else "lead", part, start, loud)
        if part is TWO_A2:
            band.melody("bows", TWO_UNDER, start, 0.55)
        if part is TWO_B:  # челеста отвечает скрипкам там, где они тянут ноту
            for bar, answer in ((3, "D5 F5"), (6, "F5 A5"), (11, "F5 D5"), (15, "A5 Eb5")):
                for k, pitch in enumerate(answer.split()):
                    band.play("lead", moment.midi(pitch), start + bar * 3 + 1 + k, 1, 0.55)
        start += part.beats
    return band.mix.render()


# ---------- Пьеса третья: лаунж, электропианино, соль мажор ----------

THREE_A = Part(
    4,
    "Gmaj9 | F#m7b5 B7 | Em9 | Dm7 G13 | Cmaj9 | Cm6 | Bm7 E7 | Am7 D13",
    "r:.5 D5:.5 F#5:.5 D5:.5 B4:1.5 A4:.5 | C5:1.5 A4:.5 D#5:1 F#5:1 | E5:1.5 B4:.5 G4:1 r:1 |"
    "r:.5 A4:.5 C5:.5 D5:.5 E5:1.5 D5:.5 | B4:1.5 G4:.5 E5:1 D5:1 | Eb5:1.5 C5:.5 A4:1 G4:1 |"
    "F#4:.5 A4:.5 D5:1 G#4:1 B4:1 | C5:1 E5:.5 C5:.5 B4:2",
)
THREE_A2 = Part(
    4,
    "Gmaj9 | F#m7b5 B7 | Em9 | Dm7 G13 | Cmaj9 | F9 | Am7 D7 | G6",
    "r:.5 D5:.5 F#5:.5 A5:.5 F#5:1.5 D5:.5 | E5:1.5 C5:.5 B4:1 D#5:1 | E5:1 F#5:.5 E5:.5 B4:1.5 G4:.5 |"
    "A4:1 C5:1 B4:1 D5:1 | B4:1.5 G4:.5 E5:1 G5:1 | Eb5:1 C5:.5 A4:.5 G4:1 A4:1 | C5:1.5 E5:.5 D5:.5 C5:.5 A4:1 |"
    "B4:3 r:1",
)
THREE_B = Part(
    4,
    "Ebmaj9 | Ebmaj9 | Dm7 | G7 | Cm9 | F13 | Bbmaj9 | Am7 D7",
    "G5:2.5 F5:.5 D5:1 | Bb4:3 r:1 | F5:2.5 E5:.5 C5:1 | B4:2 D5:1 F5:1 | Eb5:2 D5:1 G4:1 | A4:1.5 C5:.5 D5:2 |"
    "D5:1.5 C5:.5 A4:1 F4:1 | E5:1 C5:1 F#4:1 A4:1",
)
THREE_A3 = Part(
    4,
    "Gmaj9 | F#m7b5 B7 | Em9 | Dm7 G13 | Cmaj9 | F9 | Am7 D7 | G6",
    "B4:.5 D5:.5 F#5:1 A5:1 F#5:1 | E5:.5 C5:.5 A4:1 B4:.5 D#5:.5 F#5:1 | G5:1.5 F#5:.5 E5:1 B4:1 |"
    "C5:.5 D5:.5 F5:1 E5:1 B4:1 | D5:1 B4:.5 G4:.5 E5:1.5 D5:.5 | Eb5:1.5 C5:.5 A4:1 G4:1 | C5:1 E5:1 F#5:1 D5:1 |"
    "B4:3 r:1",
)
THREE_IN = Part(4, "Gmaj9 | Cm6 | Gmaj9 | Am7 D13")
THREE_OUT = Part(
    4,
    "Cmaj9 | Cm6 | Gmaj9 Em9 | Am7 D13 | Gmaj9 | Gmaj9",
    "E5:2 D5:1 B4:1 | Eb5:3 r:1 | D5:1.5 A4:.5 B4:1 F#4:1 | A4:1 C5:1 F#4:1 E4:1 | A4:1 B4:1 D5:2 | r:4",
)


def three() -> np.ndarray:
    seats = {
        "lead": (epiano, 0.18, 0.2, 0.35), "wind": (flute, 0.095, -0.2, 0.55), "comp": (guitar, 0.085, -0.45, 0.25),
        "pad": (strings, 0.036, 0.4, 0.6), "bell": (vibes, 0.075, 0.5, 0.6), "bass": (contrabass, 0.29, 0.0, 0.05),
        "shaker": (shaker, 0.06, 0.45, 0.1), "tap": (tap, 0.05, -0.3, 0.25),
    }  # fmt: skip
    plan = [
        (THREE_IN, None, 1.1), (THREE_A, "lead", 0.94), (THREE_A2, "lead", 0.98), (THREE_B, "wind", 1.0),
        (THREE_A3, "lead", 1.0), (THREE_OUT, "lead", 0.86),
    ]  # fmt: skip
    band = Band(84, sum(p.beats for p, _, _ in plan), seats, swing=0.53, slow=9)
    start, spot = 0, 40
    for part, lead, loud in plan:
        for bar, chords in enumerate(part.chords):
            at = start + bar * 4
            final = part is THREE_OUT and bar >= 4
            if final:
                if bar == 4:
                    band.play("bass", moment.midi("G2"), at, 6, 0.85)
                    band.chord("pad", chords[0], at, 6.5, 0.9, 0)
                    band.chord("comp", chords[0], at, 5, 0.9, 0.08)
                else:
                    for k, pitch in enumerate(("B4", "D5", "F#5", "A5")):
                        band.play("bell", moment.midi(pitch), at + k * 0.5, 2, 0.8 - 0.1 * k)
                continue
            for half in (0, 2):
                chord = part.at(bar * 4 + half)
                if half == 0 or len(chords) == 2:
                    spot = near(chord.bass, 0.6 * spot + 16, 33, 48)
                    note = spot
                    band.chord("pad", chord, at + half, 3.9 / len(chords), loud, 0)
                else:  # вторая половина такта: квинта рядом с основным тоном
                    note = near(chord.tones[3 if len(chord.tones) < 6 else 5], spot, 33, 48)
                band.play("bass", note, at + half, 1.4, loud * (1.0 if half == 0 else 0.88))
                band.play("bass", note, at + half + 1.5, 0.45, loud * 0.55)
            for hit, length in (((0, 1.3), (1.5, 1.3), (3, 0.9)), ((1, 1.3), (2.5, 1.2)))[bar % 2]:
                band.chord("comp", part.at(bar * 4 + hit), at + hit, length, loud * 0.95)
            for k in range(8):
                band.play("shaker", 60, at + k / 2, 0.2, loud * (0.95 if k % 2 else 0.6))
            for hit in ((1, 2.5), (1, 3))[bar % 2]:
                band.play("tap", 60, at + hit, 0.2, loud * 0.8)
        if lead:
            band.melody(lead, part, start, loud)
        if part in (THREE_B, THREE_A3):  # вибрафон подсвечивает паузы и длинные ноты
            fills = ((1, "F5 D5"), (3, "F5 D5"), (5, "F5 A5")) if part is THREE_B else ((3, "A5 G5"), (7, "D5 A5"))
            for bar, answer in fills:
                for k, pitch in enumerate(answer.split()):
                    band.play("bell", moment.midi(pitch), start + bar * 4 + 2 + k, 1.5, 0.8)
        start += part.beats
    return band.mix.render()


# ---------- Запись ----------


def soften(x: np.ndarray) -> np.ndarray:
    """Место для голоса: пологая яма вокруг 2 кГц и мягкие верха. Фаза не меняется."""
    f = np.fft.rfftfreq(len(x), 1 / SR)
    dip = -3.0 * np.exp(-(np.log2(np.maximum(f, 1) / 2000) ** 2) / (2 * 0.9**2))
    curve = 10 ** (dip / 20) / np.sqrt(1 + (f / 6500) ** 4)
    return np.fft.irfft(np.fft.rfft(x, axis=0) * curve[:, None], len(x), axis=0)


def save(name: str, x: np.ndarray, folder: Path):
    """Ровный множитель на всю запись: ни компрессора, ни ограничителя."""
    wav, m4a = folder / f"{name}.wav", OUT / f"{name}.m4a"
    x = x / np.abs(x).max() * 0.5
    # Пьесы идут встык: неслышный хвост отрезаем, чтобы между ними не было дыры
    x = x[: np.flatnonzero(np.abs(x).max(axis=1) > 0.003)[-1]]
    fade = int(0.3 * SR)
    x[-fade:] *= np.cos(np.linspace(0, np.pi / 2, fade))[:, None] ** 2
    wavfile.write(wav, SR, x.astype(np.float32))
    level, peak = moment.loudness(wav)
    x *= 10 ** (min(LEVEL - level, PEAK - peak) / 20)
    wavfile.write(wav, SR, x.astype(np.float32))
    clean = ["-map_metadata", "-1", "-fflags", "+bitexact", "-flags:a", "+bitexact", "-movflags", "+faststart"]
    cmd = ["ffmpeg", "-v", "error", "-y", "-i", wav, "-c:a", "aac", "-b:a", "112k", *clean, m4a]
    subprocess.run(cmd, check=True)
    level, peak = moment.loudness(m4a)
    print(f"{name}: {len(x) / SR:.1f} с, {level} LUFS, пик {peak} dBTP, {m4a.stat().st_size // 1024} КБ", flush=True)


PIECES = {"one": one, "two": two, "three": three}


def make(name: str, folder: Path):
    moment.rng = np.random.default_rng(2027 + list(PIECES).index(name))  # запуск за запуском одно и то же
    save(name, soften(PIECES[name]()), folder)


if __name__ == "__main__":
    folder = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/vitrina-music")
    folder.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    with ProcessPoolExecutor(3) as pool:
        list(pool.map(make, PIECES, [folder] * 3))
