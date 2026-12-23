"""Собирает index.html из songs.txt, videos.json и template.html."""
import json, pathlib
d = pathlib.Path(__file__).parent
videos = json.loads((d / "videos.json").read_text())
cat, songs = None, []
for line in (d / "songs.txt").read_text().splitlines():
    if line.startswith("#"):
        cat = line[1:]
    elif line:
        y, a, t = line.split("|")
        songs.append(dict(id=f"{a} — {t}", year=int(y) if y else None, artist=a, title=t, category=cat, videos=videos.get(f"{a} — {t}", [])))
assert len({s["id"] for s in songs}) == len(songs), "повторы"
(d / "index.html").write_text((d / "template.html").read_text().replace("/*DATA*/", json.dumps(songs, ensure_ascii=False).replace("<", "\\u003c")))
print(len(songs), {c: sum(s["category"] == c for s in songs) for c in ("ng", "ru", "eu", "us")})
