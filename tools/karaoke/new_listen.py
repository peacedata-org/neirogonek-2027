"""Слушает новые клипы: отделяет голос, строит разметку CTC и распознаёт слова.

Модели работают по очереди, готовое не повторяется. Пишет в cache/karaoke/new.
"""
import io, json, pathlib, re, subprocess, sys, time, urllib.request, wave
import numpy as np, onnxruntime as rt
from scipy import signal

ROOT = pathlib.Path(__file__).resolve().parents[2]
W = ROOT / "cache/karaoke/new"
V2 = ROOT / "cache/karaoke/v2"
CPU = "--cpu" in sys.argv  # пока нет CUDA
CHUNK = 4 if CPU else 20
LANG = {
    "Joe Dassin": "fr", "Celentano": "it", "Ricchi": "it", "Rammstein": "de", "Nena": "de",
    "Dschinghis": "de", "Верасы": "be", "Косил Ясь": "be", "Never Let You Go": "en",
}


def lang(song):
    known = next((l for k, l in LANG.items() if k in song), None)
    return known or ("ru" if re.search("[а-я]", song.lower()) else "en")


def free():
    out = subprocess.check_output(["nvidia-smi", "--query-gpu=memory.free", "--format=csv,noheader,nounits"])
    return int(out.split()[0])


def libs():
    """CUDA 13 берём готовую: cublas и cufft системные, cudnn от Kwispr."""
    import ctypes
    home = pathlib.Path.home() / ".local/share/kwispr-live/cuda/lib"
    for f in ("libcudart.so.13", "libcublasLt.so.13", "libcublas.so.13", "libcufft.so.12"):
        ctypes.CDLL("/opt/cuda/lib64/" + f, ctypes.RTLD_GLOBAL)
    for f in ("", "_graph", "_engines_runtime_compiled", "_engines_precompiled", "_heuristic", "_ops", "_adv", "_cnn"):
        ctypes.CDLL(str(home / f"libcudnn{f}.so.9"), ctypes.RTLD_GLOBAL)


def model(name):
    if CPU:
        o = rt.SessionOptions()
        o.intra_op_num_threads, o.inter_op_num_threads = 6, 1
        return rt.InferenceSession(str(V2 / name.replace("16", "")), o, providers=["CPUExecutionProvider"])
    while free() < 3500:
        print("жду память видеокарты", flush=True)
        time.sleep(15)
    o = rt.SessionOptions()
    o.intra_op_num_threads, o.inter_op_num_threads, o.log_severity_level = 2, 1, 3
    cuda = ("CUDAExecutionProvider", {"arena_extend_strategy": "kSameAsRequested", "gpu_mem_limit": 3 << 30})
    m = rt.InferenceSession(str(V2 / name), o, providers=[cuda])
    assert m.get_providers()[0] == "CUDAExecutionProvider"
    return m


def store(path, a):
    t = path.with_name(path.name + ".tmp.npy")
    np.save(t, a)
    t.replace(path)


def vocals(sep, clip):
    cmd = ["ffmpeg", "-loglevel", "error", "-threads", "1", "-i", clip, "-vn", "-ar", "44100", "-ac", "2", "-f", "f32le", "-"]
    x = np.frombuffer(subprocess.check_output(cmd), dtype="f").reshape(-1, 2).T
    size, trim = 255 * 1024, 12 * 1024
    step, n = size - 2 * trim, x.shape[1]
    x = np.pad(x, ((0, 0), (trim, trim + (-n) % step)))
    y = []
    for a in range(0, n, step * 2):
        b = np.stack([x[:, j : j + size] for j in range(a, min(n, a + step * 2), step)])
        spec = signal.stft(b, nperseg=7680, noverlap=6656, padded=False)[2]
        inp = spec[:, :, :3072] * 3840
        inp = np.stack([inp.real, inp.imag], 2).reshape(len(b), 4, 3072, 256)
        inp[:, :, :3] = 0
        out = sep.run(None, {"input": inp.astype("f")})[0]
        spec[:, :, :3072] -= (out[:, ::2] + 1j * out[:, 1::2]) * (1.045 / 3840)
        spec[:, :, 3072:] = 0
        y.append(signal.istft(spec.mean(1), nperseg=7680, noverlap=6656)[1][:, trim:-trim].reshape(-1))
    y = signal.resample_poly(np.concatenate(y)[:n], 160, 441)
    assert np.isfinite(y).all()
    return y


def letters(ctc, x):
    n, size = len(x) // 320, 16000 * 12
    x = np.pad(x, (16000, 16000 + (-len(x)) % size))
    parts = []
    for a in range(0, len(x) - 32000, size * 2):
        y = np.stack([x[b : b + size + 32000] for b in range(a, min(a + size * 2, len(x) - 32000), size)])
        y = (y - y.mean(1, keepdims=True)) / (y.std(1, keepdims=True) + 1e-6)
        parts.extend(ctc.run(None, {"input_values": y.astype("f")})[0][:, 50:650])
    return np.concatenate(parts)[:n]


def hear(x, language):
    """Слова куска звука 16 кГц через местный сервер распознавания."""
    b = io.BytesIO()
    with wave.open(b, "wb") as w:
        w.setnchannels(1), w.setsampwidth(2), w.setframerate(16000)
        w.writeframes((np.clip(x / max(0.05, np.abs(x).max()) * 0.9, -1, 1) * 32767).astype("<i2").tobytes())
    fields = {
        "model": "deepdml/faster-whisper-large-v3-turbo-ct2", "language": language, "temperature": "0",
        "response_format": "verbose_json", "timestamp_granularities[]": "word", "vad_filter": "false",
    }
    sep = "----------------sound"
    body = "".join(f'--{sep}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n' for k, v in fields.items())
    body += f'--{sep}\r\nContent-Disposition: form-data; name="file"; filename="a.wav"\r\nContent-Type: audio/wav\r\n\r\n'
    data = body.encode() + b.getvalue() + f"\r\n--{sep}--\r\n".encode()
    head = {"Content-Type": f"multipart/form-data; boundary={sep}"}
    req = urllib.request.Request("http://127.0.0.1:2032/v1/audio/transcriptions", data, head)
    return json.load(urllib.request.urlopen(req, timeout=120)).get("words") or []


def words(x, language, size=28, step=22):
    out, d, edge = [], len(x) / 16000, (size - step) / 2
    for a in np.arange(0, max(1, d - edge), step):
        part = x[int(a * 16000) : int((a + size) * 16000)]
        if len(part) < 8000 or np.sqrt(np.mean(part**2)) < 1e-3:
            continue
        lo, hi = a + edge if a else 0, a + size - edge
        for w in hear(part, language):
            s, e = a + w["start"], a + w["end"]
            if lo <= s < hi:
                out.append([round(s, 2), round(e, 2), w["word"].strip(), round(w.get("probability") or 0, 2)])
    return out


if __name__ == "__main__":
    if not CPU:
        libs()
    songs = json.loads((W / "list.json").read_text())
    for k in range(0, len(songs), CHUNK):
        part = songs[k : k + CHUNK]
        path = lambda s, end: W / (s["video"] + end)
        todo = [s for s in part if not path(s, ".voice.npy").exists()]
        if todo:
            m = model("mdx16.onnx")
            for s in todo:
                try:
                    t = time.time()
                    store(path(s, ".voice.npy"), vocals(m, ROOT / "data/clips" / (s["video"] + ".mp4")).astype("e"))
                    print("голос", round(time.time() - t, 1), flush=True)
                except Exception as e:
                    print("ошибка голоса", s["song"], repr(e)[:200], flush=True)
            del m
        todo = [s for s in part if path(s, ".voice.npy").exists() and not path(s, ".ctc.npy").exists()]
        if todo:
            m = model("ctc16.onnx")
            for s in todo:
                store(path(s, ".ctc.npy"), letters(m, np.load(path(s, ".voice.npy")).astype("f")).astype("e"))
            del m
        for s in part:
            if path(s, ".words.json").exists() or not path(s, ".voice.npy").exists():
                continue
            t = time.time()
            try:
                r = words(np.load(path(s, ".voice.npy")).astype("f"), lang(s["song"]))
            except Exception as e:
                print("ошибка слов", s["song"], repr(e)[:200], flush=True)
                continue
            tmp = path(s, ".words.tmp")
            tmp.write_text(json.dumps(r, ensure_ascii=False))
            tmp.replace(path(s, ".words.json"))
            print(k, len(r), round(time.time() - t, 1), s["song"], flush=True)
