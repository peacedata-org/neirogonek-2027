"""Ищет ролики на YouTube для songs.txt и пишет до трёх вариантов на песню в videos.json.
Запуск: uvx --with yt-dlp python find_videos.py   (уже найденные песни пропускает)
Запросы идут по одному с паузами: от частых YouTube просит вход."""
import json, math, os, pathlib, random, re, sys, time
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
    if re.search(r"\baudio\b|аудио|- topic|visuali[sz]er|full album|альбом", name.lower()): s -= 5  # обычно неподвижная обложка
    if want_a and want_a <= words(v.get("channel") or ""): s += 1.5
    if not 90 <= (v.get("duration") or 0) <= 480: s -= 6
    return s

def find(line):
    _, artist, title = line.split("|")
    q = f"{'' if artist.startswith('уточнить') else artist} {title} {'клип' if re.search('[а-яё]', title.lower()) else 'official video'}"
    with yt_dlp.YoutubeDL({"quiet": True, "no_warnings": True, "extract_flat": True, "proxy": "", "socket_timeout": 10}) as y:
        res = y.extract_info(f"ytsearch8:{q}", download=False)["entries"]
    if artist.startswith("уточнить"): artist = ""
    picks = []
    for v in sorted(res, key=lambda v: -score(v, artist, title)):
        if len(picks) < 3:
            picks.append(dict(id=v["id"], title=v["title"], channel=v.get("channel"), duration=v.get("duration"), views=v.get("view_count"), score=round(score(v, artist, title), 1)))
    return picks

if __name__ == "__main__":
    todo = {}
    for l in (d / "songs.txt").read_text().splitlines():
        if l and l[0] != "#":
            _, a, t = l.split("|")
            if not done.get(f"{a} — {t}"): todo[f"{a} — {t}"] = l
    def save():
        tmp = out.with_suffix(".tmp")
        tmp.write_text(json.dumps(done, ensure_ascii=False, indent=1)); os.replace(tmp, out)
    for n, (k, l) in enumerate(todo.items(), 1):
        try: done[k] = find(l); save()
        except Exception as e:
            print("ОШИБКА", k, str(e)[:160], flush=True)
            if re.search("not a bot|429|Too Many", str(e)): sys.exit("YouTube просит подождать: повторите позже, найденное сохранено")
        if n % 20 == 0: print(n, "из", len(todo), flush=True)
        time.sleep(random.uniform(4, 7))
    print("нет ролика:", [k for k in todo if not done.get(k)])
