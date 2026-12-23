from data import cache, media, songs
import sys, subprocess, time
import numpy as np, onnxruntime as rt
from scipy import signal

folder = cache / "v2"
opts = rt.SessionOptions()
opts.intra_op_num_threads = 2
opts.inter_op_num_threads = 1
opts.log_severity_level = 3


def model(name):
    m = rt.InferenceSession(
        str(folder / name), opts, providers=["CUDAExecutionProvider"]
    )
    assert m.get_providers()[0] == "CUDAExecutionProvider"
    return m


sep = model("mdx16.onnx")
ctc = model("ctc16.onnx")


def vocals(v):
    x = (
        np.frombuffer(
            subprocess.check_output(
                [
                    "ffmpeg",
                    "-loglevel",
                    "error",
                    "-threads",
                    "1",
                    "-i",
                    media / "clips" / (v + ".mp4"),
                    "-vn",
                    "-ar",
                    "44100",
                    "-ac",
                    "2",
                    "-f",
                    "f32le",
                    "-",
                ]
            ),
            dtype="f",
        )
        .reshape(-1, 2)
        .T
    )
    size = 255 * 1024
    trim = 12 * 1024
    step = size - 2 * trim
    n = x.shape[1]
    x = np.pad(x, ((0, 0), (trim, trim + (-n) % step)))
    y = []
    for a in range(0, n, step * 3):
        b = np.stack([x[:, j : j + size] for j in range(a, min(n, a + step * 3), step)])
        spec = signal.stft(b, nperseg=7680, noverlap=6656, padded=False)[2]
        inp = spec[:, :, :3072] * 3840
        inp = np.stack([inp.real, inp.imag], 2).reshape(len(b), 4, 3072, 256)
        inp[:, :, :3] = 0
        out = sep.run(None, {"input": inp})[0]
        spec[:, :, :3072] -= (out[:, ::2] + 1j * out[:, 1::2]) * (1.045 / 3840)
        spec[:, :, 3072:] = 0
        z = signal.istft(spec.mean(1), nperseg=7680, noverlap=6656)[1]
        y.append(z[:, trim:-trim].reshape(-1))
    y = signal.resample_poly(np.concatenate(y)[:n], 160, 441)
    assert np.isfinite(y).all()
    return y


def infer(x):
    n = len(x) // 320
    size = 16000 * 12
    x = np.pad(x, (16000, 16000 + (-len(x)) % size))
    parts = []
    for a in range(0, len(x) - 32000, size * 4):
        y = np.stack(
            [
                x[b : b + size + 32000]
                for b in range(a, min(a + size * 4, len(x) - 32000), size)
            ]
        )
        z = ctc.run(
            None,
            {
                "input_values": (
                    (y - y.mean(1, keepdims=True)) / (y.std(1, keepdims=True) + 1e-6)
                )
            },
        )[0]
        parts.extend(z[:, 50:650])
    return np.concatenate(parts)[:n]


priority = [
    "Гималаи",
    "Новогодние игрушки",
    "Сибирские морозы",
    "Нас не догонят",
    "18 мне уже",
    "Улыбайся",
    "Skibidi",
    "Kind of Magic",
    "Dr. Alban",
    "Blue (",
    "Lolita",
    "Tu es foutu",
    "The Best",
    "Black or White",
    "Crazy",
    "Bon Jovi",
    "Wonderful Christmastime",
    "Bublé",
    "Bad",
    "What Is Love",
]
for i, (s, v) in sorted(
    enumerate(songs.items()),
    key=lambda row: next((j for j, x in enumerate(priority) if x in row[1][0]), 99),
):
    dest = folder / (v + ".npy")
    if dest.exists() or len(sys.argv) > 1 and str(i) not in sys.argv[1:]:
        continue
    start = time.time()
    y = vocals(v)
    np.save(folder / (v + ".voice.npy"), y.astype("e"))
    z = infer(y)
    np.save(folder / (v + ".tmp.npy"), z.astype("e"))
    (folder / (v + ".tmp.npy")).replace(dest)
    print(i, s, round(time.time() - start, 1), flush=True)
