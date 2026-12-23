"""Independent Russian CTC transcript of the isolated voice (CPU, one thread)."""

from data import cache, songs, save
from pathlib import Path
import numpy as np, onnxruntime as rt, sys, re
from scipy.signal import stft

base = Path(sys.argv[1])
labels = [
    x.rsplit(" ", 1)[0].replace("▁", " ")
    for x in (base / "vocab.txt").read_text().splitlines()
]
opts = rt.SessionOptions()
opts.intra_op_num_threads = 1
opts.inter_op_num_threads = 1
m = rt.InferenceSession(
    str(base / "model.int8.onnx"), opts, providers=["CPUExecutionProvider"]
)
edges = 700 * (10 ** np.linspace(0, np.log10(1 + 8000 / 700), 66) - 1)
freq = np.linspace(0, 8000, 201)[None, :]
filt = np.maximum(
    0,
    np.minimum(
        (freq - edges[:-2, None]) / np.diff(edges)[:-1, None],
        (edges[2:, None] - freq) / np.diff(edges)[1:, None],
    ),
).astype("f")
for i, (s, v) in enumerate(songs.items()):
    p = cache / "v2" / (v + ".voice.npy")
    out = p.with_suffix(".giga")
    if (
        not p.exists()
        or (out.exists() and i not in (2, 33))
        or not re.search("[а-я]", s.lower())
        or len(sys.argv) > 2
        and str(i) not in sys.argv[2:]
    ):
        continue
    y = np.load(p).astype("f")
    words = []
    for a in range(0, len(y), 16 * 16000):
        x = y[max(0, a - 16000) : a + 17 * 16000]
        if len(x) < 1600:
            continue
        spec = stft(
            x, fs=16000, nperseg=400, noverlap=240, padded=False, boundary=None
        )[2]
        f = np.log(np.maximum(filt @ (abs(spec) * 200) ** 2, 1e-9))
        z = m.run(
            None,
            {
                "features": f[None],
                "feature_lengths": np.array([f.shape[1]], dtype="int64"),
            },
        )[0][0]
        best = z.argmax(1)
        for j, k in enumerate(best):
            t = j * 0.04 + max(0, a / 16000 - 1)
            if (
                not a / 16000 <= t < a / 16000 + 16
                or k == 256
                or j
                and k == best[j - 1]
            ):
                continue
            tok = labels[k]
            if not words or tok.startswith(" "):
                words.append([round(t, 2), tok.strip()])
            else:
                words[-1][1] += tok
    save(out, words)
    print(i, len(words), flush=True)
