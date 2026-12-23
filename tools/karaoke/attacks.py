"""Signal-only reference points: vocal attacks after at least 160 ms of lower energy."""

import numpy as np
from scipy.ndimage import uniform_filter1d, maximum_filter1d
from scipy.signal import find_peaks
from data import cache


def envelope(v):
    y = np.load(cache / "v2" / (v + ".voice.npy"), mmap_mode="r")
    frame = y[: len(y) // 320 * 320].astype("f").reshape(-1, 320)
    level = 10 * np.log10(np.mean(frame * frame, axis=1) + 1e-10)
    reference = np.percentile(level, 86)
    level = uniform_filter1d(np.clip(level, reference - 45, reference + 8), 3)
    before = uniform_filter1d(level, 10, origin=4)
    after = uniform_filter1d(level, 7, origin=-3)
    rise = after - before
    peaks = find_peaks(rise, distance=23, height=10, prominence=7)[0]
    peaks = peaks[after[peaks] > reference - 11]
    # Crossing of the noise floor, not the loudest vowel.
    return peaks / 50, level, reference


def nearest(t, peaks):
    nearby = peaks[abs(peaks - t) < 1.1]
    if len(nearby) == 0:
        return None
    ordered = nearby[np.argsort(abs(nearby - t))]
    if len(ordered) > 1 and abs(ordered[1] - t) - abs(ordered[0] - t) < 0.24:
        return None
    return float(ordered[0])


def release(start, end, level, ref):
    lo = int(start * 50)
    hi = int(end * 50)
    if hi <= lo + 32:
        return end
    quiet = level[lo:hi] < max(-49, ref - 19)
    gaps = np.flatnonzero(np.diff(np.r_[False, quiet, False])).reshape(-1, 2)
    for a, b in gaps:
        if a >= 25 and b - a >= 37 and (b == hi - lo or b - a >= 65):
            return min(end, round(start + a / 50 + 0.2, 2))
    return end
