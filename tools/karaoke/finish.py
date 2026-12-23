from recheck import *
from attacks import envelope, nearest, release


def wrap(x):
    while len(x) > 45:
        j = min(
            (k for k in range(1, 46) if x[k] == " "),
            key=lambda k: abs(k - min(len(x) / 2, 36)),
            default=45,
        )
        yield x[:j].strip()
        x = x[j:].strip()
    if x:
        yield x


def finish(s, v, detail):
    q, rows, edits = prepare(s, v)
    peaks, level, ref_level = envelope(v)
    ref_path = folder / (v + ".ref")
    spectral = read(ref_path) if ref_path.exists() else {}
    bounds = read(cache / (v + ".json"))["duration"]
    dur = math.floor(bounds * 100) / 100
    quiet = read(cache / "silence.json").get(v, [])
    if quiet and quiet[-1] > bounds - 5:
        dur = min(dur, math.floor(quiet[-2] * 100) / 100)
    fixed = edits.get("at", {})
    added = {j for j, t, k in edits.get("add", [])}
    anchors = {
        k: d["a"] - d["t"]
        for k, d in enumerate(detail)
        if d["good"] and abs(d["a"] - d["t"]) < 8
    }
    times = []
    risks = []
    for k, d in enumerate(detail):
        i, t, x = d["i"], d["t"], d["x"]
        nearby = [value for j, value in anchors.items() if abs(j - k) <= 3 and j != k]
        pred = t + (np.median(nearby) if len(nearby) >= 2 else 0)
        a = d["a"]
        # A high-confidence repeat may describe a later instance of the same line.
        other_repeat = abs(a - t) > 2 and any(
            e["x"] == x and abs(e["t"] - a) < abs(a - t) - 1 for e in detail
        )
        reliable = d["good"] or (
            d["audible"] and d["r"] >= 0.68 and abs(a - pred) < 1.2
        )
        if str(i) in fixed:
            at = fixed[str(i)]
        elif i in added or other_repeat:
            at = t
        elif reliable and (abs(a - pred) < 2 or d["strong"] or d["sim"] >= 58):
            at = a
        elif d["delta"] is not None and d["delta"] <= 0.5:
            at = a
        elif abs(pred - t) <= 1.6:
            at = pred
        else:
            at = t
        if not d["good"] and str(i) not in fixed and i not in added:
            risks.append((d["sim"], at, "слабое совпадение слов с вокалом"))
        times.append(round(float(max(0, at)), 2))
    # Keep stable anchors when an uncertain onset crosses its neighbour.
    for _ in range(3):
        for j in range(len(times) - 1):
            if times[j + 1] - times[j] < 0.6:
                for k in (j, j + 1):
                    d = detail[k]
                    if (
                        str(d["i"]) not in fixed
                        and d["i"] not in added
                        and not d["strong"]
                    ):
                        times[k] = d["t"]
    lines = []
    evidence = []
    skips = []
    for j, (d, start) in enumerate(zip(detail, times)):
        x = d["x"]
        i = d["i"]
        nxt = next((t for t in times[j + 1 :] if t > start), dur)
        if lines and start < lines[-1]["start"] + 0.6:
            prev = lines[-1]
            if len(prev["text"]) + len(x) + 1 <= 45 and abs(prev["start"] - start) < 1:
                prev["text"] += " " + x
                prev["end"] = round(min(nxt, dur, max(prev["end"], start + 1.1)), 2)
                continue
            start = round(prev["start"] + 0.61, 2)
        if start >= dur - 0.6:
            skips.append(start)
            continue
        if lines:
            lines[-1]["end"] = min(lines[-1]["end"], start)
        limit = min(nxt, dur, start + min(8, max(2.2, len(x) * 0.18)))
        if abs(start - d["a"]) < 0.65 and d["b"] >= start + 0.4 and d["r"] >= 0.78:
            limit = min(limit, d["b"] + 0.46)
        if str(i) in edits.get("limits", {}):
            limit = min(limit, edits["limits"][str(i)])
        limit = release(start, limit, level, ref_level)
        if str(i) in edits.get("ends", {}):
            limit = min(nxt, dur, edits["ends"][str(i)])
        parts = list(wrap(x))
        end = round(min(dur, max(start + 0.62 * len(parts), limit)), 2)
        if end - start < 0.6 * len(parts):
            skips.append(start)
            continue
        for k, part in enumerate(parts):
            lines.append(
                dict(
                    start=round(start + (end - start) * k / len(parts), 2),
                    end=round(start + (end - start) * (k + 1) / len(parts), 2),
                    text=part,
                )
            )
        if str(i) in spectral:
            evidence.append(
                (j, abs(start - spectral[str(i)]), True, abs(start - spectral[str(i)]))
            )
        elif d["good"]:
            edge = nearest(d["a"], peaks)
            err = (
                abs(start - edge)
                if edge is not None
                else d["delta"]
                if abs(start - d["a"]) < 0.1
                else None
            )
            evidence.append(
                (j, abs(start - d["a"]), d["strong"] or d["sim"] >= 52, err)
            )
    # Check against acoustic attacks, falling back only to matching Whisper words.
    zones = []
    support = []
    for lo, hi in [(0, 0.3), (0.35, 0.65), (0.7, 1)]:
        group = [
            (j, err, strong, delta)
            for j, err, strong, delta in evidence
            if lo * len(rows) <= j < hi * len(rows) and delta is not None
        ]
        ref = [delta for j, err, strong, delta in group]
        zones.append(round(float(np.median(ref)), 2) if ref else None)
        support.append(
            sum(
                strong and err <= 0.5 and val <= 0.5
                for (j, err, strong, delta), val in zip(group, ref)
            )
        )
    marks = (state.get("kar") or {}).get(v, {})
    status = "check"
    if not lines:
        status = "none"
        note = "0:00 — нет подтверждённых строк"
    elif marks.get("w") == "bad":
        note = "0:00 — пользователь отметил проблему со словами"
    elif edits.get("note"):
        note = edits["note"]
    elif skips:
        note = clock(min(skips)) + " — конфликт строк у границы клипа"
    elif (
        min(support) >= 2
        and len(evidence) >= 0.84 * len(rows)
        and all(t is not None and t <= 0.5 for t in zones)
        and all(e <= 0.5 for j, e, strong, dt in evidence)
        and not any(r < 15 for r, t, m in risks)
    ):
        status = "ok"
        note = f"Подтверждено {len(evidence)}/{len(rows)} строк, три участка"
    elif min(support) < 2:
        j = support.index(min(support))
        a = times[int(len(rows) * [0, 0.35, 0.7][j])]
        b = times[min(len(times) - 1, int(len(rows) * [0.3, 0.65, 1][j]))]
        note = f"{clock(a)}–{clock(b)} — недостаточно независимых совпадений"
    elif risks:
        _, t, why = min(risks)
        note = f"{clock(t)} — {why}"
    else:
        j = max(evidence, key=lambda x: max(x[1], x[3] or 0))[0]
        note = f"{clock(times[j])} — расхождение моделей на входе строки"
    q.update(lines=lines, status=status, note=note)
    prev = 0
    for line in lines:
        assert (
            prev <= line["start"]
            and line["end"] <= bounds
            and round(line["end"] - line["start"], 2) >= 0.6
            and 0 < len(line["text"]) <= 45
        ), (s, prev, line)
        prev = line["end"]
    save(media / "karaoke" / (v + ".json"), q)
    save(
        folder / (v + ".result"),
        [s, v, status, q["source"], zones, note, support, len(evidence), len(rows)],
    )
    return status, note


if __name__ == "__main__":
    for i, (s, v) in enumerate(songs.items()):
        if len(sys.argv) > 1 and str(i) not in sys.argv[1:]:
            continue
        det = process(s, v)
        if det:
            print(i, *finish(s, v, det), flush=True)
