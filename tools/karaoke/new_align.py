"""Собирает строки новых песен: какой текст и в каком порядке поют в клипе и когда.

1. Распознанные слова проходят по каждому варианту текста; по нему можно прыгать к началу
   любой строки, поэтому вырезанные куплеты и лишние припевы находятся сами.
2. Начало каждой строки уточняет CTC по отделённому голосу в окне вокруг найденного места.
Результат лежит в cache/karaoke/new/out, в эфир его кладёт new_publish.py.
"""
import ctypes, json, math, pathlib, re, sys, unicodedata
import numpy as np
from rapidfuzz.fuzz import ratio

from new_listen import lang

ROOT = pathlib.Path(__file__).resolve().parents[2]
W = ROOT / "cache/karaoke/new"
(W / "out").mkdir(exist_ok=True)
ALPHA = "____aienoutsrmkldghybpwcvjzf'qx"
RU = str.maketrans(dict(zip(
    "абвгдеёжзийклмнопрстуфхцчшщъыьэюяіўє",
    "a b v g d e yo zh z i y k l m n o p r s t u f kh ts ch sh shch _ y _ e yu ya i u e".split(),
)))
LIB = ctypes.CDLL(str(W / "path.so"))
LIB.align_lines.restype = ctypes.c_float
HEAD = r"(?i)^[ (\[]*(припев|куплет|проигрыш|бридж|музыка|слова|автор|исполнител|текст|перевод|chorus|verse|intro|outro|instrumental|music|lyrics|bridge|solo|refrain|strophe|written by|composer)\b.{0,60}$"

read = lambda p: json.loads(p.read_text())
roman = lambda x: re.sub("[^a-z]", "", unicodedata.normalize("NFKD", x.lower().translate(RU).replace("ß", "ss")))
norm = lambda x: re.sub(r"[^\w]", "", x.lower().translate(str.maketrans("ёіўєэ", "еиуее")))


def save(p, x):
    t = p.with_name("." + p.name + ".tmp")
    t.write_text(json.dumps(x, ensure_ascii=False, indent=1))
    t.replace(p)


def tidy(x):
    x = re.sub(r"\[.*?\]|<.*?>|\{.*?\}|[♪♫♬*_]|^\s*[-–—•]+\s*", " ", x)
    x = re.sub(r"\(?\s*[xхXХ]\s*\d+\s*\)?\s*$|\(\s*\d+\s*(раза?|times?)\s*\)", "", x)
    return re.sub(r"\s+", " ", x).strip(" ,;")


def rows_of(c):
    out = []
    if c.get("syncedLyrics"):
        for line in c["syncedLyrics"].splitlines():
            stamps = re.findall(r"\[(\d+):(\d+(?:[.:]\d+)?)\]", line)
            x = tidy(re.sub(r"\[\d+:\d+(?:[.:]\d+)?\]", "", line))
            out += [(60 * int(a) + float(b.replace(":", ".")), x) for a, b in stamps]
        out.sort(key=lambda r: r[0])
    else:
        out = [(None, tidy(x)) for x in (c.get("plainLyrics") or "").splitlines()]
    return [(t, x) for t, x in out if roman(x) and not re.match(HEAD, x)]


def follow(rows, words):
    """Лучший путь распознанных слов по тексту. Возвращает очки и пары (слово, строка, место в строке)."""
    toks, line, at = [], [], []
    for i, (_, x) in enumerate(rows):
        for k, w in enumerate(filter(None, map(norm, x.split()))):
            toks.append(w), line.append(i), at.append(k)
    m, n = len(toks), len(words)
    if not m or not n:
        return 0, []
    heard = [norm(w[2]) for w in words]
    memo = {}

    def sim(w):
        if w not in memo:
            r = np.array([ratio(w, t) if min(len(w), len(t)) > 2 else 100 * (w == t) for t in toks], "f")
            size = np.clip([min(len(w), len(t)) for t in toks], 1, 6) / 5 + 0.35
            memo[w] = np.where(r >= 72, size * r / 100, -0.55)
        return memo[w]

    begin = np.where(np.array(at) == 0, 0, np.where(np.array(at) == 1, -0.4, -9))
    drop = 0.3
    ramp = drop * np.arange(m)
    S = np.full(m, -9.0)
    B = np.zeros((n, m), dtype=np.int32)
    free = 0.0  # ещё не в тексте
    H = np.zeros((n, m), dtype=bool)
    for i, w in enumerate(heard):
        e = sim(w) if w else np.full(m, -0.3)
        top = int(S.argmax())
        gap = words[i][0] - words[i - 1][1] if i else 9
        jump = 2.6 if gap > 1 else 3.6
        best, src = S - 0.4, np.arange(m)
        hit = np.zeros(m, bool)
        a = np.r_[-9e9, S[:-1]]
        # Пропущенные слова текста внутри шага
        run = np.maximum.accumulate(a + ramp)
        who = np.arange(m) - 1
        better = np.r_[True, (a + ramp)[1:] > run[:-1]]
        who = np.where(better, who, -1)
        who = np.maximum.accumulate(np.where(better, np.arange(m), 0)) - 1
        step = run - ramp + e
        k = step > best
        best, src, hit = np.where(k, step, best), np.where(k, who, src), hit | k
        leap = max(S[top] - jump, free) + begin + e
        k = leap > best
        best = np.where(k, leap, best)
        src = np.where(k, top if S[top] - jump > free else -1, src)
        hit = np.where(k, True, hit)
        H[i], B[i], S = hit & (e > 0), src, best
    j = int(S.argmax())
    score, path = float(S[j]), []
    for i in range(n - 1, -1, -1):
        if j < 0:
            break
        if H[i, j]:
            path.append((i, line[j], at[j], j))
        j = int(B[i, j])
    return score, path[::-1]


def passes(path):
    """Режет путь на строки в порядке пения: [строка, {место в строке: слово}]."""
    out, last = [], None
    for i, l, k, j in path:
        if last is None or l != out[-1][0] or j <= last:
            out.append([l, {}])
        out[-1][1][k] = i
        last = j
    return out


def logits(video):
    z = np.load(W / f"{video}.ctc.npy").astype("f")
    z -= z.max(1, keepdims=True)
    return np.ascontiguousarray(z - np.log(np.exp(z).sum(1, keepdims=True)))


def force(items, z):
    """items: [(текст, раньше нельзя, позже нельзя)] -> [(начало, конец, уверенность, секунды букв)]"""
    labels, first, lo, hi, spans = [], [], [], [], []
    for x, a, b in items:
        r = roman(x)
        spans.append((len(labels), len(labels) + len(r)))
        labels += [ALPHA.index(c) for c in r]
        first += [1] + [0] * (len(r) - 1)
        lo += [int(a * 50)] * len(r)
        hi += [int(b * 50)] * len(r)
    A = lambda v: np.array(v, dtype="i")
    labels, first, lo, hi = A(labels), A(first), A(lo), A(hi)
    times = np.zeros(len(labels), dtype="i")
    P = lambda a: ctypes.c_void_p(a.ctypes.data)
    s = LIB.align_lines(len(z), len(labels), P(z), P(labels), P(first), P(lo), P(hi), ctypes.c_float(-0.02), P(times))
    if s < -1e29:
        return None
    out = []
    for a, b in spans:
        t = times[a:b]
        p = np.exp(np.maximum(z[t, labels[a:b]], -9))
        out.append((t[0] / 50, t[-1] / 50, float(p.mean()), t / 50))
    return out


def level(video):
    y = np.load(W / f"{video}.voice.npy", mmap_mode="r")
    y = y[: len(y) // 800 * 800].astype("f").reshape(-1, 800)
    db = 20 * np.log10(np.std(y, axis=1) + 1e-8)
    return db, max(-50, float(np.percentile(db, 85)) - 20)


# Так Whisper «слышит» тишину
ghost = lambda x: bool(re.search(r"(?i)субтитр|dimatorzok|торзок|симон|редактор|корректор|amara|продолжение|следует", x))


def sources(video):
    """Слова трёх независимых распознаваний: Whisper по голосу, Whisper по клипу, GigaAM."""
    out = {}
    for name in ("words", "mix", "giga"):
        f = W / f"{video}.{name}.json"
        if f.exists():
            got = [[*w[:4], name] for w in read(f) if norm(w[2]) and not ghost(w[2])]
            # Больше восьми слов в секунду не поют: распознавание зациклилось
            busy = np.array([w[0] for w in got])
            out[name] = [w for w in got if np.sum(np.abs(busy - w[0]) < 0.5) <= 8]
    return out


weigh = lambda words: sum(min(6, len(norm(w[2]))) / 5 + 0.35 for w in words) or 1


def fuse(rows, src):
    """Самое полное распознавание, а его пробелы закрыты словами остальных."""
    paths = {k: follow(rows, w) for k, w in src.items()}
    order = sorted(src, key=lambda k: -len(paths[k][1]))
    words = [src[order[0]][i] for i, *_ in paths[order[0]][1]]
    for k in order[1:]:
        busy = np.array([w[0] for w in words] or [-99.0])
        words += [w for w in (src[k][i] for i, *_ in paths[k][1]) if np.abs(busy - w[0]).min() > 0.8]
        words.sort(key=lambda w: w[0])
    return words


def choose(cands, src, d):
    best = None
    seen = {}
    for c in cands:
        rows = rows_of(c)
        key = "".join(roman(x) for _, x in rows)
        if len(rows) < 3 or (key, bool(c.get("syncedLyrics"))) in seen:
            continue
        seen[key, bool(c.get("syncedLyrics"))] = 1
        fits = [follow(rows, w)[0] / weigh(w) for w in src.values() if len(w) > 5] or [0]
        fit = max(fits)
        value = (fit + float(np.mean(fits))) / 2 + (0.05 if c.get("syncedLyrics") else 0) - 0.0004 * min(60, abs((c.get("duration") or d) - d))
        longish = np.mean([len(x) > 60 for _, x in rows])
        value -= 0.1 * longish + (0.05 if not re.search(r"[A-ZА-Я]", " ".join(x for _, x in rows)) else 0)
        if best is None or value > best[0]:
            best = value, fit, rows, c
    return best


def build(s, manual=None, other=None):
    """manual: свои строки [[время или null, текст]] вместо найденных."""
    v = s["video"]
    src = sources(v)
    z = logits(v)
    d = len(z) / 50
    cands = [dict(id=0, syncedLyrics=None, plainLyrics=None, rows=manual)] if manual else read(W / "lrc" / f"{v}.json")
    if manual:
        rows = [tuple(r) for r in manual]
        fit, c = max(follow(rows, w)[0] / weigh(w) for w in src.values() if w), dict(id=0)
    else:
        got = choose(cands, src, d)
        if not got:
            return dict(song=s["song"], video=v, fit=0, why="нет текста", lines=[])
        _, fit, rows, c = got
    if other:
        rows = rows + [(None if t is None else t + 9000, x) for t, x in other]
    words = fuse(rows, src)
    path = follow(rows, words)[1]
    sung = passes(path)
    count = lambda i: max(1, len(rows[i][1].split()))
    # Случайный прыжок ради одного-двух слов
    def solid(k):
        l, hit = sung[k]
        near = any(0 <= q < len(sung) and abs(sung[q][0] - l) <= 2 and sung[q][0] != l for q in (k - 1, k + 1))
        return len(hit) >= min(3, count(l)) or len(hit) >= 0.5 * count(l) or near and len(hit) / count(l) >= 0.25
    sung = [x for k, x in enumerate(sung) if solid(k)]
    if not sung:
        return dict(song=s["song"], video=v, fit=round(fit, 3), why="текст не совпал", lines=[])
    dens = 0.075  # секунд на букву в среднем
    plan = []  # [строка, примерное начало, начало по слову или None, слышно слов]
    for l, hit in sung:
        k = min(hit)
        w = words[hit[k]]
        ahead = len(roman(" ".join(rows[l][1].split()[:k]))) * dens
        plan.append(dict(l=l, at=w[0] - ahead, word=w[0] if k == 0 else None, near=w[0], src=w[4], k=k, n=len(hit) / count(l),
                         end=words[hit[max(hit)]][1], last=max(hit) >= count(l) - 1))
    # Строки, которые распознавание пропустило: ставим по времени из текста, если им есть место
    synced = rows[0][0] is not None
    if synced and len(plan) > 6:
        # Одинокая первая строка задолго до остальных: слово из заставки, а не пение
        m0, m1, m2 = (p["at"] - rows[p["l"]][0] for p in plan[:3])
        if abs(m1 - m2) < 2 and m1 - m0 > 6 and plan[1]["at"] - plan[0]["at"] > 14 and plan[1]["l"] - plan[0]["l"] < 3:
            plan.pop(0)
    moves = np.array([p["at"] - rows[p["l"]][0] for p in plan]) if synced else np.zeros(1)
    steady = len(plan) > 7 and float(np.mean(np.abs(moves - np.median(moves)) < 0.8)) > 0.8
    def fill(a, b):
        """Кандидаты между соседями a и b (индексы plan или None у краёв)."""
        lo = plan[a]["l"] + 1 if a is not None else 0
        hi = plan[b]["l"] if b is not None else len(rows)
        if lo >= hi or not synced:
            return [] if synced or a is None or b is None or hi - lo > 3 else [
                dict(l=l, at=None, word=None, n=0, a=a, b=b) for l in range(lo, hi)]
        t0 = plan[a]["at"] - rows[plan[a]["l"]][0] if a is not None else None
        t1 = plan[b]["at"] - rows[plan[b]["l"]][0] if b is not None else None
        out = []
        for l in range(lo, hi):
            # Монтаж мог случиться внутри пропуска: строку держит тот сосед, с кем она влезает
            opts = [t for t in (t0, t1) if t is not None]
            if len(opts) == 2 and abs(t0 - t1) <= 2.5:
                f = (l - lo + 1) / (hi - lo + 1)
                opts = [t0 * (1 - f) + t1 * f]
            for t in opts:
                at = rows[l][0] + t
                early = plan[a]["at"] + 0.7 if a is not None else 0
                late = plan[b]["at"] - 0.7 if b is not None else d - 1
                if early <= at <= late:
                    # Соседи с двух сторон согласны, где эта строка: хватит того, что там поют
                    sure = steady if len(opts) == 1 and None in (t0, t1) else abs((t0 or 0) - (t1 or 0)) < 0.8
                    out.append(dict(l=l, at=at, word=None, n=0, sure=sure))
                    break
        out.sort(key=lambda q: q["at"])
        return [q for k, q in enumerate(out) if not k or q["l"] > out[k - 1]["l"]]
    full = []
    if s.get("timeline"):
        # Клип целиком совпадает с записью, но слова почти не распознаются: верим разметке текста
        by = {}
        for p, m in zip(plan, moves):
            if not isinstance(s["timeline"], list) and abs(m - np.median(moves)) < 0.8:
                by.setdefault(p["l"], p)
        parts = s["timeline"] if isinstance(s["timeline"], list) else [[0, len(rows), float(np.median(moves))]]
        found = plan
        plan = [dict(by.get(l) or dict(l=l, word=None, n=0), at=rows[l][0] + x, sure=True, tight=True)
                for a, b, x in parts for l in range(a, min(b + 1, len(rows))) if 0 <= rows[l][0] + x < d - 1]
        plan.sort(key=lambda p: p["at"])
        # Дальше размеченного куска остаётся то, что нашлось по словам
        plan += [p for p in found if p["at"] > plan[-1]["at"] + 1.5]
    for k in range(0 if not s.get("timeline") else len(plan), len(plan) + 1):
        a, b = k - 1 if k else None, k if k < len(plan) else None
        if a is None or b is None or plan[b]["l"] > plan[a]["l"] + 1:
            extra = fill(a, b)
            for q, e in enumerate(extra):
                if e["at"] is None:
                    x, y = plan[a]["end"], plan[b]["at"]
                    e["at"] = x + (y - x) * (q + 0.3) / len(extra) if y - x > 0.8 * len(extra) else None
            full += [e for e in extra if e["at"] is not None] if not s.get("timeline") else plan
        if b is not None and not s.get("timeline"):
            full.append(plan[b])
    # CTC в окне вокруг примерного места
    def place(full, wide):
        items = []
        for k, p in enumerate(full):
            x = rows[p["l"]][1]
            size = len(roman(x)) * 0.03 + 0.3
            slack = 0.8 if p.get("tight") else (0.9 if p["word"] is not None else 1.8) + wide
            a = max(0, p["at"] - slack)
            if k:
                a = max(a, full[k - 1]["at"] + 0.2)
            nxt = full[k + 1]["at"] + 0.9 + wide if k + 1 < len(full) else d
            b = min(d, max(nxt, a + size + slack), p["at"] + max(12, 0.35 * len(x)))
            items.append((x, a, b))
        return force(items, z)
    while not s.get("timeline"):
        # Распознавание зациклилось: столько строк в этом месте не спеть
        tight = [k for k in range(len(full) - 1) if full[k + 1]["at"] - full[k]["at"] < max(0.3, 0.025 * len(roman(rows[full[k]["l"]][1])))]
        if not tight:
            break
        full.pop(min({q for k in tight for q in (k, k + 1)}, key=lambda k: (full[k]["n"], k)))
    got = place(full, 0) or place(full, 1.5) or place(full, 5)
    if got is None:
        return dict(song=s["song"], video=v, fit=round(fit, 3), why="строки не помещаются", lines=[])
    db, floor = level(v)
    loud = lambda a, b: float(np.percentile(np.r_[db[int(max(0, a) * 20) : int(b * 20) + 1], -99], 75)) > floor
    keep = [k for k, (p, g) in enumerate(zip(full, got))
            if p["n"] > 0 or p.get("tight") and loud(g[0], g[1]) or g[2] >= (0.12 if p.get("sure") else 0.42) and loud(g[0], g[1]) and g[1] - g[0] < max(9, 0.3 * len(rows[p["l"]][1]))]
    if len(keep) < len(full):
        full = [full[k] for k in keep]
        got = place(full, 0) or place(full, 1.5) or place(full, 5)
    # Повторы, которых набралось больше, чем можно спеть: убираем самые слабые
    for _ in range(80):
        at = [p["word"] if p["word"] is not None and g[2] < 0.3 else g[0] for p, g in zip(full, got)]
        tight = [k for k in range(len(full) - 1) if at[k + 1] - at[k] < max(0.45, 0.042 * len(roman(rows[full[k]["l"]][1])))]
        if not tight or s.get("timeline"):
            break
        pick = {q for k in tight for q in (k, k + 1)}
        full.pop(min(pick, key=lambda k: (full[k]["n"] + got[k][2], k)))
        got = place(full, 0) or place(full, 1.5) or place(full, 5)
        if got is None or not full:
            return dict(song=s["song"], video=v, fit=round(fit, 3), why="строки не помещаются", lines=[])
    out = []
    shift = [g[0] - rows[p["l"]][0] for p, g in zip(full, got)] if synced else None
    # Whisper ставит начало слова раньше, чем оно звучит: меряем это по уверенным строкам
    early = {}
    for name in src:
        gap = [g[0] - p["word"] for p, g in zip(full, got) if p["word"] is not None and p["src"] == name and g[2] > 0.35]
        gap = [q for q in gap if abs(q) < 1.2]
        early[name] = float(np.median(gap)) if len(gap) > 2 else 0 if name == "giga" else 0.25
    for k, (p, g) in enumerate(zip(full, got)):
        x = rows[p["l"]][1]
        a, conf = max(0, g[0] - 0.06), g[2]
        asr = p["word"] + early[p["src"]] if p["word"] is not None else None
        way = "ctc"
        # Первая буква убежала от остальных: берём место, где строка пошла подряд
        t = g[3]
        for q in range(1, min(4, len(t))):
            if t[q] - t[q - 1] > 1.6 and q < len(t) - 1:
                a = max(0, t[q] - 0.08 * q - 0.06)
        if asr is not None and abs(a - asr) > 0.6:
            local = None
            if synced:
                near = [shift[q] for q in range(max(0, k - 3), min(len(full), k + 4)) if q != k]
                local = rows[p["l"]][0] + float(np.median(near)) if near else None
            if conf < 0.35 or conf < 0.6 and local is not None and abs(asr - local) + 0.3 < abs(a - local):
                a, way = max(0, asr - 0.03), "asr"
        elif asr is None and conf < 0.3 and p["n"] > 0:
            a, way = max(0, p["at"]), "guess"
        out.append(dict(l=p["l"], text=x, a=a, b=g[1] + 0.3, asr=asr, near=p.get("near"), conf=round(conf, 2), n=round(p["n"], 2),
                        way=way, letters=[float(q) for q in t]))
    # Соседи согласны, а строка выбилась и на звук не похожа: ставим её по соседям
    if synced:
        move = [q["a"] - rows[q["l"]][0] for q in out]
        for k in range(1, len(out) - 1):
            a, q, b = out[k - 1 : k + 2]
            mid = (move[k - 1] + move[k + 1]) / 2
            if a["l"] < q["l"] < b["l"] and abs(move[k - 1] - move[k + 1]) < 0.7 and abs(move[k] - mid) > 0.9 and q["conf"] < 0.35:
                at = rows[q["l"]][0] + mid
                if a["a"] + 0.6 < at < b["a"] - 0.6 and loud(at, at + 1.5):
                    q["letters"] = [t + at - q["a"] for t in q["letters"]]
                    q["b"], q["a"], q["way"] = q["b"] + at - q["a"], at, "near"
    return dict(song=s["song"], video=v, fit=round(fit, 3), id=c["id"], synced=synced, duration=c.get("duration"), d=d,
                total=len(rows), rows=out)


def better(s, r):
    """В клипе другая версия: недостающие куски берём из второго варианта текста."""
    seen, best = {"".join(roman(q["text"]) for q in r["rows"])}, r
    value = lambda q: q["cover"] + 0.5 * q["hit"] - 0.02 * len(q["weak"]) / max(1, len(q["rows"]))
    for c in read(W / "lrc" / f"{s['video']}.json"):
        other = rows_of(c)
        key = "".join(roman(x) for _, x in other)[:400]
        if len(other) < 3 or key in seen or len(seen) > 9 or bool(c.get("syncedLyrics")) != r["synced"]:
            continue
        seen.add(key)
        q = build(s, None, other)
        if q.get("rows") and value(measure(q)) > value(best) + 0.03:
            q["id"], best = f"{q['id']} + {c['id']}", q
    return best


def heard(v, name, a, b, need=0.85):
    """Строки из распознанного: берём только те, что другое распознавание услышало так же."""
    src, lines = sources(v), []
    for w in src[name]:
        if not a <= w[0] <= b:
            continue
        x = w[2]
        if lines and x.startswith("-"):
            lines[-1][2] += x
        elif (not lines or w[0] - lines[-1][1] > 0.7 or len(lines[-1][2]) + len(x) > 42
              or len(lines[-1][2]) > 12 and (x[:1].isupper() and not re.match(r"I\b", x) or lines[-1][2][-1] in ".!?")):
            lines.append([w[0], w[1], x])
        else:
            lines[-1][2] += " " + x
        lines[-1][1] = w[1]
    flat = lambda x: "".join(norm(q) for q in x.split())
    out = []
    for s0, e0, x in lines:
        best = 0
        for k, words in src.items():
            if k == name:
                continue
            near = [q for q in words if s0 - 1.5 <= q[0] <= e0 + 1.2]
            for i in range(len(near)):
                for j in range(i + 1, len(near) + 1):
                    best = max(best, ratio(flat(x), "".join(norm(q[2]) for q in near[i:j])))
        if len(flat(x)) > 3:
            out.append([s0, e0, x.strip(" ,.;-"), best / 100 >= need, round(best)])
    return out


def patch(s, r, ops):
    """Правки по номерам: base = false: свои строки не нужны вовсе, drop = секунды начала лишних строк, heard = [[распознавание, с, по, порог]]."""
    v = s["video"]
    z = logits(v)
    rows = [q for q in r.get("rows", []) if ops.get("base", True) and all(abs(q["a"] - t) > 0.4 for t in ops.get("drop", []))]
    for name, a, b, *need in ops.get("heard", []):
        add = [q for q in heard(v, name, a, b, *need) if q[3]]
        for s0, e0, x, _, best in add:
            x = x[:1].upper() + x[1:]
            g = force([(x, max(0, s0 - 0.8), min(len(z) / 50, e0 + 1.5))], z)
            if not g:
                continue
            g = g[0]
            at = max(0, g[0] - 0.06) if g[2] > 0.2 and abs(g[0] - s0) < 0.8 else s0 + (0 if name == "giga" else 0.25)
            rows.append(dict(l=-1, text=x, a=at, b=g[1] + 0.3, asr=s0, near=s0, conf=round(g[2], 2), n=best / 100, way="heard", letters=[float(t) for t in g[3]]))
    rows.sort(key=lambda q: q["a"])
    r.update(rows=rows, id=r.get("id", 0) if any(q["l"] >= 0 for q in rows) else 0, d=len(z) / 50, total=r.get("total"))
    r.pop("why", None)
    return r


def wrap(x):
    while len(x) > 45:
        j = min((k for k in range(1, 46) if x[k] == " "), key=lambda k: abs(k - min(len(x) / 2, 36)), default=45)
        yield x[:j].strip()
        x = x[j:].strip()
    if x:
        yield x


def finish(r):
    """Строки для экрана: не длиннее 45 букв, без наложений, не короче 0,6 с."""
    ends = np.array(sorted(w[1] for w in sources(r["video"]).get("words", [])))
    lines, d = [], math.floor(r["d"] * 100) / 100
    parts = []
    for q in r["rows"]:
        done = 0
        for k, x in enumerate(wrap(q["text"])):
            n = len(roman(x))
            t = q["letters"]
            a = q["a"] if not k else max(parts[-1][0] + 0.6, t[min(done, len(t) - 1)] - 0.06)
            done += n
            b = t[min(max(done - 1, 0), len(t) - 1)] + 0.35
            parts.append([a, b, x, k == 0])
    parts.sort(key=lambda p: p[0])
    for k, (a, b, x, _) in enumerate(parts):
        nxt = parts[k + 1][0] if k + 1 < len(parts) else d
        if lines and a < lines[-1]["start"] + 0.6:
            prev = lines[-1]
            if len(prev["text"]) + len(x) + 1 <= 45:
                prev["text"] += " " + x
                prev["end"] = round(min(d, max(prev["end"], min(b, nxt), prev["start"] + 0.6)), 2)
                continue
            a = lines[-1]["start"] + 0.6
        tail = [e for e in ends if a < e < nxt + 0.2]
        # Тянут последний слог: держим строку, пока слышно слово
        b = max(b, min(tail[-1], b + 2.5) if tail else 0, a + max(0.9, 0.045 * len(x)))
        b = min(b, nxt, d)
        if nxt - b < 0.5:
            b = nxt
        b = max(b, a + 0.6)
        if b > d:
            continue
        if lines:
            lines[-1]["end"] = min(lines[-1]["end"], round(a, 2))
        lines.append(dict(start=round(a, 2), end=round(b, 2), text=x))
    return [l for l in lines if l["end"] - l["start"] >= 0.55]


def measure(r):
    """hit: доля строк, у чьего начала до 0,5 с распознано их первое слово (или второе на своём месте).
    cover: какую долю уверенно распознанных слов объясняют строки. holes: где поют, а строк нет."""
    src = sources(r["video"])
    ok = []
    for q in r["rows"]:
        w = [x for x in map(norm, q["text"].split()) if x]
        seen = False
        for k in range(min(2, len(w))):
            at = q["a"]
            if k:
                n = len(roman(q["text"].split()[0]))
                at = q["letters"][min(n, len(q["letters"]) - 1)]
            for words in src.values():
                for x in words:
                    if abs(x[0] - at) <= 0.5 and ratio(w[k], norm(x[2])) >= 70:
                        seen = True
        ok.append(seen)
    r["hit"] = round(sum(ok) / max(1, len(ok)), 2)
    for q, s in zip(r["rows"], ok):
        q["ok"] = s
    r["weak"] = [round(q["a"], 1) for q in r["rows"] if not q["ok"] and q["conf"] < 0.5]
    spans = [(q["a"] - 0.7, q["b"] + 0.7) for q in r["rows"]]
    begin, stop = spans[0][0], max(b for _, b in spans)
    holes, inside, total = [], 0, 0
    for name, words in src.items():
        if name == "mix":
            continue
        for w in words:
            if w[1] - w[0] > 2:
                continue
            total += begin <= w[0] <= stop
            if any(a <= w[0] <= b for a, b in spans):
                inside += 1
            elif len(norm(w[2])) > 2:
                holes.append(w[0])
    r["cover"] = round(inside / max(1, total), 2)
    r["holes"] = []
    for t in sorted(holes):
        if r["holes"] and t - r["holes"][-1][1] < 6:
            r["holes"][-1][1:] = [t, r["holes"][-1][2] + 1]
        else:
            r["holes"].append([t, t, 1])
    r["holes"] = [[round(a), round(b), n] for a, b, n in r["holes"] if n >= 5]
    # До первой и после последней строки обычно объявляют артистов
    r["edges"] = [h for h in r["holes"] if h[1] < begin or h[0] > stop]
    r["holes"] = [h for h in r["holes"] if h not in r["edges"]]
    return r


if __name__ == "__main__":
    ask = [a for a in sys.argv[1:] if a != "--all"]  # --all: пересчитать и готовое
    for s in read(W / "list.json"):
        v = s["video"]
        need = [f"{v}.words.json", f"{v}.mix.json", f"lrc/{v}.json"] + ([f"{v}.giga.json"] if lang(s["song"]) in ("ru", "be") else [])
        ready = all((W / f).exists() for f in need)
        if not ready or ask and v not in ask or not ask and "--all" not in sys.argv and (W / "out" / f"{v}.json").exists():
            continue
        # {"id": true} или {"id": [[с какой строки, по какую, сдвиг в секундах], ...]}
        s["timeline"] = (read(W / "timeline.json") if (W / "timeline.json").exists() else {}).get(v)
        man = W / "manual" / f"{v}.json"
        r = build(s, read(man) if man.exists() else None)
        ops = W / "ops" / f"{v}.json"
        if ops.exists():
            r = patch(s, r, read(ops))
        if r.get("rows"):
            measure(r)
            if not ops.exists() and (r["holes"] or r["edges"]) and not man.exists():
                r = better(s, r)
            if not s["timeline"] and not man.exists():
                # Ни одно распознавание не слышит эту строку, и голос на неё не похож
                sure = [q for q in r["rows"] if q["conf"] >= 0.15 or q["n"] >= (0.3 if q["ok"] else 0.5)]
                if len(sure) < len(r["rows"]):
                    r["rows"] = sure
                    measure(r)
            r["lines"] = finish(r)
        save(W / "out" / f"{v}.json", r)
        print(v, "fit", r["fit"], "hit", r.get("hit"), "cover", r.get("cover"), "строк", len(r.get("rows", [])),
              "/", r.get("total"), "слабых", len(r.get("weak", [])), "дыры", r.get("holes"), "края", r.get("edges"), r["song"], r.get("why", ""), flush=True)
