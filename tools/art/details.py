"""«Что за кадром?» — два плана оригинала. Из корня: python tools/art/details.py.
Сохранить оригиналы в data/art/details под номерами 21.jpg … 24.jpg и по списку в details.tsv.
Для 21–24 указаны пиксели, для остальных в details.tsv — центр и ширина в процентах.
У Wikimedia Commons достаточно версии 1280px. Пустая графа detail — показать весь кадр.
Метки времени в секундах для webm: 121 — 147, 127 — 78,17. Для каждой пары заданы координаты фрагмента с вопросом и крупного плана разгадки.
"""
import csv
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageOps

ROOT = Path(__file__).resolve().parents[2]
ART = ROOT / "app/web/art"
CROPS = {
    # В. Серов, 1887. Третьяковская галерея, Google Art Project. Общественное достояние.
    # https://commons.wikimedia.org/wiki/File:Valentin_Serov_-_Девочка_с_персиками._Портрет_В.С.Мамонтовой_-_Google_Art_Project.jpg
    21: ((0, 850, 3555, 2850), (412, 40, 1692, 1320)),
    # NASA / Carla Thomas, EC-98-44740-2 (1998), PD-USGov-NASA.
    # https://commons.wikimedia.org/wiki/File:Atlantis_on_Shuttle_Carrier_Aircraft.jpg
    22: ((115, 985, 755, 1345), None),
    # В. Васнецов, 1898. Третьяковская галерея, Google Art Project. Общественное достояние.
    # https://commons.wikimedia.org/wiki/File:Viktor_Vasnetsov_-_Богатыри_-_Google_Art_Project.jpg
    23: ((941, 0, 2045, 621), (1070, 65, 1790, 905)),
    # Safety Last! (1923), фотография из An American Comedy, 1928, Harold Lloyd, Wesley Stout. PD-US.
    # https://commons.wikimedia.org/wiki/File:Safetylast-1.jpg
    24: ((0, 751, 928, 1273), (132, 186, 680, 852)),
}


def save(parts, stem, size=(1280, 720)):
    # Полный оригинал не растягиваем. В свободном месте рядом показываем деталь.
    card = Image.new("RGB", size, "#142039")
    pen = ImageDraw.Draw(card)
    for pic, x, width in parts:
        w, h = pic.size
        left = x + (width - w) // 2
        top = (card.height - h) // 2
        for pad, color in [(11, "#754621"), (9, "#e0ae54"), (4, "#ffe0a2"), (2, "#5c3512")]:
            pen.rectangle((left-pad, top-pad, left+w+pad-1, top+h+pad-1), fill=color)
        card.paste(pic, (left, top))
    target = ART / (stem + ".webp")
    for quality in (92, 85, 77, 68, 58, 48, 38, 28, 20):
        card.save(target, quality=quality, method=4)
        if target.stat().st_size < 149000:
            return
    raise ValueError(stem)


def box(image, spec, width, height):
    if isinstance(spec, tuple):
        return spec
    cx, cy, percent = map(int, spec.split())
    w = min(round(image.width * percent / 100), round(image.height * width / height))
    h = round(w * height / width)
    x = min(image.width - w, max(0, round(image.width * cx / 100 - w / 2)))
    y = min(image.height - h, max(0, round(image.height * cy / 100 - h / 2)))
    return x, y, x + w, y + h


def render(n, question, detail):
    with Image.open(ROOT / f"data/art/details/{n}.jpg") as src:
        image = src.convert("RGB")
    fit = Image.Resampling.LANCZOS
    preview = ImageOps.fit(image.crop(box(image, question, 1248, 688)), (1248, 688), method=fit)
    save([(preview, 0, 1280)], f"frame{n}")
    if detail:
        full = ImageOps.contain(image, (864, 676), method=fit)
        left = full.width + 38
        size = (1280 - left - 38, 676)
        enlarged = ImageOps.fit(image.crop(box(image, detail, *size)), size, method=fit)
        save([(full, 0, left), (enlarged, left, 1280-left)], f"scene{n}")
    else:
        full = ImageOps.contain(image, (1248, 686), method=fit)
        save([(full, 0, 1280)], f"scene{n}")


if __name__ == "__main__":
    with Path(__file__).with_suffix(".tsv").open(encoding="utf-8") as file:
        for row in csv.DictReader(file, delimiter="\t"):
            CROPS[int(row["number"])] = (row["question"], row["detail"])
    for number in map(int, sys.argv[1:]) if sys.argv[1:] else CROPS:
        render(number, *CROPS[number])
