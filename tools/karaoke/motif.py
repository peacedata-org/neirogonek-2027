"""Find repeated sung phrases independent of waveform phase."""

import numpy as np
from scipy.signal import stft, find_peaks, correlate
from data import cache, songs


def features(v):
    y = np.load(cache / "v2" / (v + ".voice.npy")).astype("f")
    z = np.abs(stft(y, fs=16000, nperseg=1024, noverlap=704)[2][3:323])
    f = np.log1p(1500 * z.reshape(40, 8, -1).mean(1))
    power = np.linalg.norm(f, axis=0)
    f -= f.mean(1, keepdims=True)
    f[:, power < np.percentile(power, 85) * 0.26] = 0
    return f / np.maximum(np.linalg.norm(f, axis=0), 0.8)


def similar(f, t, n=3.5):
    w = f[:, round(t * 50) : round((t + n) * 50)]
    d = (
        np.sum([correlate(a, b, mode="valid", method="fft") for a, b in zip(f, w)], 0)
        / w.shape[1]
    )
    peaks = find_peaks(d, distance=int(n * 40), height=0.12)[0]
    return [
        (int(k) / 50, round(float(d[k]), 2))
        for k in sorted(peaks, key=lambda k: -d[k])[:8]
    ]


if __name__ == "__main__":
    import sys

    for cmd in sys.argv[1:]:
        i, *ts = cmd.split(":")
        v = list(songs.values())[int(i)]
        f = features(v)
        for t in ts:
            print(i, t, similar(f, float(t)))
