from data import *
import sys, time

sys.path.insert(0, str(p))
from find_lyrics import find

more = read(extra) if extra.exists() else {}
for s in songs:
    if any(i["synced"] for i in lyrics.get(s, [])):
        continue
    k, v, e = find("0|уточнить|" + s.split(" — ")[1].replace("ё", "е").replace(",", ""))
    print(s, len(v or []), e, flush=True)
    if v:
        more[s] = v
        save(extra, more)
    time.sleep(4)
