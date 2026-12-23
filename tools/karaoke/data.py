import json, pathlib

root = pathlib.Path(__file__).resolve().parents[2]
media = root / "data"
cache = root / "cache/karaoke"
cache.mkdir(parents=True, exist_ok=True)


def read(p):
    return json.loads(p.read_text())


def save(p, x):
    t = p.with_suffix(".tmp")
    t.write_text(json.dumps(x, ensure_ascii=False, indent=1))
    t.replace(p)


p = root / "tools/playlist"
state = read(p / "playlist.json")["state"]
videos = read(p / "videos.json")
songs = {
    s: videos[s][state["alt"].get(s, 0) % len(videos[s])]["id"]
    for s, v in state["votes"].items()
    if v in ("must", "yes")
}
lyrics = read(media / "lyrics.json")
extra = cache / "extra.json"
if extra.exists():
    lyrics.update(read(extra))
