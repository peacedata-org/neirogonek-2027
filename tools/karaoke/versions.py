from data import *
import urllib.request, urllib.parse, time

more = read(extra)
for n, q in [
    ("Macarena", "Gente de Zona Mas Macarena"),
    ("Rhythm of the Night", "Sean Finn Corona"),
    ("Жанна Фриске", "Жанна Фриске Я была"),
    ("Гималаи", "Маша Распутина Гималаи"),
    ("Гималаи", "Masha Rasputina Gimalai"),
    ("Фаина", "На-На Фаина"),
    ("Новогодняя", "Дискотека Авария Новогодняя"),
]:
    s = next((s for s in songs if n.lower() in s.lower()), None)
    if not s:
        continue
    url = "https://lrclib.net/api/search?" + urllib.parse.urlencode(dict(q=q))
    res = json.load(urllib.request.urlopen(url, timeout=15))
    print(
        n,
        [
            (r["artistName"], r["trackName"], r["duration"], bool(r["syncedLyrics"]))
            for r in res[:2]
        ],
        flush=True,
    )
    if s not in more:
        more[s] = lyrics.get(s, [])
    for r in res:
        if any(
            k in r["trackName"].lower()
            for k in [
                "macarena",
                "rhythm",
                "я была",
                "гимала",
                "gimal",
                "фаина",
                "новогодняя",
            ]
        ) and r["id"] not in {x["id"] for x in more[s]}:
            more[s].append(
                dict(
                    id=r["id"],
                    artist=r["artistName"],
                    title=r["trackName"],
                    duration=r["duration"],
                    synced=r["syncedLyrics"],
                    plain=r["plainLyrics"],
                )
            )
    save(extra, more)
    time.sleep(4)
