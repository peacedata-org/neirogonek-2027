"""Вопрос про титры «Матрицы». Постановочная иллюстрация к рассказу Саймона Уайтли.
Из корня: python tools/art/codebook.py cache/Assorted_sushi.png
Нужны Pillow, numpy, fc-match, шрифты Noto Sans Mono CJK JP и Noto Serif CJK JP.
Фото для обложки: Dbarak, CC0, https://commons.wikimedia.org/wiki/File:Assorted_sushi.png
"""

import random
import subprocess
import sys

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont, ImageOps

W, H = 1248, 686


def font(name, size):
    path, idx = subprocess.check_output(["fc-match", "-f", "%{file}:%{index}", name], text=True).split(":")
    return ImageFont.truetype(path, size, index=int(idx))


def rain():
    rng = random.Random(207)
    glyphs = "ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾉﾊﾋﾌﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜ0123456789:+=<>"
    bg = Image.new("RGB", (W, H), "#000904")
    for step, blur, bright in [(12, 1.3, 70), (21, 0.3, 147), (28, 0, 248)]:
        layer = Image.new("RGB", (W, H))
        draw = ImageDraw.Draw(layer)
        face = font("Noto Sans Mono CJK JP:style=Bold", int(step * 1.08))
        for x in range(0, W, step):
            if step == 28 and rng.random() < 0.42:
                continue
            y = rng.randint(-600, 10)
            while y < H + 360:
                length = rng.randint(9, 30)
                lum = bright * rng.uniform(0.52, 1)
                for k in range(length):
                    if 0 <= y < H + step:
                        c = int(lum * (k / length) ** 1.5)
                        color = (c // 10, c, int(c * 0.37))
                        if k == length - 1 and lum > 115:
                            color = (184, 255, 209)
                        draw.text((x + step // 2, y), rng.choice(glyphs), font=face, anchor="mm", fill=color)
                    y += step
                y += step * rng.randint(3, 14)
        bg = ImageChops.add(bg, layer.filter(ImageFilter.GaussianBlur(blur)))
    glow = bg.filter(ImageFilter.GaussianBlur(6))
    return ImageChops.add(bg, glow)


def cover(photo=None):
    # Обложка с печатью и бумажным корешком.
    size = (432, 556)
    page = Image.new("RGB", size, "#f3edda")
    d = ImageDraw.Draw(page)
    red = "#bf281e"
    black = "#111c21"
    d.rectangle((0, 0, 15, 556), fill=red)
    d.rectangle((18, 0, 22, 556), fill=black)
    d.ellipse((296, 27, 402, 133), fill=red)
    face = font("Noto Serif CJK JP:style=Bold", 92)
    d.text((46, 80), "寿司", font=face, anchor="lm", fill=black)
    d.text((54, 163), "家で作る日本料理", font=font("Noto Serif CJK JP:style=Bold", 25), anchor="lm", fill=black)
    d.line((53, 194, 399, 194), fill=red, width=4)
    if photo is not None:
        photo = photo.crop((580, 550, 2168, 1650))
        photo = ImageOps.fit(photo, (403, 315), method=Image.Resampling.LANCZOS)
        page.paste(photo, (28, 211))
    d.rectangle((28, 529, 431, 555), fill=black)
    return page


def tableau(bg, page, hidden):
    book = Image.new("RGBA", (490, 635))
    d = ImageDraw.Draw(book)
    # Толстый блок страниц под твёрдым переплётом.
    d.rounded_rectangle((36, 54, 475, 616), radius=6, fill="#304435")
    for i in range(22, 0, -1):
        color = ["#a89e86", "#c7bca3", "#b7ab96", "#d1c9a9", "#dbd3bc"][i % 5]
        d.rounded_rectangle((18 + i, 32 + i, 450 + i, 588 + i), radius=3, fill=color)
    d.rectangle((15, 34, 32, 604), fill="#172d27")
    d.rectangle((18, 33, 456, 594), fill="#071c16")
    if hidden:
        # Под размытием не оставляем ни букв, ни цветовых подсказок.
        blank = Image.new("RGB", page.size, "#bdbca5")
        fill = ImageDraw.Draw(blank)
        fill.rectangle((0, 0, 432, 210), fill="#ede8cb")
        fill.rounded_rectangle((62, 38, 245, 124), radius=26, fill="#554e49")
        fill.ellipse((300, 24, 405, 130), fill="#b84329")
        fill.polygon([(10, 242), (449, 300), (470, 553), (200, 610)], fill="#41554d")
        fill.ellipse((39, 317, 348, 459), fill="#bc8053")
        page = page.copy()
        page.paste(blank.filter(ImageFilter.GaussianBlur(42)).crop((28, 0, 432, 526)), (28, 0))
    book.paste(page, (19, 34))
    for x, c in enumerate(["#fff8cd", "#bc7f63", "#77281f", "#334033", "#e0ca91"]):
        d.line((43 + x, 35, 43 + x, 588), fill=c)
    book = book.rotate(-7, resample=Image.Resampling.BICUBIC, expand=True)
    result = bg.copy()
    loc = ((W - book.width) // 2, (H - book.height) // 2)
    shadow = Image.new("L", result.size)
    shadow.paste(book.getchannel("A"), (loc[0] + 9, loc[1] + 15))
    result.paste((0, 5, 3), (0, 0, W, H), shadow.filter(ImageFilter.GaussianBlur(29)))
    result.paste(book, loc, book)
    rgb = np.array(result, dtype=float)
    y, x = np.mgrid[0:H, 0:W]
    grain = np.random.default_rng(42).normal(0, 2, (H, W))
    rgb *= (1.09 - 0.12 * (x / W) - 0.18 * (y / H) ** 2)[:, :, None]
    rgb += grain[:, :, None]
    return Image.fromarray(rgb.clip(0, 255).astype("uint8"))


if __name__ == "__main__":
    from details import save

    bg = rain()
    with Image.open(sys.argv[1]) as photo:
        page = cover(photo.convert("RGB"))
    save(tableau(bg, page, False), "scene228")
    save(tableau(bg, page, True), "frame228")
