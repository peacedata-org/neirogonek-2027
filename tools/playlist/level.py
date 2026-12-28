"""Выравнивает звук клипов, которые в эфире слышно плохо: тихих целиком и с очень тихими местами.
Запуск: uv run --with numpy python tools/playlist/level.py data/clips новая-папка НОМЕР [НОМЕР...]
Эфир умеет только приглушать клип целиком (gainOf в app/server/songs.ts), поэтому тихое чинится здесь.
Исходный клип не меняется. Картинка копируется как есть, длина та же, слова караоке не сбиваются.
После подмены клипа убрать его номер из data/loudness.json и data/keyframes.json: сервер измерит заново."""
import pathlib, re, subprocess, sys
import numpy as np

RATE = 44100    # не 48 кГц: на таком звуке приставка Яндекс ТВ роняет плеер
TARGET = -16.0  # как в songs.ts
EVEN = 0.7      # какую долю разницы между тихим и громким убираем: 1 сделает всё одинаковым
BOOST = 24.0    # сильнее не поднимаем, дБ
FLOOR = -50.0   # тише этого тишина или шум, её не вытягиваем
STEP = 0.5      # как часто меняем громкость, с


def measure(file):
    """Громкость всего клипа, пик и ход громкости каждые 0,1 с (среднее за 3 с)."""
    log = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", file, "-vn", "-af", "ebur128=peak=true", "-f", "null", "-"],
                         capture_output=True, text=True, check=True).stderr
    end = log[log.rfind("Summary"):]
    line = [float(x) for x in re.findall(r"\bS:\s*(-?[\d.]+|nan|-inf)", log[:log.rfind("Summary")])]
    find = lambda name, unit: float(re.search(rf"{name}:\s+(\S+) {unit}", end)[1])
    return find("I", "LUFS"), find("Peak", "dBFS"), np.nan_to_num(np.array(line), nan=-99, neginf=-99)


def curve(line):
    """Насколько поднять или опустить звук в каждый момент, дБ."""
    # Значение за 3 с относится к середине этого окна
    level = np.concatenate([line[15:], np.full(min(15, len(line)), line[-1])])
    loud = level > FLOOR
    if not loud.any():
        raise ValueError("в клипе нет звука")
    at = np.arange(len(level))
    level = np.interp(at, at[loud], level[loud])
    gain = np.clip((TARGET - level) * EVEN, -BOOST, BOOST)
    # Плавно, за несколько секунд: иначе слышно, как громкость гуляет
    window = np.hanning(63)
    return np.convolve(np.pad(gain, 31, mode="edge"), window / window.sum(), "valid")


def level(source, out):
    before, _, line = measure(source)
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", source, "-vn", "-ac", "2", "-ar", str(RATE), "-f", "f32le", "-"],
                         capture_output=True, check=True).stdout
    sound = np.frombuffer(raw, "<f4").reshape(-1, 2)
    gain = curve(line)
    extra = 0.0
    # Ограничитель немного меняет громкость, поэтому второй проход попадает точнее
    for _ in range(2):
        points = np.arange(0, len(sound) + RATE, int(RATE * STEP))
        db = np.interp(points / RATE, np.arange(len(gain)) / 10, gain) + extra
        ready = sound * np.interp(np.arange(len(sound)), points, 10 ** (db / 20))[:, None].astype("f4")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "2", "-i", "-", "-i", source,
                        "-map", "1:v:0", "-map", "0:a:0", "-c:v", "copy", "-af", "alimiter=limit=0.84:level=false:latency=true",
                        "-c:a", "aac", "-b:a", "160k", "-movie_timescale", "1000", "-movflags", "+faststart", out], input=ready.tobytes(), check=True)
        after, peak, now = measure(out)
        if abs(after - TARGET) < 0.3:
            break
        extra += TARGET - after
    # Начало важнее всего: по нему песню и называют тихой
    begin = lambda x, g: 10 * np.log10(np.mean(10 ** ((x[30:600] + min(0, TARGET - g)) / 10)))
    print(f"{pathlib.Path(source).stem}: вся песня {before:.1f} → {after:.1f}, первая минута в эфире "
          f"{begin(line, before):.1f} → {begin(now, after):.1f}, пик {peak:.1f}", flush=True)


if __name__ == "__main__":
    if len(sys.argv) < 4:
        sys.exit(__doc__)
    clips, ready = map(pathlib.Path, sys.argv[1:3])
    ready.mkdir(parents=True, exist_ok=True)
    if clips.resolve() == ready.resolve():
        sys.exit("Готовое пишем в другую папку: исходные клипы не трогаем")
    for clip in sys.argv[3:]:
        level(str(clips / f"{clip}.mp4"), str(ready / f"{clip}.mp4"))
