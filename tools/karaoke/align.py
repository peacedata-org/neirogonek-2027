from data import *
from rapidfuzz.distance import Levenshtein
import re, numpy as np, math, sys


def norm(x):
    return re.sub(r"[^\w]", "", x.lower().replace("ё", "е"))


def split(x):
    while len(x) > 45:
        j = min(
            (j for j in range(1, 46) if x[j] == " "),
            key=lambda j: abs(j - min(37, len(x) // 2)),
            default=45,
        )
        yield x[:j].strip()
        x = x[j:].strip()
    if x:
        yield x


def parse(c):
    rows = []
    for line in (c["synced"] or "").splitlines():
        m = re.match(r"\[(\d+):(\d+(?:\.\d+)?)\](.*)", line)
        if not m:
            continue
        x = re.sub(r"\[.*?\]|<.*?>|♪|♫", "", m[3]).strip()
        if not norm(x) or re.match(
            r"(?i)^[ (]*(припев|куплет|проигрыш|музыка:|слова:|chorus|verse|intro|outro|instrumental|music:|lyrics:|bridge)\b",
            x,
        ):
            continue
        rows.append((60 * int(m[1]) + float(m[2]), x))
    return sorted(rows)


def match(c, words):
    rows = parse(c)
    a = []
    idx = []
    for t, x in rows:
        idx.append(len(a))
        a.extend(filter(None, map(norm, x.split())))
    b = [norm(w[2]) for w in words]
    pairs = {}
    for op, l, r, u, v in Levenshtein.opcodes(a, b):
        if op == "equal":
            pairs.update(zip(range(l, r), range(u, v)))
    hits = {}
    for i, k in enumerate(idx):
        if k in pairs and pairs.get(k + 1) == pairs[k] + 1:
            w = words[pairs[k]]
            if w[1] - w[0] < 1.3 and w[3] > 0.15:
                hits[i] = w[0]
    score = len(pairs) / max(len(a), len(b), 1) + len(hits) / max(len(rows), 1) * 0.25
    return score, rows, hits, c


def local_matches(rows, words, hits, d, ref):
    from rapidfuzz.fuzz import ratio

    # Look for the first two or more words independently of global edit distance.
    # A repeated phrase can vote for an offset at most once per source line.
    b = [norm(w[2]) for w in words]
    starts = {}
    for k, x in enumerate(b):
        starts.setdefault(x, []).append(k)
    opts = {}
    for i, (t, x) in enumerate(rows):
        a = list(filter(None, map(norm, x.split())))[:5]
        if len(a) < 2:
            continue
        for k in starts.get(a[0], []):
            if words[k][1] - words[k][0] > 1.45 or words[k][3] < 0.2:
                continue
            sim = ratio("".join(a), "".join(b[k : k + len(a)]))
            if sim >= 77 and len("".join(a)) >= 6:
                opts.setdefault(i, []).append(words[k][0] - t)
    if not opts:
        return hits
    votes = sorted({round(dt * 2) / 2 for group in opts.values() for dt in group})

    def support(x):
        return sum(
            any(abs(dt - x) < 1.15 for dt in group) for group in opts.values()
        ) - 0.025 * abs(x)

    best = max(votes, key=support)
    if support(best) < 3:
        return hits
    near = {i: min(group, key=lambda dt: abs(dt - best)) for i, group in opts.items()}
    near = {i: dt for i, dt in near.items() if abs(dt - best) < 1.8}
    updated = hits.copy()
    if len(near) >= max(4, 0.4 * len(hits)) and abs(d - (ref or d)) < 7:
        updated = {i: t for i, t in hits.items() if abs(t - rows[i][0] - best) < 4}
    for i, dt in near.items():
        if i not in updated or abs(updated[i] - rows[i][0] - best) > 3:
            updated[i] = rows[i][0] + dt
    return updated


def align(s, v, a):
    from phones import force, decode, maprows

    d = a["duration"]
    from collections import Counter

    density = Counter(int(w[0]) for w in a["words"])
    words = [
        w for w in a["words"] if density[int(w[0])] < 9 and w[1] > w[0] and norm(w[2])
    ]
    silence = cache / "silence.json"
    quiet = read(silence).get(v, []) if silence.exists() else []
    if quiet and quiet[-1] > d - 5:
        d = min(d, quiet[-2])
    key = next(k for k in songs if "Три белых коня" in k) if v == "eRB45a3gCb4" else s
    f = cache / (v + ".npy")
    candidates = lyrics.get(key, []) if "Гималаи" not in s else []
    choices = [
        match(c, words) for c in candidates if c["synced"] and len(parse(c)) >= 3
    ]
    score, rows, hits, c = max(
        choices,
        key=lambda z: z[0] - 0.00015 * abs((z[3]["duration"] or d) - d),
        default=(0, [], {}, {}),
    )
    if "Feliz Navidad" in s:
        score, rows, hits, c = choices[0]
    if c:
        hits = local_matches(rows, words, hits, d, c["duration"])
    src = "LRCLIB " + str(c["id"]) if c else "—"
    custom = cache / (v + ".manual")
    if custom.exists():
        rows, src = read(custom)
        _, _, hits, _ = match(
            {"synced": "\n".join(f"[00:{t}] {x}" for t, x in rows)}, words
        )
        score = 0.75
    lines = []
    err = "—"
    status = "none"
    note = "Нет подтверждённого текста"
    obs = force(rows, f) if rows and f.exists() else []
    phonetic = maprows(rows, decode(f))[0] if obs else 0
    acoustic = {}
    for j, (r, z) in enumerate(obs):
        if r < 0.52 or len(z) < 3:
            continue
        # Ignore isolated spurious letters before the actual vocal attack.
        for u in range(min(3, len(z) - 2)):
            if z[u][0] <= 3 and z[u + 2][1] - z[u][1] < 1.1:
                acoustic[j] = round(float(z[u][1]) - 0.08 * z[u][0] - 0.05, 2)
                break
    if rows and (
        len(hits) >= 3
        and score > 0.22
        or len(acoustic) > 0.42 * len(rows)
        and (score > 0.13 or phonetic > 0.43)
    ):
        ts = np.array([t for t, x in rows])
        # On remixes and repeated choruses, forced alignment can use an
        # instrumental break for missing words. Prefer a stable ASR consensus.
        use_word_consensus = not any(
            name in s for name in ("Хоралов", "ДДТ", "Macarena", "Alizée", "Aerosmith")
        )
        if (
            len(hits) >= 3
            and phonetic < 0.55
            and not custom.exists()
            and use_word_consensus
        ):
            shifts = np.array([t - ts[i] for i, t in hits.items()])
            center = max(shifts, key=lambda x: sum(abs(shifts - x) < 1.25))
            if sum(abs(shifts - center) < 1.25) >= max(3, len(hits) * 0.43):
                acoustic = {
                    i: t for i, t in acoustic.items() if abs(t - ts[i] - center) < 1.5
                }
                if abs((c["duration"] or d) - d) < 10:
                    hits = {
                        i: t for i, t in hits.items() if abs(t - ts[i] - center) < 4
                    }
        anchors = dict(hits)
        anchors.update(acoustic)
        if phonetic < 0.55 and use_word_consensus and not custom.exists():
            anchors.update(hits)
        ids = np.array(sorted(anchors))
        delta = np.array([anchors[i] - ts[i] for i in ids])

        def offset(i, exclude=False):
            near = np.argsort(abs(ids - i), kind="stable")
            if exclude:
                near = near[1:]
            return np.median(delta[near[: min(5, len(near))]])

        residual = np.array([abs(dt - offset(i, True)) for i, dt in zip(ids, delta)])
        good = residual <= 0.50
        zones = [
            residual[(ids >= lo * len(rows)) & (ids < hi * len(rows))]
            for lo, hi in [(0, 0.3), (0.35, 0.65), (0.7, 1)]
        ]
        err = " / ".join(f"{np.median(z):.2f}" if len(z) else "—" for z in zones)
        status = "check"
        note = (
            f"В пределах 0,5 с: {sum(good)} из {len(ids)} опор, всего строк {len(rows)}"
        )
        times = []
        for i, t in enumerate(ts):
            pred = t + offset(i)
            found = anchors.get(i, pred)
            if i in acoustic and (
                abs(found - pred) < 1.5
                or abs(found - hits.get(i, -20)) < 0.65
                or custom.exists()
                and abs(found - t) < 0.75
            ):
                pred = found
            elif i in hits and abs(hits[i] - pred) < 0.7:
                pred = hits[i]
            if custom.exists() and abs(pred - t) > 1.3:
                pred = t
            times.append(round(float(pred), 2))
        if (
            (score > 0.74 or phonetic > 0.68)
            and len(ids) >= 0.6 * len(rows)
            and all(len(z) >= 2 and np.median(z) <= 0.35 for z in zones)
            and good.mean() >= 0.9
            and residual.max() <= 1
            and np.ptp(delta) < 1.6
        ):
            status = "ok"
            note = f"Три участка совпали, {len(ids)} опор"
        for i, ((t, x), start) in enumerate(zip(rows, times)):
            end = min(
                d,
                times[i + 1] if i + 1 < len(rows) else d,
                start + min(9, max(4, len(x) / 6)),
            )
            if start < -0.5 or end - start < 0.25 or lines and start < lines[-1]["end"]:
                status = "check"
                note = "Есть строки вне границ или с конфликтом времени"
                continue
            start = max(0, start)
            for part in split(x):
                stop = min(
                    math.floor(d * 100) / 100,
                    round(start + (end - start) * len(part) / len(x), 2),
                )
                if stop > start:
                    lines.append(dict(start=start, end=stop, text=part))
                start = stop
                x = x[len(part) :].strip()
    if status == "check" and "—" in err:
        note += "; не все участки подтверждены"
    if not lines:
        status = "none"
    if "Жанна Фриске" in s and c and "я была" in c["title"].lower():
        status = "check" if lines else "none"
        note = "Выбран другой клип: «Я была»"
    if "Macarena" in s and lines:
        status = "check"
        note = "Выбрана версия Gente de Zona, проверить куплеты"
    if "Black or White" in s and lines:
        status = "check"
        note = "Диалог до песни, несколько вставок и длинный финал"
    if quiet:
        note += f"; тишина с {int(quiet[-2]) // 60}:{int(quiet[-2]) % 60:02d}"
    if key != s:
        note = "В выбранном клипе звучит «Три белых коня»"
        status = "check" if lines else "none"
    if "Новогодняя" in s and custom.exists():
        note = "С 2:49 слова каталога не подтверждены, конец пропущен"
        status = "check"
    elif "Фаина" in s and custom.exists():
        note = "Короткий монтаж: проверить повторы и финал"
        status = "check"
    elif custom.exists() and "Black or White" not in s:
        note = "Текст собран по аудио, проверить слова и повторы"
        status = "check"
    if "Гималаи" in s:
        note = "В LRCLIB другая песня, надёжного текста нет"
    save(
        media / "karaoke" / (v + ".json"),
        dict(song=s, video=v, source=src, status=status, note=note, lines=lines),
    )
    print(
        s,
        status,
        round(score, 2),
        len(hits),
        len(acoustic),
        len(rows),
        err,
        len(lines),
        flush=True,
    )
    return [s, v, status, src, err, note]


if __name__ == "__main__":
    report = []
    for s, v in songs.items():
        f = cache / (v + ".json")
        if f.exists():
            report.append(align(s, v, read(f)))
    save(cache / "report.json", report)
