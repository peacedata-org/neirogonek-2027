"""Фото для «Гарри Поттера» целиком, с золотой рамкой по краю кадра.
Оригинал по ссылке из potter.tsv положить в data/art/potter под именем
без расширения. Из корня: python tools/art/potter.py potter241 potter242
"""

import argparse
from pathlib import Path

from PIL import Image, ImageOps

from details import encode

ORIGINALS = Path(__file__).resolve().parents[2] / "data/art/potter"


def render(stem):
    with Image.open(ORIGINALS / stem) as source:
        image = ImageOps.exif_transpose(source).convert("RGB")
    photo = ImageOps.contain(image, (1258, 698), Image.Resampling.LANCZOS)
    for width, color in [(2, "#5c3512"), (2, "#ffe0a2"), (5, "#e0ae54"), (2, "#754621")]:
        photo = ImageOps.expand(photo, width, color)
    encode(photo, stem)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("photos", nargs="+")
    for name in parser.parse_args().photos:
        render(name)
