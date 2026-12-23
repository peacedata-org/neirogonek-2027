from scipy.signal import correlate, find_peaks
import numpy as np
from data import cache, songs


def peaks(y, t, n, cut=0.28):
    w = y[int(t * 4000) : int((t + n) * 4000)]
    en = np.r_[0, np.cumsum(y.astype(float) ** 2)]
    den = np.sqrt((en[len(w) :] - en[: -len(w)]) * np.sum(w * w) + 1e-7)
    c = correlate(y, w, "valid", method="fft") / den
    p = find_peaks(c, distance=4000, height=cut)[0]
    return [(round(float(j / 4000), 3), round(float(c[j]), 2)) for j in p]


def sound(v):
    return np.load(cache / "v2" / (v + ".voice.npy"))[::4].astype("f")


if __name__ == "__main__":
    import sys

    for cmd in sys.argv[1:]:
        i, *ts = cmd.split(":")
        v = list(songs.values())[int(i)]
        y = sound(v)
        for t in ts:
            print(i, t, peaks(y, float(t), 2.5)[:18])
