from data import cache, read, songs
from phones import force, decode
import numpy as np

for i in [2, 13, 39]:
    s = list(songs)[i]
    v = songs[s]
    p = cache / "v2" / (v + ".npy")
    r = read(cache.parent / "karaoke-v1" / (v + ".json"))["lines"]
    obs = force([(x["start"], x["text"]) for x in r], p)
    d = [
        (j, x["start"] - z[0][1] + 0.05)
        for j, (x, (q, z)) in enumerate(zip(r, obs))
        if q > 0.65 and z[0][0] == 0 and len(z) > 2 and z[2][1] - z[0][1] < 1.1
    ]
    print(
        s,
        len(d),
        [
            (round(float(np.median([e + a for j, e in d if l <= j < h])), 2))
            for a in (0, 1.5)
            for l, h in [
                (0, len(r) / 3),
                (len(r) / 3, 2 * len(r) / 3),
                (2 * len(r) / 3, len(r)),
            ]
        ],
    )
