"""Re-align the saved v1 text against the separated vocal, never against a previous run."""

from data import cache, media, read, save, songs, state, root
from phones import force, decode, roman
from rapidfuzz.fuzz import ratio
from pathlib import Path
from collections import Counter
import numpy as np, re, sys, math

folder = cache / "v2"
old = cache.parent / "karaoke-v1"


def clock(t):
    return f"{int(t) // 60}:{int(t) % 60:02}"


def clean(s):
    return re.sub(r"[^\w]", "", s.casefold().replace("ё", "е"))


def asr_index(words):
    out = {}
    tokens = [clean(w[2]) for w in words]
    for k, (a, b, x, r) in enumerate(words):
        if 0.02 <= b - a <= 1.35 and r >= 0.23:
            out.setdefault(tokens[k], []).append((a, tokens[k : k + 8]))
    return out


def asr_line(x, at, index):
    a = list(filter(None, map(clean, x.split())))[:8]
    if not a:
        return []
    return [
        (t, ratio("".join(a), "".join(b[: len(a)])))
        for t, b in index.get(a[0], [])
        if abs(t - at) < 6 and len(a) > 1
    ]


def cluster(z, n):
    # Remove letters matched across a break, then estimate the initial consonant.
    if not z:
        return [], 0
    runs = [[]]
    for k, t in z:
        if runs[-1] and t - runs[-1][-1][1] > 1.35:
            runs.append([])
        runs[-1].append((k, float(t)))
    z = max(runs, key=len)
    return z, len(z) / max(n, 1)


def times(z):
    if not z:
        return None, None
    return max(0, z[0][1] - 0.06 - min(0.4, z[0][0] * 0.085)), z[-1][1] + 0.28


def prepare(s, v):
    q = read(old / (v + ".json"))
    rows = [(l["start"], l["text"]) for l in q["lines"]]
    if "Гималаи" in s:
        q["source"] = "Lyricshare · Маша Распутина"
        rows = list(
            zip(
                [
                    43.7,
                    49.2,
                    54.8,
                    60,
                    65.6,
                    70.8,
                    76,
                    81.4,
                    91.1,
                    96,
                    100.8,
                    105.5,
                    110,
                    114.4,
                    119,
                    123.6,
                    146.3,
                    151.1,
                    155.8,
                    160.8,
                    165.7,
                    170.4,
                    175,
                    180.3,
                    188.4,
                    193.5,
                    198.3,
                    202.8,
                    207,
                    212,
                    216.6,
                    221,
                    259.9,
                    266.2,
                    270.7,
                    275.4,
                    280,
                    284.5,
                    289,
                    293.7,
                ],
                read(folder / "him.json"),
            )
        )
    patch = folder / (v + ".edit")
    edits = read(patch) if patch.exists() else {}
    rows = [
        (i, t, x) for i, (t, x) in enumerate(rows) if i not in edits.get("drop", [])
    ]
    for i, t, x in edits.get("add", []):
        rows.append((i, t, x))
    rows.sort()
    return (
        q,
        [(i, t, edits.get("replace", {}).get(str(i), x)) for i, t, x in rows],
        edits,
    )


def process(s, v):
    q, rows, edits = prepare(s, v)
    f = folder / (v + ".npy")
    if not f.exists():
        return
    a = read(cache / (v + ".json"))
    duration = math.floor(a["duration"] * 100) / 100
    track = np.load(folder / (v + ".voice.npy"), mmap_mode="r")
    frame = track[: len(track) // 800 * 800].astype("f").reshape(-1, 800)
    level = 20 * np.log10(np.std(frame, axis=1) + 1e-8)
    floor = max(-49, float(np.percentile(level, 85)) - 20)
    index = asr_index(a["words"])
    obs = force([(t, x) for i, t, x in rows], f)
    b, ts = decode(f)
    detail = []
    for (i, t, x), (r, z) in zip(rows, obs):
        z, r = cluster(z, len(roman(x)))
        start, end = times(z)
        if start is None:
            start = t
            end = t + 2
        # Compare an unconstrained acoustic decoding and an independently recognized word sequence.
        sample = b[np.searchsorted(ts, start - 0.16) : np.searchsorted(ts, end + 0.12)]
        sim = ratio(roman(x), sample)
        words = asr_line(x, start, index)
        support = [(abs(u - start), u, conf) for u, conf in words if conf >= 78]
        delta = min(support)[0] if support else None
        power = level[max(0, int(start * 20)) : int(end * 20) + 1]
        audible = len(power) > 0 and np.percentile(power, 75) > floor
        good = bool(
            audible
            and z
            and z[0][0] <= 2
            and r >= 0.58
            and (sim >= 42 or delta is not None and delta < 0.65)
        )
        strong = bool(
            good
            and (
                delta is not None
                and delta <= 0.5
                or sim >= 60
                and z[0][0] == 0
                and r >= 0.78
            )
        )
        detail.append(
            dict(
                i=i,
                t=t,
                x=x,
                a=round(start, 2),
                b=round(end, 2),
                r=round(r, 2),
                sim=round(sim),
                delta=None if delta is None else round(delta, 2),
                good=good,
                strong=strong,
                audible=bool(audible),
            )
        )
    save(folder / (v + ".analysis"), detail)
    return detail


if __name__ == "__main__":
    for i, (s, v) in enumerate(songs.items()):
        if len(sys.argv) > 1 and str(i) not in sys.argv[1:]:
            continue
        l = process(s, v)
        if l:
            print(
                i,
                len(l),
                sum(x["good"] for x in l),
                sum(x["strong"] for x in l),
                sum(abs(x["a"] - x["t"]) > 2 for x in l),
                s,
            )
