"""Ищет на lrclib.net варианты текстов для песен без слов (cache/karaoke/new/list.json).

Наружу уходят только исполнитель и название, запросы идут по одному с паузой.
"""
import json, pathlib, re, time, urllib.error, urllib.parse, urllib.request

W = pathlib.Path(__file__).resolve().parents[2] / "cache/karaoke/new"
OUT = W / "lrc"
OUT.mkdir(parents=True, exist_ok=True)


def ask(**q):
    url = "https://lrclib.net/api/search?" + urllib.parse.urlencode(q)
    req = urllib.request.Request(url, headers={"User-Agent": "lyrics-sync/1.0"})
    for k in range(4):
        try:
            res = json.load(urllib.request.urlopen(req, timeout=25))
            time.sleep(1.2)
            return res
        except urllib.error.HTTPError as e:
            wait = int(e.headers.get("Retry-After") or 20 * (k + 1))
        except Exception:
            wait = 5 * (k + 1)
        time.sleep(min(wait, 120))
    return None


ALT = W / "alt.json"  # {"id клипа": [[исполнитель, другое название], ...]}
alt = json.loads(ALT.read_text()) if ALT.exists() else {}
for s in json.loads((W / "list.json").read_text()):
    f = OUT / (s["video"] + ".json")
    if f.exists() and s["video"] not in alt:
        continue
    title = re.sub(r"\(.*?\)", "", s["title"]).strip()
    artist = re.split(r" и | & | feat\.? ", s["artist"])[0]
    found, failed = {}, False
    asks = [dict(track_name=title, artist_name=artist), dict(q=f"{artist} {title}")]
    if "ё" in title + artist:
        asks.append(dict(q=f"{artist} {title}".replace("ё", "е")))
    if s["video"] in alt:
        asks = [dict(q=f"{a} {t}".strip()) for a, t in alt.pop(s["video"])]
        old = json.loads(f.read_text()) if f.exists() else []
        found = {x["id"]: x for x in old}
        ALT.write_text(json.dumps(alt, ensure_ascii=False))
    for q in asks:
        r = ask(**q)
        failed |= r is None
        for x in r or []:
            found[x["id"]] = {k: x.get(k) for k in ("id", "artistName", "trackName", "duration", "syncedLyrics", "plainLyrics")}
    if not any(x["syncedLyrics"] for x in found.values()):
        for x in ask(track_name=title) or []:
            found[x["id"]] = {k: x.get(k) for k in ("id", "artistName", "trackName", "duration", "syncedLyrics", "plainLyrics")}
    if failed and not found:
        print("ошибка", s["song"], flush=True)
        continue
    t = f.with_suffix(".tmp")
    t.write_text(json.dumps(list(found.values()), ensure_ascii=False))
    t.replace(f)
    n = [x for x in found.values() if x["syncedLyrics"]]
    print(len(found), len(n), min((round(abs((x["duration"] or 0) - (s["dur"] or 0))) for x in n), default=None), s["song"], flush=True)
