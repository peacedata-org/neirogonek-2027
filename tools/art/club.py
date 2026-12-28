"""«Что за кадром?» — Соня и Застольный клуб. Из корня: python tools/art/club.py.

Нужны Pillow, numpy, fonttools, rsvg-convert, fc-match, шрифты Noto Serif Display Bold
и Fira Sans Condensed Medium. В приложение идёт только широкая заставка WebP.
Для печати и редизайна обе версии в SVG и полный кадр PNG останутся в cache/.
"""

import io
import math
import random
import subprocess
from pathlib import Path

import numpy as np
from fontTools.misc.transform import Transform
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / "cache"


def font(name):
    family, _, style = name.partition(":style=")
    match = subprocess.check_output(["fc-match", "-f", "%{family}|%{style}|%{file}", name], text=True)
    families, styles, path = match.split("|")
    if family not in families.split(",") or style not in styles.split(","):
        raise ValueError(f"Не найден шрифт {family} {style}")
    return TTFont(path)


face = font("Noto Serif Display:style=Bold")
cond = font("Fira Sans Condensed:style=Medium")


def grad(n, colors, radial=False, opts=None):
    t = "radialGradient" if radial else "linearGradient"
    if opts is None:
        opts = 'cx=".43" cy=".29" r=".74"' if radial else 'x1="0" x2="0" y1="0" y2="1"'
    seq = colors.split()

    def stop(i, item):
        c, _, o = item.partition("/")
        return f'<stop offset="{i / (len(seq) - 1):.4f}" stop-color="#{c}" stop-opacity="{o or 1}"/>'

    return f'<{t} id="{n}" {opts}>' + "".join(stop(i, s) for i, s in enumerate(seq)) + f"</{t}>"


horiz = 'x1="0" x2="1" y1="0" y2=".1"'
DEFS = grad("bg", "031627 0a2536 09172c 121127 200f24 270d1d", False, horiz)
DEFS += grad("halo", "1aa6ac/.7 0c607a/.45 02406c/.18 062868/0", True, 'r=".5"')
DEFS += grad("ruby", "f64822/.5 d32935/.35 c01845/.1 e92444/0", True, 'r=".5"')
DEFS += grad("fade", "fff4c9/.8 ffc77b/.46 ff8b34/.14 fc9528/0", True, 'r=".5"')
DEFS += grad("aura", "ffead0/1 ffca54/.65 fea724/.22 ff8030/0", True, 'r=".5"')
DEFS += grad("glass", "355376/.5 36788b/.12 11203b/.18 00566c/.33", False, 'x2=".6" y2="1"')
DEFS += grad("ivory", "fffbdb ffd484 fef6cb b87432 7f390b ffc357 fff5cc f5b951 b64d12")
DEFS += grad("gold", "7f3610 e69934 fff7b5 a7571b ffe29b fffbd4 da8423 fff1a5 e89d48 8f420c", False, horiz)
DEFS += grad("letters", "fffdec ffffde ffeb90 fcc85f f5992b ffd271 fff4ae ffd56b")
DEFS += grad("ribbon", "351220 6e1624 3b0f23 581022 2e091b 771821 36091d", False, horiz)
DEFS += grad("back", "2c081e 7b1830 2b0716")
DEFS += grad("fur", "e5e3dd babdce 979bb2 686e8c 0d203c", True)
DEFS += grad("tuft", "bbc8e2 778399 354066")
DEFS += grad("dark", "76829b 46506a 232d45")
DEFS += grad("ear", "aa5269 f8a484 ffb198")
DEFS += grad("light", "fffbef e2e4ef a9aec7")
DEFS += grad("eye", "fffeb9 ffda47 ef8c23 a94311", True, 'cx=".52" cy=".80" r=".75"')
DEFS += grad("bow", "fe5b46 d82232 890925 470320", True)
DEFS += grad("orange", "fff194 ffa11f f9580b 9e2210", True)
DEFS += grad("leaf", "98da69 1ca06e 025251")
DEFS += grad("gBall", "fffddb fbbb52 af5a12 55272b ecaf42", True, 'cx=".31" cy=".29" r=".76"')
DEFS += grad("rBall", "ff9b80 e12b3b 8f1025 3c031a aa3530", True, 'cx=".31" cy=".29" r=".76"')
DEFS += grad("vignette", "040312/0 040312/0 040312/0 040312/.14 000413/.7", True, 'cx=".5" cy=".48" r=".69"')


def el(x, y, w, h, fill, op=1):
    return f'<ellipse cx="{x}" cy="{y}" rx="{w}" ry="{h}" fill="{fill}" opacity="{op}"/>'


def circle(x, y, r, fill, op=1):
    return el(x, y, r, r, fill, op)


def ring(x, y, r, c, w, op=1):
    return f'<circle cx="{x}" cy="{y}" r="{r}" fill="none" stroke="{c}" stroke-width="{w}" opacity="{op}"/>'


def p(d, f="none", s="none", w=1, o=1):
    return f'<path d="{d}" fill="{f}" stroke="{s}" stroke-width="{w}" opacity="{o}" stroke-linejoin="round" stroke-linecap="round"/>'


def g(a, t="", o=1):
    return f'<g opacity="{o}" transform="{t}">{a}</g>'


def mirror(a):
    return a + g(a, "scale(-1 1)")


def sparkle(x, y, r, o=1):
    a = circle(0, 0, 45, "url(#aura)", 0.46) + p("M0-30 Q2-4 23 0 Q2 3 0 30 Q-2 3-23 0 Q-2-4 0-30", "#fffbd4")
    return g(a, f"translate({x} {y}) scale({r / 30})", o)


class ShortFeet(Transform):
    """Укорачиваем ножки «Д», чтобы не касались нижней каймы."""

    def transformPoint(self, pt):
        x, y = pt
        return super().transformPoint((x, y * 0.45 if y < 0 else y))


def arc_text(text, font, w, h, y, drop, track, gold=False):
    """Ставим центр буквы на параболу, поворачиваем по касательной. drop — перепад высоты от середины к краю."""
    glyphs = font.getGlyphSet()
    names = [font.getBestCmap()[ord(c)] for c in text]
    units = [glyphs[i].width for i in names]
    k = (w - track * (len(names) - 1)) / sum(units)
    v = h / font["OS/2"].sCapHeight
    x = -w / 2
    m = ""
    for c, name, u in zip(text, names, units):
        step = u * k
        if name != "space":
            cx = x + step / 2
            dy = drop * (cx / (w / 2)) ** 2
            a = math.degrees(math.atan(8 * drop * cx / w**2))
            pen = SVGPathPen(glyphs, ntos=lambda x: str(round(x, 2)))
            matrix = ShortFeet if c == "Д" else Transform
            glyphs[name].draw(TransformPen(pen, matrix(k, 0, 0, -v, -step / 2, h / 2)))
            d = pen.getCommands()
            if gold:
                ink = (
                    g(p(d, "#230619", "#190a1c", 9), "translate(0 7)")
                    + g(p(d, "#b65510", "#7b350e", 4), "translate(0 4)")
                    + p(d, "url(#letters)", "#ffe193", 1.45)
                )
            else:
                ink = p(d, "#fff0c1")
            m += g(ink, f"translate({cx:.2f} {y + dy:.2f}) rotate({a:.2f})")
        x += step + track
    return m


def bauble(x, y, r, ball):
    a = p("M0 -520V-46", s="#e9b46b", w=1.2) + ring(0, -48, 5, "#ffecb6", 1.8) + p("M-8 -36V-46H8V-36Z", "url(#gold)")
    a += circle(0, 0, 40, f"url(#{ball})") + el(-14, -18, 8, 4, "#fffde6", 0.72)
    a += p("M-38 -10 Q0 6 38 -10 M-37 14 Q0 31 37 14", s="#ffdc8a", w=1.6, o=0.76)
    for i in range(-2, 3):
        a += g(
            p("M0-8L5 0L0 8L-5 0Z", "#ffe79c"),
            f"translate({i * 15} {9 - 1.6 * i * i}) scale({1 - 0.096 * i * i} 1)",
            0.9,
        )
    return g(a, f"translate({x} {y}) scale({r / 40})")


def cat():
    # Как у Сони из «Мы едим»: три полоски на лбу, розовые уши и длинные усы.
    a = p("M-235 255Q-235 147-100 109H100Q235 147 235 255Z", "url(#dark)", "#162238", 6)
    a += p("M-127 133L0 271 127 133", "url(#light)")
    a += mirror(
        p("M-163-26Q-205-106-197-199Q-195-223-173-217Q-85-195-31-126L-52 5Z", "url(#tuft)", "#21243b", 6)
        + p("M-187-185Q-185-208-166-197Q-113-175-69-126L-153-37Q-181-102-187-185Z", "url(#ear)")
        + p("M-163-57L-188-102L-159-85L-178-125L-141-99L-142-131L-92-91Z", "#d4d7df")
        + p("M-195-151Q-199-178-197-199Q-195-223-173-217Q-121-203-85-176", s="#fff9da", w=6, o=0.94)
    )
    a += p(
        "M0-167C-113-167-198-102-199 3L-216 29L-194 27L-210 56L-188 50Q-159 161 0 165Q159 161 188 50L210 56L194 27L216 29L199 3C198-102 113-167 0-167Z",
        "url(#fur)",
        "#22263c",
        5,
    )
    a += p("M-195-54Q-157-147-23-167L0-167Q125-167 188-67Q115-146 0-145Q-123-145-195-54", "#fff5dc", "none", 1, 0.47)
    a += p("M-17-166Q-16-114 0-76Q16-114 17-166Q0-169-17-166", "url(#dark)")
    a += mirror(
        p("M-75-155Q-69-118-37-98L-44-162Z", "url(#dark)")
        + p("M-199-9L-148 12L-196 15 M-193 32L-146 39L-183 56 M-177 67L-141 64L-168 86", "url(#dark)")
        + p("M-176 58Q-120 36-67 58Q-18 83 0 65V161Q-115 161-176 58", "#eef3fa", "none", 1, 0.43)
    )
    a += el(0, 116, 82, 42, "#e1e2ee")
    a += p("M-21 101Q0 122 21 101Q1 153-21 101", "#342338")
    a += mirror(el(-43, 83, 60, 44, "url(#light)") + p("M0 84Q-16 127-51 108", s="#292137", w=6))
    for side in (-1, 1):
        a += g(
            el(89, 9, 83, 82, "#20223b", 0.4)
            + el(89, 1, 77, 77, "#99a5c1")
            + el(89, 0, 56, 52, "#fff8df")
            + el(85, 1, 39, 47, "url(#eye)")
            + el(81, 1, 18, 40, "#151326")
            + el(80, -10, 8, 11, "#fffae6")
            + p("M34-3Q98-40 146-17Q136-68 86-65Q40-62 34-3Z", "#9398aa")
            + p("M35-6Q88-35 145-17", s="#282236", w=8),
            f"scale({side} 1)",
        )
    a += p("M-134-76Q-96-90-58-70 M53-75Q99-108 129-92", s="#34384d", w=11)
    a += p("M-16 6Q0-8 16 6 M-161-10L-190-27M161-10L190-27", s="#5c2c14", w=15)
    a += p("M-16 5Q0-9 16 5 M-161-13L-190-30M161-13L190-30", s="url(#gold)", w=9)
    a += mirror(
        circle(-90, 0, 72, "url(#glass)")
        + ring(-90, 1, 72, "#452112", 13)
        + ring(-90, 0, 72, "url(#ivory)", 10)
        + ring(-90, -1, 76, "#fff1c8", 1.8)
        + p("M-145-19Q-129-60-87-59", s="#fffbe7", w=5, o=0.55)
        + p("M-64 71Q-151 30-247 48M-70 84Q-178 61-265 100M-70 96Q-167 97-224 144", s="#fff9e6", w=4)
        + circle(-45, 76, 3, "#76768f")
        + circle(-29, 95, 2.5, "#76768f")
        + circle(-56, 91, 2.6, "#76768f")
    )
    a += p("M0 83Q-6 81-24 63Q-31 45 0 46Q31 45 24 63Q6 81 0 83Z", "#8a4754", "#542f36", 3)
    a += el(-1, 55, 18, 6, "#f9938e")
    a += mirror(
        p("M-4 196Q-113 116-110 164Q-131 237-88 236L-5 207Z", "url(#bow)", "#390b19", 5)
        + p("M-94 171Q-61 172-19 195L-85 212Q-60 190-94 171Z", "#730b28")
        + p("M-111 172Q-108 139-57 167", s="#ffa967", w=5)
    )
    a += p("M-22 178Q0 165 22 178Q30 199 21 216Q0 229-22 216Q-31 195-22 178Z", "url(#bow)", "#60142b", 4)
    a += sparkle(144, -48, 23)
    return a


def paw():
    return g(
        el(0, 9, 60, 36, "#170919", 0.7)
        + p("M-54-4C-52-54 50-54 53-4C61 32 34 39 21 30C15 45-12 45-20 34Q-56 44-54-4Z", "url(#light)", "#18182d", 5)
        + p("M-20 34Q-28 25-23 5M21 30Q13 23 16 5", s="#72788b", w=5)
        + p("M-42-9Q-19-42 21-27", s="#fff7e2", w=5),
        "rotate(-6)",
    )


def background(W):
    r = random.Random(3107)
    a = f'<rect x="{-W}" width="{2 * W}" height="1080" fill="url(#bg)"/>'
    a += el(-0.75 * W, 226, W * 1.08, 814, "url(#halo)") + el(0.78 * W, 769, W * 1.13, 868, "url(#ruby)")
    a += el(0, 456, 484, 524, "url(#fade)", 0.36)
    # Свет расходится от волчка.
    for i in range(-10, 11):
        a += g(
            p("M0 0L-67 -1734H157Z", "#ffde99" if i > 0 else "#88e9ff", o=0.014 + r.random() * 0.022),
            f"translate(0 600) rotate({i * 11.25})",
        )
    a += g(
        p("M0 -415L293 293L-415 0L293 -293L0 415L-293 -293L415 0L-293 293Z", s="#f4ce91", w=1.5, o=0.23),
        "translate(0 449) rotate(22.5)",
    )
    a += g(
        p("M0 -415L293 293L-415 0L293 -293L0 415L-293 -293L415 0L-293 293Z", s="#f4ce91", w=1.5, o=0.23),
        "translate(0 449)",
    )
    for radius, op, sw in [
        (330, 0.48, 1.3),
        (335, 0.32, 4),
        (351, 0.4, 1.4),
        (407, 0.25, 1.2),
        (414, 0.35, 1.7),
        (580, 0.22, 1.3),
        (805, 0.15, 1),
    ]:
        a += ring(0, 449, radius, "#ffc980", sw, op)
    for i in range(120):
        key = i % 10 == 0
        dot = i % 5 == 0
        a += g(
            p("M0-350V-338" if dot else "M0-351V-346", s="#ffe391", w=2.3 if dot else 1.8, o=0.79 if dot else 0.46)
            + (p("M0-407L9-392L0-365L-9-392Z", "url(#ivory)", o=0.93) if key else ""),
            f"translate(0 449) rotate({i * 3})",
        )
    for i in range(1, 13):
        a += mirror(
            p(
                f"M{W + 12} {325 + 14 * i}C{0.80 * W} {290 + 19 * i} {W * 0.67} {712 + 17 * i} 100 {690 + i * 4}",
                s="#ffdfa8",
                w=1.1,
                o=0.10,
            )
        )
    for i in range(370):
        x, y = r.uniform(-W, W), r.uniform(0, 1080)
        if abs(x) < 251 and y < 685:
            continue
        if i % 7 == 0:
            R = r.uniform(12, 75)
            a += circle(x, y, R, "url(#aura)", r.uniform(0.035, 0.18))
            a += circle(x, y, R * 0.38, "#f8a648", r.uniform(0.018, 0.07))
        else:
            rad = 1 + 3.6 * r.random() ** 3
            a += circle(x, y, rad, "#ffecb3" if i % 3 else "#fffbee", r.uniform(0.19, 0.89))
            if rad > 3:
                a += circle(x, y, 8 * rad, "url(#fade)", 0.41)
    for xx, yy, sz in [
        (-0.54, 176, 27),
        (-0.83, 466, 21),
        (-0.45, 401, 13),
        (0.36, 105, 19),
        (0.52, 345, 37),
        (0.86, 326, 16),
        (-0.71, 900, 23),
        (0.62, 952, 19),
        (-0.27, 988, 13),
        (0.94, 812, 25),
        (-0.91, 67, 13),
    ]:
        a += sparkle(xx * W, yy, sz)
    for xx, yy, sz, col in [
        (-0.837, 192, 60, "gBall"),
        (-0.715, 323, 81, "rBall"),
        (0.694, 188, 60, "rBall"),
        (0.817, 351, 79, "gBall"),
    ]:
        a += bauble(xx * W, yy, sz, col)
    a += f'<rect x="{-W}" width="{2 * W}" height="1080" fill="url(#vignette)"/>'
    return a


def ribbon():
    # Золотые крылышки за вывеской.
    side = p("M-535 550Q-672 584-823 582V801Q-675 805-535 781Z", "url(#back)", "#12091a", 8)
    side += p("M-552 555Q-678 580-821 581 M-552 777 Q-670 799-821 801", s="url(#gold)", w=11)
    side += p("M-552 546Q-691 571-823 572 M-552 786Q-684 809-823 810", s="#ffefb9", w=2.6)
    for i in range(3):
        v = i * 42
        q = 25 if i == 1 else 0
        side += p(f"M-574 {634 + v}Q-687 {649 + v}-810 {649 + v}H{-810 - q}", s="#2a081b", w=22)
        side += p(f"M-574 {631 + v}Q-687 {646 + v}-810 {646 + v}H{-810 - q}", s="url(#gold)", w=10)
    side += p("M-600 568L-560 602V778L-600 834Z", "#340c1a", "url(#ivory)", 3)
    a = mirror(side)
    edge = "M-600 607Q0 439 600 607V835Q0 667-600 835Z"
    a += g(p(edge, "#130616", "#0a0715", 16), "translate(0 7)")
    a += p(edge, "url(#ribbon)", "#fffbe1", 16)
    a += p(edge, "url(#ribbon)", "url(#gold)", 11)
    a += p("M-586 625Q0 458 586 625V816Q0 653-586 816Z", s="#ffdda0", w=2.3, o=0.75)
    return a


def emblem():
    a = mirror(
        p(
            "M-42-21Q-91-12-176-36Q-154-7-65-5Q-133-1-144-5Q-125 15-61 16L-118 21Q-90 42-49 32L-78 48Q-46 57-26 39Z",
            "url(#gold)",
            "#fdc96e",
            1.8,
        )
    )
    a += el(0, 4, 50, 45, "url(#orange)") + p("M-35-9Q-29-24-15-26", s="#ffe7a7", w=6)
    a += p("M-6-44Q10-69 49-58Q36-26-6-40Z", "url(#leaf)", "#fed683", 2)
    a += p("M-6-32Q-6-41-17-52", s="#fdd06f", w=5)
    return a


def poster(wide):
    W = 1500 if wide else 960
    scale = 1.44 if wide else 1
    a = background(W)
    a += g(cat(), "translate(0 295)")
    a += g(ribbon(), f"scale({scale} 1)")
    a += arc_text("ЧТО? ЗА? КАДРОМ?", face, 1080 * scale, 134 if wide else 126, 635, 65, 8 * scale, True)
    a += mirror(g(paw(), "translate(-215 524) rotate(-5)"))
    a += sparkle(-565 * scale, 596, 39) + sparkle(374 * scale, 781, 31)
    a += g(emblem(), "translate(0 828)")
    a += arc_text("ЗАСТОЛЬНЫЙ КЛУБ", cond, 880 if wide else 730, 64 if wide else 51, 951, -104, 14)
    a += arc_text("2027", cond, 155, 37, 1025, 0, 13)
    a += mirror(p("M-94 1025H-226", s="#ffdc8c", w=2.2) + p("M-241 1025L-230 1018L-219 1025L-230 1032Z", "#ffd77b"))
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{W * 2}" height="1080" viewBox="{-W} 0 {W * 2} 1080"><defs>{DEFS}</defs>{a}</svg>'


def render(wide):
    svg = poster(wide)
    w, h = (1500, 540) if wide else (1920, 1080)
    name = "frame-club-wide" if wide else "frame-club-2027"
    (CACHE / (name + ".svg")).write_text(svg)
    buf = subprocess.run(
        ["rsvg-convert", "-w", str(w * 2), "-h", str(h * 2)], input=svg.encode(), stdout=subprocess.PIPE, check=True
    )
    im = Image.open(io.BytesIO(buf.stdout)).convert("RGB").resize((w, h), Image.Resampling.LANCZOS)
    b = np.asarray(im).astype(np.float32)
    b += np.random.default_rng(2027).normal(0, 1.4 if not wide else 0.65, (h, w, 1))
    im = Image.fromarray(np.uint8(b.clip(0, 255)))
    if wide:
        im.save(ROOT / "app/web/brand/frame-club.webp", quality=91, method=6)

    else:
        im.save(CACHE / (name + ".png"))


if __name__ == "__main__":
    CACHE.mkdir(exist_ok=True)
    render(False)
    render(True)
