"""Заставка режима «На ТВ»: настроечная таблица в духе пятидесятых, только новогодняя.
Запуск из корня: uvx --with fonttools --with brotli python tools/art/standby.py"""
import math, pathlib, re
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

app = pathlib.Path(__file__).parents[2] / "app/web"
font = TTFont(app / "hello/dela-400-cyrillic.woff2")
glyphs, cmap, em = font.getGlyphSet(), font.getBestCmap(), font["head"].unitsPerEm
PAPER, INK, MID, SOFT = "#eadfb8", "#17241f", "#7f8a6b", "#c3bb93"


def text(s, x, y, size, fill, gap=0.0):
    k, adv = size / em, []
    for c in s:
        adv.append(em * 0.3 if c == " " else font["hmtx"][cmap[ord(c)]][0])
    at = x - (sum(adv) * k + gap * (len(s) - 1)) / 2
    d = ""
    for c, a in zip(s, adv):
        if c != " ":
            pen = SVGPathPen(glyphs, lambda v: f"{v:.0f}")
            glyphs[cmap[ord(c)]].draw(TransformPen(pen, (k, 0, 0, -k, at, y)))
            d += pen.getCommands()
        at += a * k + gap
    return f'<path fill="{fill}" d="{d}"/>'


def ring(x, y, r, w, c=INK):
    return f'<circle cx="{x}" cy="{y}" r="{r}" fill="none" stroke="{c}" stroke-width="{w}"/>'


def flake(x, y, r, c=INK, w=5):
    d = ""
    for i in range(6):
        a = math.pi * i / 3 + math.pi / 6
        p = lambda q, b=0.0: (x + q * math.cos(a + b), y + q * math.sin(a + b))
        d += f"M{x} {y}L{p(r)[0]:.0f} {p(r)[1]:.0f}"
        for q in (0.55, 0.8):
            tip, l, m = p(r * q), p(r * (q + 0.2), 0.24), p(r * (q + 0.2), -0.24)
            d += f"M{l[0]:.0f} {l[1]:.0f}L{tip[0]:.0f} {tip[1]:.0f}L{m[0]:.0f} {m[1]:.0f}"
    return f'<path d="{d}" fill="none" stroke="{c}" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round"/>'


o = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice"><path fill="{PAPER}" d="M0 0h1600v900H0z"/>']
# сетка
grid = "".join(f"M{x} 0v900" for x in range(50, 1600, 100)) + "".join(f"M0 {y}h1600" for y in range(50, 900, 100))
o.append(f'<path d="{grid}" stroke="{SOFT}" stroke-width="3"/>')
# рамка с чёрными и белыми клиньями
teeth = "".join(f"M{x} 0h50v26h-50zM{x} 874h50v26h-50z" for x in range(0, 1600, 100)) + "".join(f"M0 {y}h26v50H0zM1574 {y}h26v50h-26z" for y in range(26, 874, 100))
o.append(f'<path fill="{INK}" d="{teeth}"/>')
# угловые мишени со снежинками
for x, y in ((190, 172), (1410, 172), (190, 728), (1410, 728)):
    o += [f'<circle cx="{x}" cy="{y}" r="122" fill="{PAPER}"/>', ring(x, y, 118, 8), ring(x, y, 100, 3), flake(x, y, 82)]
# лучи и кольца
X, Y = 800, 352
rays = ""
for i in range(24):
    a, b = (2 * math.pi * (i + k) / 24 for k in (0.0, 0.5))
    rays += f"M{X} {Y}L{X+322*math.cos(a):.0f} {Y+322*math.sin(a):.0f}A322 322 0 0 1 {X+322*math.cos(b):.0f} {Y+322*math.sin(b):.0f}z"
o += [f'<circle cx="{X}" cy="{Y}" r="322" fill="{PAPER}"/>', f'<path fill="{SOFT}" d="{rays}"/>', ring(X, Y, 322, 9), ring(X, Y, 304, 3)]
o += [f'<circle cx="{X}" cy="{Y}" r="236" fill="{MID}"/>', ring(X, Y, 236, 9), ring(X, Y, 216, 3)]
# клинья резкости по бокам и шкала серого
for s in (-1, 1):
    o.append(f'<g transform="translate({X+s*330} {Y}) scale({s} 1)" fill="{INK}">' + "".join(f'<path d="M20 {k*15-1}L190 {k*26-6}v12L20 {k*15+1}z"/>' for k in range(-3, 4)) + "</g>")
# Аркадий в две краски, в колпаке, подмигивает
html = (app / "index.html").read_text()
head = re.search(r'<g class="head">.*?</g>\s*</svg>', html, re.S)[0]
head = re.sub(r"</svg>$", "", head)
body = re.search(r'<div class="host scene"><svg[^>]*>(.*?)<g class="head">', html, re.S)[1]
art = re.sub(r' class="[^"]*"', "", body + head)
art = art.replace('<ellipse cx="218" cy="196" rx="18" ry="13"/>', "").replace('<circle cx="216" cy="197" r="7.500"/>', "")
PALETTE = {"#1c1c24": INK, "#0d0d12": INK, "#fffaf0": PAPER, "#fff": "#f6eecf", "#dcdcdc": SOFT, "#d8283c": PAPER, "#96152a": INK, "#a4572a": INK, "#d99a72": SOFT, "#e2a27a": SOFT, "#f2bb96": PAPER, "#2a1a14": INK, "#c47d55": INK, "#6a1420": INK, "#e08a72": MID}
art = re.sub(r"#[0-9a-f]{3,6}\b", lambda m: PALETTE.get(m[0], m[0]), art)
hat = f'<path d="M78 150Q92 26 196 18q74 0 104 74l-26 14q-16-24-38-26 26 34 30 72z" fill="{INK}"/><circle cx="288" cy="106" r="23" fill="#f6eecf" stroke="{INK}" stroke-width="5"/><rect x="60" y="126" width="220" height="40" rx="20" fill="#f6eecf" stroke="{INK}" stroke-width="5"/>'
wink = f'<path d="M198 198q20-16 40 0" stroke="{INK}" stroke-width="8" fill="none" stroke-linecap="round"/>'
o.append(f'<clipPath id="m"><circle cx="{X}" cy="{Y}" r="214"/></clipPath><g clip-path="url(#m)"><g transform="translate({X-170*1.16:.0f} {Y-248*1.16+30:.0f}) scale(1.16)">{art}{wink}{hat}</g></g>')
# вывеска
o.append(f'<path fill="{INK}" d="M250 628h1100l34 72-34 72H250l-34-72z"/><path fill="none" stroke="{PAPER}" stroke-width="4" d="M260 642h1080l27 58-27 58H260l-27-58z"/>')
o.append(text("ОСТАВАЙТЕСЬ С НАМИ", 800, 724, 61, PAPER, 2))
o.append(f'<path fill="{PAPER}" stroke="{INK}" stroke-width="5" d="M420 792h760v58H420z"/>')
o.append(text("ПРАЗДНИК СКОРО ПРОДОЛЖИТСЯ", 800, 831, 27, INK, 2))
o.append("</svg>")
(app / "standby.svg").write_text("".join(o))
print(len("".join(o)))
