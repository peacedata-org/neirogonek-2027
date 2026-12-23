"""Кладёт готовые слова новых песен в data/karaoke. Чужие файлы не трогает, свои обновляет.

new_publish.py            все, кто прошёл проверку
new_publish.py ID ...     ещё и эти, проверенные вручную
cache/karaoke/new/none.json: {"id": "почему без слов"}
"""
import os, sys
from new_align import ROOT, W, read, save

OUT = ROOT / "data/karaoke"
MINE = W / "mine.json"
# Список собран по песням, у которых файла не было: значит, всё с нашей пометкой сделано здесь
ours = lambda q: q["source"].endswith("Whisper, GigaAM, CTC") or q["source"] == "Аудио клипа"
mine = {s["video"]: s["song"] for s in read(W / "list.json")
        if (f := OUT / f"{s['video']}.json").exists() and ours(read(f))}
none = read(W / "none.json") if (W / "none.json").exists() else {}
hand = set(read(W / "hand.json")) if (W / "hand.json").exists() else set()
hand |= set(sys.argv[1:])
save(W / "hand.json", sorted(hand))


def good(r):
    return (r.get("hit", 0) >= 0.75 and r["cover"] >= 0.75 and r["fit"] >= 0.45
            and all(n < 9 for *_, n in r["holes"]) and len(r["weak"]) <= 0.2 * len(r["rows"]))


def check(lines, d):
    prev = 0
    for l in lines:
        assert prev <= l["start"] < l["end"] <= d and 0 < len(l["text"]) <= 45, l["start"]
        prev = l["end"]


fresh = wait = 0
for s in read(W / "list.json"):
    v = s["video"]
    f, src = OUT / f"{v}.json", W / "out" / f"{v}.json"
    if f.exists() and v not in mine:
        continue
    if v in none:
        q = dict(song=s["song"], video=v, source="Аудио клипа", status="none", note=none[v], lines=[])
    elif src.exists() and (good(r := read(src)) or v in hand and r["lines"]):
        check(r["lines"], r["d"])
        ok = good(r) and r["hit"] >= 0.9 and not r["weak"]
        note = f"Распознанным словом подтверждены {round(100 * r['hit'])}% строк"
        if r["weak"]:
            note += "; проверить " + ", ".join(f"{int(t) // 60}:{int(t) % 60:02}" for t in r["weak"][:5])
        name = f"LRCLIB {r['id']}" if r["id"] else "Аудио клипа"
        q = dict(song=s["song"], video=v, source=f"{name} · Whisper, GigaAM, CTC", status="ok" if ok else "check", note=note, lines=r["lines"])
    else:
        wait += src.exists()
        continue
    if f.exists() and read(f) == q:
        continue
    mine[v] = s["song"]
    save(f, q)
    fresh += 1
save(MINE, mine)
got = [read(OUT / f"{v}.json") for v in mine]
print("новых или обновлённых", fresh, "| всего моих", len(got), "| со словами", sum(q["status"] != "none" for q in got),
      "| без слов", sum(q["status"] == "none" for q in got), "| ждут разбора", wait)
