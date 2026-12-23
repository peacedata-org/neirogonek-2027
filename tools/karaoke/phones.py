import numpy as np, unicodedata, re
from rapidfuzz.distance import Levenshtein

alpha = "____aienoutsrmkldghybpwcvjzf'qx"
ru = str.maketrans(
    dict(
        zip(
            "абвгдеёжзийклмнопрстуфхцчшщъыьэюя",
            "a b v g d e yo zh z i y k l m n o p r s t u f kh ts ch sh shch _ y _ e yu ya".split(),
        )
    )
)


def roman(x):
    return re.sub("[^a-z]", "", unicodedata.normalize("NFKD", x.lower().translate(ru)))


def decode(f):
    z = np.load(f).astype(float)
    ids = z.argmax(1)
    ts = np.where((ids != np.roll(ids, 1)) & (ids > 3) & (ids != 28))[0]
    return "".join(alpha[ids[t]] for t in ts), ts / 50


def maprows(rows, decoded):
    b, ts = decoded
    parts = [roman(x) for t, x in rows]
    a = "".join(parts)
    pairs = {}
    for op, l, r, u, v in Levenshtein.opcodes(a, b):
        if op == "equal":
            pairs.update(zip(range(l, r), range(u, v)))
    k = 0
    obs = []
    for x in parts:
        js = [(i, ts[pairs[i + k]]) for i in range(len(x)) if i + k in pairs]
        obs.append((len(js) / max(1, len(x)), js))
        k += len(x)
    return 2 * len(pairs) / max(1, len(a) + len(b)), obs


def force(rows, f):
    import ctypes

    z = np.load(f).astype("f")
    z -= z.max(1, keepdims=True)
    z -= np.log(np.exp(z).sum(1, keepdims=True))
    seq = [roman(x) for t, x in rows]
    labels = np.array([alpha.index(c) for c in "".join(seq)], dtype="i")
    times = np.full(len(labels), -1, dtype="i")
    lib = ctypes.CDLL(str(f.parent / "path.so"))
    lib.align_path(
        len(z),
        len(labels),
        *(ctypes.c_void_p(a.ctypes.data) for a in (z, labels, times)),
    )
    k = 0
    out = []
    for x in seq:
        js = [(i, r / 50) for i, r in enumerate(times[k : k + len(x)]) if r >= 0]
        out.append((len(js) / max(1, len(x)), js))
        k += len(x)
    return out
