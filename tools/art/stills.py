"""Детали кино и мультфильмов. Исходники из stills.tsv кладём в data/art/stills
под именем из столбца file без расширения. Из корня: python tools/art/stills.py.
Координаты — левая, верхняя, правая и нижняя границы в процентах оригинала.
В «Гарри Поттере» обе графы пусты, фотография целиком с рамкой по краям.
"""
import csv
import sys
from pathlib import Path

from PIL import Image, ImageOps

from details import ROOT, save


def bounds(spec):
    x, y, right, bottom = map(float, spec.split())
    if not (0 <= x < right <= 100 and 0 <= y < bottom <= 100):
        raise ValueError(spec)
    return x, y, right, bottom


def render(image, stem, box):
    pixels = tuple(round(n * side / 100) for n, side in zip(box, image.size * 2))
    tile = ImageOps.contain(image.crop(pixels), (1248, 686), Image.Resampling.LANCZOS)
    save([(tile, 0, 1280)], stem)


def make(row):
    stem = row["file"]
    with Image.open(ROOT / "data/art/stills" / stem) as original:
        image = ImageOps.exif_transpose(original).convert("RGB")
    if stem.startswith("potter"):
        if row["question"] or row["detail"]:
            raise ValueError(f"{stem}: в этом раунде показываем фото целиком")
        photo = ImageOps.contain(image, (1258, 698), Image.Resampling.LANCZOS)
        width, height = photo.width + 22, photo.height + 22
        save([(photo, 0, width)], stem, (width, height))
        return
    wide = bounds(row["detail"])
    if row["question"]:
        x, y, r, b = close = bounds(row["question"])
        if not (wide[0] <= x < r <= wide[2] and wide[1] <= y < b <= wide[3]) or wide == close:
            raise ValueError(stem)
        render(image, stem, close)
        stem = stem.replace("frame", "scene")
    render(image, stem, wide)


if __name__ == "__main__":
    with Path(__file__).with_suffix(".tsv").open(encoding="utf-8") as file:
        for record in csv.DictReader(file, delimiter="\t"):
            if not sys.argv[1:] or record["file"] in sys.argv[1:]:
                make(record)
