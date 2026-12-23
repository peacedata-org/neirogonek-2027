"""Ищет ролики на YouTube для songs.txt и пишет до трёх вариантов на песню в videos.json.
Запуск: uvx --with yt-dlp python find_videos.py   (уже найденные песни пропускает)"""
import json, math, pathlib, re, urllib.error, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
import yt_dlp

d = pathlib.Path(__file__).parent
out = d / "videos.json"
done = json.loads(out.read_text()) if out.exists() else {}
BAD = r"cover|кавер|karaoke|караоке|remix|ремикс|reaction|реакц|минус|instrumental|live|концерт|concert|\bhour|час\b|slowed|sped|speed up|tutorial|урок|пароди|parody|nightcore|8d|ai |нейросет|разбор|cd ?rip|топ[- ]|mix\b|попурри|lyric|текст|на гитаре|shorts|making.of|битва поколений|rework"
words = lambda s: set(re.findall(r"\w{3,}", s.lower().replace("ё", "е")))

def score(v, artist, title):
    name = f"{v.get('title') or ''} {v.get('channel') or ''}"
    want_t, want_a, have = words(title), words(artist), words(name)
    in_title = len(want_t & words(v.get('title') or '')) / len(want_t) if want_t else 1
    s = -8 * (in_title < 0.6) + math.log10((v.get("view_count") or 0) + 10)
    s += 4 * (len(want_t & have) / len(want_t) if want_t else 1) + 3 * (len(want_a & have) / len(want_a) if want_a else 1)
    if re.search(BAD, name.lower()) and not re.search(BAD, title.lower()): s -= 4
    if re.search(r"official.*video|music video|официальн|клип|\bmv\b|m/v", name.lower()): s += 2
    if re.search(r'feat|\bft\b|\bx\b|&|\+| и ', (v.get('title') or '').lower()) and not re.search(r'feat|&| и ', artist.lower()): s -= 3
    if not 90 <= (v.get("duration") or 0) <= 480: s -= 6
    return s

def embeddable(i):
    q = urllib.parse.urlencode({"format": "json", "url": f"https://www.youtube.com/watch?v={i}"})
    try:
        urllib.request.urlopen("https://www.youtube.com/oembed?" + q, timeout=8).read()
        return True
    except urllib.error.HTTPError as e:
        if e.code in (401, 403, 404): return False
        raise

def find(line):
    _, artist, title = line.split("|")
    q = f"{'' if artist.startswith('уточнить') else artist} {title} {'клип' if re.search('[а-яё]', title.lower()) else 'official video'}"
    with yt_dlp.YoutubeDL({"quiet": True, "no_warnings": True, "extract_flat": True, "socket_timeout": 10}) as y:
        res = y.extract_info(f"ytsearch8:{q}", download=False)["entries"]
    if artist.startswith("уточнить"): artist = ""
    picks = []
    for v in sorted(res, key=lambda v: -score(v, artist, title)):
        if len(picks) < 3 and embeddable(v["id"]):
            picks.append(dict(id=v["id"], title=v["title"], channel=v.get("channel"), duration=v.get("duration"), views=v.get("view_count"), score=round(score(v, artist, title), 1)))
    return picks

if __name__ == "__main__":
    todo = {}
    for l in (d / "songs.txt").read_text().splitlines():
        if l and l[0] != "#":
            _, a, t = l.split("|")
            if not done.get(f"{a} — {t}"): todo[f"{a} — {t}"] = l
    with ThreadPoolExecutor(8) as ex:
        fs = {ex.submit(find, l): k for k, l in todo.items()}
        for n, f in enumerate(as_completed(fs), 1):
            try: done[fs[f]] = f.result()
            except Exception as e: print("ОШИБКА", fs[f], str(e)[:120], flush=True)
            if n % 20 == 0: out.write_text(json.dumps(done, ensure_ascii=False, indent=1)); print(n, flush=True)
    out.write_text(json.dumps(done, ensure_ascii=False, indent=1))
    print("нет ролика:", [k for k in todo if not done.get(k)])
