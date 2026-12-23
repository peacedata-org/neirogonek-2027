from data import *
import numpy as np, onnxruntime as rt, sys, subprocess

o = rt.SessionOptions()
o.intra_op_num_threads = 2
o.inter_op_num_threads = 1
m = rt.InferenceSession(sys.argv[1], o, providers=["CUDAExecutionProvider"])
assert "CUDAExecutionProvider" in m.get_providers()
for i, (s, v) in enumerate(songs.items()):
    out = cache / (v + ".npy")
    if out.exists() or (len(sys.argv) > 2 and str(i) not in sys.argv[2:]):
        continue
    x = np.frombuffer(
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
                "16000",
                "-ac",
                "1",
                "-f",
                "f32le",
                "-",
            ]
        ),
        dtype="float32",
    )
    n = len(x) // 320
    size = 16000 * 12
    x = np.pad(x, (16000, 16000 + size - len(x) % size))
    parts = []
    for a in range(0, len(x) - 32000, size * 4):
        y = np.stack(
            [
                x[b : b + size + 32000]
                for b in range(a, min(a + size * 4, len(x) - 32000), size)
            ]
        )
        z = m.run(
            None,
            {
                "input_values": (
                    (y - y.mean(1, keepdims=True)) / (y.std(1, keepdims=True) + 1e-6)
                )
            },
        )[0]
        parts.extend(z[:, 50:650])
    z = np.concatenate(parts)[:n]
    np.save(cache / (v + ".tmp.npy"), z.astype(np.float16))
    (cache / (v + ".tmp.npy")).replace(out)
    print(i, z.shape, flush=True)
