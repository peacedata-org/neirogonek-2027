#!/usr/bin/env python3
"""Контуры букв для карточки с QR: в скачанной картинке шрифта нет, поэтому буквы рисуем линиями.

Запуск из корня: python3 tools/qr/glyphs.py (нужны fonttools и brotli). Пишет app/web/glyphs.json.
"""
import json
import string
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

WEB = Path(__file__).resolve().parents[2] / "app/web"
RU = "абвгдежзийклмнопрстуфхцчшщъыьэюяё"
CHARS = string.ascii_letters + string.digits + RU + RU.upper() + " .,-_:/!?«»()&+"

font = TTFont(WEB / "fonts/golos.woff2")
font = instantiateVariableFont(font, {"wght": 700})
names, glyphs = font.getBestCmap(), font.getGlyphSet()
out = {}
for c in CHARS:
    if ord(c) not in names:
        print("нет буквы", c)
        continue
    g = glyphs[names[ord(c)]]
    pen = SVGPathPen(glyphs, ntos=lambda x: str(round(x)))
    g.draw(pen)
    out[c] = [round(g.width), pen.getCommands()]
(WEB / "glyphs.json").write_text(json.dumps({"size": font["head"].unitsPerEm, "chars": out}, ensure_ascii=False, separators=(",", ":")) + "\n")
print(len(out), "букв")
