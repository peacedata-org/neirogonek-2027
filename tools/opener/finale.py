"""Финал опенинга, 1920x1080, 25 к/с: на полотне салуна наша заставка и студия, наезд до полного экрана.
finale.py КАДРЫ_СТУДИИ КАДРЫ_ФИЛЬМА КУДА. Последний кадр совпадает с живой студией на странице."""
import sys
from multiprocessing import Pool
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from timing import CUT, FPS, LONG, N, ZOOM
ST, FILM, OUT = map(Path, sys.argv[1:4])
W, H = 1920, 1080
QUAD = np.array([(305, 92), (1512, 98), (1500, 988), (297, 975)], float)  # углы полотна
CROP_ID, CROP_ST = (228, 0, 1692, 1080), (405, 0, 1860, 1080)  # что видно на полотне
full = np.array([(0, 0), (W, 0), (W, H), (0, H)], float)

def persp(src, dst):
    a = []
    for (x, y), (u, v) in zip(src, dst):
        a += [[x, y, 1, 0, 0, 0, -u*x, -u*y], [0, 0, 0, x, y, 1, -v*x, -v*y]]
    return np.append(np.linalg.solve(np.array(a), np.array(dst, float).ravel()), 1).reshape(3, 3)
def warp(im, m):
    i = np.linalg.inv(m); i /= i[2, 2]
    return im.transform((W, H), Image.PERSPECTIVE, i.ravel()[:8], Image.BICUBIC)
def put(m, pts):
    p = np.c_[pts, np.ones(len(pts))] @ m.T
    return p[:, :2] / p[:, 2:]
def ease(x): x = min(1, max(0, x)); return x*x*(3-2*x)
def corners(c): x0, y0, x1, y1 = c; return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]

film = sorted(FILM.glob("*.png"))
def lines(f):  # верхний край и вертикальные рамки: по ним ловим дрожь полотна
    g = np.asarray(Image.open(f).convert("L"), float)
    return np.diff(g[0:260, 800:1400].mean(1)), np.diff(g[150:950, 1420:1640].mean(0))
def shift(a, b, r=80):
    c = [np.dot(np.pad(a, r), np.pad(np.pad(b, r)[max(0, s):len(b)+2*r+min(0, s)], (max(0, -s), max(0, s)))) for s in range(-r, r+1)]
    i = int(np.argmax(c))
    if 0 < i < 2*r:  # доли пикселя
        l, m, n = c[i-1:i+2]; return i - r + .5*(l-n)/(l-2*m+n)
    return i - r

def silhouettes(t, lift):
    """Тени зрителей: Соня и снеговик в цилиндре"""
    im = Image.new("L", (W, H)); d = ImageDraw.Draw(im)
    def up(at): return (1 - ease((t-at)/.45))*330 + lift
    y = up(.75)
    d.ellipse((560, 850+y, 800, 1070+y), fill=255)
    d.polygon([(572, 930+y), (580, 775+y), (668, 868+y)], fill=255); d.polygon([(788, 930+y), (780, 775+y), (692, 868+y)], fill=255)
    d.ellipse((500, 1010+y, 860, 1500+y), fill=255)
    y = up(1.2)
    d.ellipse((1100, 860+y, 1310, 1070+y), fill=255); d.ellipse((1030, 1020+y, 1390, 1500+y), fill=255)
    d.rectangle((1135, 720+y, 1275, 890+y), fill=255); d.rectangle((1085, 872+y, 1325, 898+y), fill=255)
    d.polygon([(1110, 945+y), (1020, 975+y), (1112, 990+y)], fill=255)
    return im.filter(ImageFilter.GaussianBlur(7))

def edge(c):
    e = Image.new("L", (W, H)); x0, y0, x1, y1 = c
    ImageDraw.Draw(e).rounded_rectangle((x0+9, y0+9, x1-9, y1-9), 40, fill=255)
    return np.asarray(e.filter(ImageFilter.GaussianBlur(7)), np.float32)/255

def init(j):
    global jit, EDGE
    jit = j; EDGE = {c: edge(c) for c in (CROP_ID, CROP_ST)}

def frame(k):
    t = k/FPS; z = ease((t-ZOOM)/LONG); rng = np.random.default_rng(k)
    im = Image.open(ST/f"{k:04}.png").convert("RGB")
    if z < 1:
        crop = CROP_ID if k < CUT else CROP_ST
        fi = min(k, len(film)-1); q = QUAD + jit[fi]
        # Склейка плёнки: кадр прыгает и вспыхивает
        jump = {CUT: 70, CUT+1: -22}.get(k, 0); flash = {CUT-1: .35, CUT: .6, CUT+1: .2}.get(k, 0)
        onto = persp(corners(crop), q); a, b = put(onto, full), full
        ka = (a[1, 0]-a[0, 0])/W; g = (ka**(1-z)-ka)/(1-ka)  # масштаб по степени: наезд ровный
        now = persp(full, a + (b-a)*g); cam = now @ np.linalg.inv(onto)
        blur = 1.1*(1-z)
        arr = np.asarray(im.filter(ImageFilter.GaussianBlur(blur)) if blur > .15 else im, np.float32)
        lum = np.roll(arr @ np.array([.42, .47, .11], np.float32), jump, 0)
        flick = 1 + .05*np.sin(k*2.1) + .03*rng.standard_normal()
        old = 255*np.clip((lum-12)/215, 0, 1)**.72*.94 + 14
        grain = np.asarray(Image.fromarray(rng.normal(0, 1, (H//2, W//2)).astype(np.float32)).resize((W, H), Image.BILINEAR))
        old = old*flick*(1-flash) + 235*flash + grain*15
        # Царапины и пыль
        for _ in range(rng.integers(0, 3)):
            x = rng.integers(crop[0], crop[2]); old[:, x:x+2] += rng.choice([-45, 45])
        spots = Image.new("L", (W, H)); d = ImageDraw.Draw(spots)
        for _ in range(rng.integers(1, 6)):
            x, y, r = rng.integers(crop[0], crop[2]), rng.integers(0, H), rng.integers(2, 7); d.ellipse((x, y, x+r, y+r*1.6), fill=255)
        old -= np.asarray(spots.filter(ImageFilter.GaussianBlur(1)), np.float32)*.5
        old = np.clip(old, 0, 243)[..., None]*np.array([.97, .95, 1], np.float32)
        c = ease((t-ZOOM-.3)/(LONG*.75))
        pic = Image.fromarray(np.uint8(np.clip(old*(1-c)+arr*c, 0, 255)))
        o = ease((z-.35)/.5); m = Image.fromarray(np.uint8(255*(EDGE[crop]*(1-o)+o)))
        bg = warp(Image.open(film[fi]).convert("RGB"), cam)
        bg = bg.point(lambda v: int(v*(1-ease((z-.12)/.4))))  # старый экран гаснет, чтобы не светил из-под студии
        out = Image.composite(warp(pic, now), bg, warp(m, now))
        out = Image.composite(Image.new("RGB", (W, H), (7, 7, 10)), out, warp(silhouettes(t, 700*z), cam))
    else: out = im
    out.save(OUT/f"{k:04}.png", compress_level=1)

if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    with Pool(8) as p: ls = p.map(lines, film)
    jit = [(shift(ls[0][1], l[1]), shift(ls[0][0], l[0])) for l in ls]
    print("дрожь полотна", [(round(float(x), 1), round(float(y), 1)) for x, y in jit[::6]])
    with Pool(8, init, (jit,)) as p: p.map(frame, range(N), chunksize=3)
