from data import *
import re

danger = re.compile(
    r"(?i)\b(?:[а-яё]*(?:бляд|ебан|ёбан|хуй|хуе|хуё|пизд|ебат|ебёт|ебал|ебут|ёбн|ебну|ебись|блять|бляха)[а-яё]*|бля|смерт\w*|умр\w*|умер\w*|умира\w*|м[её]ртв\w*|уби(?:ть|л\w*|ва\w*|т\w*)|убь\w*|погиб\w*|покойни\w*|труп\w*|похорон\w*|гроб\w*|могил\w*|казн\w*|самоуб\w*|сдох\w*|расстрел\w*|сконч\w*|повесил\w*|fuck\w*|shit\w*|motherfuck\w*|bullshit|bitch\w*|cunt\w*|asshole\w*|dead|death\w*|die[ds]?|dying|kill\w*|murder\w*|grave\w*|funeral|suicide|coffin|corpse|mourir|mort[es]?|muerte|morir|putain|merde|morto|morrer)\b"
)
for i, (s, v) in enumerate(songs.items()):
    f = cache / (v + ".json")
    a = read(f)["words"] if f.exists() else []
    p = media / "karaoke" / (v + ".json")
    rows = read(p)["lines"] if p.exists() else []
    l = [(round(x["start"]), m[0]) for x in rows for m in danger.finditer(x["text"])]
    w = [(round(t), m[0]) for t, e, x, r in a for m in danger.finditer(x)]
    b = set(
        m[0] for c in lyrics.get(s, [])[:2] for m in danger.finditer(c["plain"] or "")
    )
    if l or w or b:
        print(i, s, l[:10], w[:10], b)
