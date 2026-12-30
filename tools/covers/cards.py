# /// script
# requires-python = ">=3.11"
# dependencies = ["opencv-python-headless<5", "numpy"]
# ///
"""Картинки к ссылкам на песни для мессенджеров: data/cards/КЛИП.jpg, 1200×630. Кадр клипа, кнопка и логотип.

Кадр берём из середины клипа, лучше всего с лицами, чёрные полосы срезаем.
Запуск из корня: nice uv run tools/covers/cards.py ПАПКА_DATA [клип…]. Сначала обложки (get.ts).
Готовые не трогает, названные делает заново.
Кадр не понравился: --at 75 клип возьмёт кадр на 75-й секунде.
"""

import json
import os
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

os.environ["OPENCV_OPENCL_RUNTIME"] = "disabled"  # видеокарта тут не нужна

import cv2  # noqa: E402
import numpy as np  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
W, H = 1200, 630
FRAMES = 24
MARK = """<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
<path d="M0 534h366l-17 96H0z" fill="#f237f0"/><path d="M0 524h354l-19 106H0z" fill="#100f15"/>
<g transform="rotate(-4 1086 528)"><path d="M1022 463h148l-14 146h-148z" fill="#f237f0"/>
<path d="M1010 450h148l-14 146H996z" fill="#f8fa00"/>
<path d="M1050 487v72l64-36z" fill="#100f15" stroke="#100f15" stroke-width="9" stroke-linejoin="round"/></g></svg>"""


def draw(args: list[str], data: bytes | None = None) -> np.ndarray:
    png = subprocess.run(["rsvg-convert", *args], input=data, capture_output=True, check=True).stdout
    return cv2.imdecode(np.frombuffer(png, np.uint8), cv2.IMREAD_UNCHANGED).astype(np.float32)


def put(base: np.ndarray, top: np.ndarray, x: int, y: int) -> None:
    """Картинки из rsvg уже без полупрозрачной каймы, хватает обычного смешения."""
    h, w = top.shape[:2]
    alpha = top[:, :, 3:] / 255
    part = base[y : y + h, x : x + w]
    part[:] = part * (1 - alpha) + top[:, :, :3] * alpha


def shots(source: str, at: float | None) -> list[np.ndarray]:
    """Опорные кадры середины клипа: остальные декодировать незачем, так в двадцать раз быстрее."""
    look = ["ffprobe", "-v", "error", "-select_streams", "v:0", "-of", "json"]
    look += ["-show_entries", "stream=width,height,sample_aspect_ratio:format=duration", source]
    about = json.loads(subprocess.run(look, capture_output=True, check=True).stdout)
    film = about["streams"][0]
    long = float(about["format"]["duration"])
    # Точка в старых клипах не всегда квадратная
    x, _, y = film.get("sample_aspect_ratio", "1:1").partition(":")
    w, h = round(film["width"] * int(x or 1) / (int(y or 1) or 1)) or film["width"], film["height"]
    some = ["-skip_frame", "nokey", "-ss", str(long * 0.12), "-t", str(long * 0.68)]
    begin = [["-ss", str(at), "-t", "1"]] if at is not None else []
    frames = []
    for part in [*begin, some]:
        args = ["ffmpeg", "-v", "quiet", "-threads", "1", *part, "-i", source, "-an", "-vf", f"scale={w}:{h}"]
        args += ["-fps_mode", "passthrough", "-pix_fmt", "bgr24", "-f", "rawvideo", "-"]
        raw = np.frombuffer(subprocess.run(args, capture_output=True).stdout, np.uint8)
        got = raw[: len(raw) // (w * h * 3) * (w * h * 3)].reshape(-1, h, w, 3)
        if len(got):
            picks = [0] if part is not some else np.unique(np.linspace(0, len(got) - 1, FRAMES).astype(int))
            frames += [got[i] for i in picks]
    return frames


def edges(frames: list[np.ndarray]) -> tuple[slice, slice]:
    """Что в клипе картинка, а что чёрные полосы: они чёрные во всех кадрах сразу."""
    light = np.max([cv2.cvtColor(f, cv2.COLOR_BGR2GRAY) for f in frames], axis=0)
    rows = np.flatnonzero(np.percentile(light, 90, axis=1) > 40)
    cols = np.flatnonzero(np.percentile(light, 90, axis=0) > 40)
    h, w = light.shape
    if len(rows) < h / 3 or len(cols) < w / 3:
        return slice(0, h), slice(0, w)
    # Край полосы бывает размыт: отступаем ещё на пару точек
    top, bottom, left, right = rows[0], rows[-1] + 1, cols[0], cols[-1] + 1
    return (
        slice(top + 3 * (top > 0), bottom - 3 * (bottom < h)),
        slice(left + 3 * (left > 0), right - 3 * (right < w)),
    )


def fill(frame: np.ndarray, faces: list) -> np.ndarray:
    """На весь размер. Лишнее по высоте режем так, чтобы лица остались в кадре, без лиц чаще важен верх."""
    h, w = frame.shape[:2]
    k = max(W / w, H / h)
    big = cv2.resize(frame, (max(W, round(w * k)), max(H, round(h * k))), interpolation=cv2.INTER_LANCZOS4)
    extra = big.shape[0] - H
    middle = np.mean([y + s / 2 for _, y, _, s in faces]) * k if faces else big.shape[0] * 0.42
    y = int(np.clip(middle - H * 0.42, 0, extra))
    x = (big.shape[1] - W) // 2
    return big[y : y + H, x : x + W]


def worth(frame: np.ndarray, faces: list) -> float:
    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
    color = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV)[:, :, 1]
    light = 1 - abs(gray.mean() - 120) / 120
    sharp = min(cv2.Laplacian(gray, cv2.CV_64F).var() / 400, 1)
    size = sum(min(s / frame.shape[0], 0.45) for *_, s in faces[:3])
    return 2.2 * min(size, 0.9) + light + 0.6 * gray.std() / 64 + 0.4 * color.mean() / 128 + 0.5 * sharp


def make(job: tuple[str, str, str, float | None]) -> str:
    """Один битый клип остальных не останавливает."""
    try:
        return build(job)
    except (subprocess.CalledProcessError, cv2.error, ValueError, KeyError) as e:
        return f"{job[0]}\tНЕ ВЫШЛО: {str(e)[-120:]}"


def build(job: tuple[str, str, str, float | None]) -> str:
    clip, source, target, at = job
    cv2.setNumThreads(1)
    frames = shots(source, at)
    if not frames:
        return f"{clip}\tНЕ ВЫШЛО"
    rows, cols = edges(frames)
    finder = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
    seen = []
    for frame in frames[:1] if at is not None else frames:
        cut = frame[rows, cols]
        gray = cv2.equalizeHist(cv2.cvtColor(cut, cv2.COLOR_BGR2GRAY))
        found = finder.detectMultiScale(gray, 1.1, 7, minSize=(cut.shape[0] // 9,) * 2)
        faces = sorted((tuple(map(int, f)) for f in found), key=lambda f: -f[3])
        seen.append((worth(cut, faces), faces, cut))
    _, faces, best = max(seen, key=lambda x: x[0])
    card = fill(best, faces).astype(np.float32)
    put(card, draw([], MARK.encode()), 0, 0)
    put(card, draw(["-w", "290", str(ROOT / "app/web/brand/logo-dark.svg")]), 26, 542)
    part = Path(f"{target}.tmp")
    part.write_bytes(cv2.imencode(".jpg", card.clip(0, 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 82])[1])
    part.rename(target)
    return f"{clip}\tлиц: {len(faces)}"


def main() -> None:
    args = sys.argv[1:]
    at = None
    if "--at" in args:
        k = args.index("--at")
        at = float(args[k + 1])
        del args[k : k + 2]
    if not args or (at is not None and len(args) != 2):
        sys.exit(__doc__)
    data, only = Path(args[0]), args[1:]
    folder = data / "cards"
    folder.mkdir(exist_ok=True)
    # Обложки get.ts собрал ровно для песен эфира, номера берём оттуда
    names = sorted(x.stem for x in (data / "covers").glob("*.jpg"))
    clips = only or [c for c in names if not (folder / f"{c}.jpg").exists()]
    # Клип убрали, а обложка осталась
    clips = [c for c in clips if (data / f"clips/{c}.mp4").exists()]
    jobs = [(c, str(data / f"clips/{c}.mp4"), str(folder / f"{c}.jpg"), at) for c in clips]
    with ProcessPoolExecutor(8) as pool:
        for line in pool.map(make, jobs):
            print(line, flush=True)


if __name__ == "__main__":
    main()
