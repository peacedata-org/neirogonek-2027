"""«Что за кадром?» — из готовых scene*.webp в frame*.webp без скачивания.
Из корня: python tools/art/details.py. Нужны Pillow и зависимости codebook.py.
В details.tsv для изображения 1280 × 720 заданы маска (x y ширина высота)
и границы фото без рамы (лево верх право низ), в пикселях.
"""

import csv
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ART = Path(__file__).resolve().parents[2] / "app/web/art"


def save(pic, stem):
    """Рама для иллюстрации 1248 × 686 из codebook.py."""
    card = Image.new("RGB", (1280, 720), "#142039")
    pen = ImageDraw.Draw(card)
    for pad, color in [(11, "#754621"), (9, "#e0ae54"), (4, "#ffe0a2"), (2, "#5c3512")]:
        pen.rectangle((16 - pad, 17 - pad, 1263 + pad, 702 + pad), fill=color)
    card.paste(pic, (16, 17))
    encode(card, stem)


def encode(card, stem):
    target = ART / (stem + ".webp")
    for quality in (92, 85, 77, 68, 58, 48, 38, 28, 20):
        card.save(target, quality=quality, method=4)
        if target.stat().st_size < 149000:
            return
    raise ValueError(stem)


def masked(stem, coords, bounds):
    x, y, w, h = coords
    with Image.open(ART / (stem + ".webp")) as src:
        card = src.convert("RGB")
    # При обычном размытии видны цвет и силуэт ответа. Сначала убираем его:
    # заполняем середину цветами с левого и правого краёв участка.
    base = card.copy()
    patch = Image.new("RGB", (2, 2))
    patch.putdata([card.getpixel((a, b)) for b in (y + h // 4, y + 3 * h // 4) for a in (x, x + w)])
    base.paste(patch.resize((w, h), Image.Resampling.BILINEAR), (x, y))
    blurred = base.filter(ImageFilter.GaussianBlur(max(w, h) // 5))

    # Полностью закрываем центр, плавно возвращаем резкость по краям.
    edge = min(w, h) // 16
    mask = Image.new("L", card.size)
    box = (x - edge, y - edge, x + w + edge, y + h + edge)
    ImageDraw.Draw(mask).rounded_rectangle(box, radius=6 * edge, fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(edge)).point(lambda n: min(255, round(n * 1.25)))
    bounds = bounds or (0, 0, *card.size)
    card.paste(blurred.crop(bounds), bounds, mask.crop(bounds))
    encode(card, stem.replace("scene", "frame"))


if __name__ == "__main__":
    import codebook

    with Path(__file__).with_suffix(".tsv").open(encoding="utf-8") as file:
        for row in csv.DictReader(file, delimiter="\t"):
            if row["scene"] == "scene228":
                # До поворота книги обложка закрывается целиком. Исходное фото не нужно.
                save(codebook.tableau(codebook.rain(), codebook.cover(), True), "frame228")
            else:
                masked(row["scene"], tuple(map(int, row["mask"].split())), tuple(map(int, row["bounds"].split())))
