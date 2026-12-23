"""Ищет тексты с таймингами на lrclib.net и складывает в data/lyrics (не в git)."""
import json, pathlib, re, sys, time, urllib.error, urllib.parse, urllib.request
D = pathlib.Path(__file__).resolve().parent
OUT = D.parents[1] / "data/lyrics.json"
norm = lambda s: re.sub(r"[^\w]+", " ", s.lower().replace("ё", "е")).strip()

def find(line):
    _, artist, title = line.split("|"); key = f"{artist} — {title}"
    a = "" if artist.startswith("уточнить") else re.split(r" и | & | feat\.? ", artist)[0]
    q = urllib.parse.urlencode({"track_name": re.sub(r"\(.*?\)", "", title).strip(), **({"artist_name": a} if a else {})})
    r = urllib.request.Request("https://lrclib.net/api/search?" + q, headers={"User-Agent": "playlist-tool/1.0"})
    try: res = json.load(urllib.request.urlopen(r, timeout=12))
    except urllib.error.HTTPError as e:
        if e.code == 429: sys.exit(f"Сервис просит подождать {e.headers.get('Retry-After') or 'немного'} (с), запустите позже")
        return key, None, str(e)
    except Exception as e: return key, None, str(e)[:80]
    res = [x for x in res if not x.get("instrumental") and (norm(title)[:12] in norm(x["trackName"]) or norm(x["trackName"]) in norm(title))]
    res.sort(key=lambda x: (not x.get("syncedLyrics"), not x.get("plainLyrics")))
    return key, [dict(id=x["id"], artist=x["artistName"], title=x["trackName"], duration=x["duration"], synced=x.get("syncedLyrics"), plain=x.get("plainLyrics")) for x in res[:6]], None

if __name__ == "__main__":
    old = json.loads(OUT.read_text()) if OUT.exists() else {}
    lines = [l for l in (D / "songs.txt").read_text().splitlines() if l and l[0] != "#"]
    lines = [l for l in lines if not old.get("{1} — {2}".format(*l.split("|")))]
    OUT.parent.mkdir(exist_ok=True)
    for l in lines:  # по одному запросу, чтобы не нагружать бесплатный сервис
        k, v, e = find(l)
        if e: print("ошибка", k, e)
        else: old[k] = v; OUT.write_text(json.dumps(old, ensure_ascii=False, indent=1))
        time.sleep(.4)
    s = [k for k, v in old.items() if any(x["synced"] for x in v)]; p = [k for k, v in old.items() if v and k not in s and any(x["plain"] for x in v)]
    print("с таймингами", len(s), "| только текст", len(p), "| нет:", [k for k in old if k not in s and k not in p]); print("только текст:", p)
