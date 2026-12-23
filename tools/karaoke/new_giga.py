"""Третье распознавание для русских песен: GigaAM CTC по отделённому голосу, на процессоре."""
import json, pathlib, sys, time
import numpy as np, onnxruntime as rt
from scipy.signal import stft
from new_listen import W, lang

BASE = pathlib.Path.home() / ".local/share/kwispr/models/gigaam-v3-e2e-ctc"
labels = [x.rsplit(" ", 1)[0].replace("▁", " ") for x in (BASE / "vocab.txt").read_text().splitlines()]
o = rt.SessionOptions()
o.intra_op_num_threads, o.inter_op_num_threads = 4, 1
m = rt.InferenceSession(str(BASE / "model.int8.onnx"), o, providers=["CPUExecutionProvider"])
edges = 700 * (10 ** np.linspace(0, np.log10(1 + 8000 / 700), 66) - 1)
freq = np.linspace(0, 8000, 201)[None, :]
bank = np.maximum(0, np.minimum((freq - edges[:-2, None]) / np.diff(edges)[:-1, None],
                                (edges[2:, None] - freq) / np.diff(edges)[1:, None])).astype("f")


def hear(y):
    words = []
    for a in range(0, len(y), 16 * 16000):
        lo = max(0, a - 32000)
        x = y[lo : a + 18 * 16000]
        if len(x) < 1600:
            continue
        spec = stft(x, fs=16000, nperseg=400, noverlap=240, padded=False, boundary=None)[2]
        f = np.log(np.maximum(bank @ (abs(spec) * 200) ** 2, 1e-9)).astype("f")
        z = m.run(None, {"features": f[None], "feature_lengths": np.array([f.shape[1]], dtype="int64")})[0][0]
        best = z.argmax(1)
        for j, k in enumerate(best):
            t = j * 0.04 + lo / 16000
            if not a / 16000 <= t < a / 16000 + 16 or k == 256 or j and k == best[j - 1]:
                continue
            if not words or labels[k].startswith(" "):
                words.append([round(t, 2), round(t + 0.1, 2), labels[k].strip(), 0.5])
            else:
                words[-1][2] += labels[k]
                words[-1][1] = round(t + 0.08, 2)
    return [w for w in words if w[2]]


while True:
    todo = [s for s in json.loads((W / "list.json").read_text())
            if lang(s["song"]) in ("ru", "be") and not (W / (s["video"] + ".giga.json")).exists()]
    ready = [s for s in todo if (W / (s["video"] + ".voice.npy")).exists()]
    if not todo:
        break
    for s in ready:
        t, out = time.time(), W / (s["video"] + ".giga.json")
        r = hear(np.load(W / (s["video"] + ".voice.npy")).astype("f"))
        tmp = out.with_suffix(".tmp")
        tmp.write_text(json.dumps(r, ensure_ascii=False))
        tmp.replace(out)
        print(len(r), round(time.time() - t, 1), s["song"], flush=True)
    if not ready:
        time.sleep(5)
