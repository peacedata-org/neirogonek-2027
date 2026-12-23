"""Сервис голоса Аркадия: держит Libra-TTS на видеокарте, реплики разных гостей считает вместе.

POST /speak {"text", "voice"?, "style"?} -> mp3, GET /health -> {"ready", "waiting", "voice"}. Слушает 127.0.0.1, другой адрес нужен только внутри контейнера.
"""
import json, os, queue, re, subprocess, sys, threading, time, warnings
from concurrent.futures import Future
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

for k in [k for k in os.environ if k.lower().endswith("_proxy")]:
    del os.environ[k]  # модель качаем напрямую
os.environ.setdefault("HF_HOME", str(Path(__file__).resolve().parents[2] / "cache/tts/hf"))

warnings.filterwarnings("ignore", message="gemm_and_bias")  # безобидное, засоряет журнал

import numpy as np
import torch
from huggingface_hub import snapshot_download
from libra_tts import LibraTTS
from libra_tts.api import end_run_on
from libra_tts.prompt import build_prompt
from libra_tts.torch_backend import _rms

# Голос: кто говорит, манера, темп, высота (меньше 1: ниже и чуть медленнее).
VOICES = {
    "maestro": ("omar", "wry", None, 0.96),
    "znatok": ("omar", "documentary", "slow", 0.97),
    "teatr": ("omar", "dramatic", None, 0.95),
    "patriarch": ("omar", "serious", None, 0.92),
    "rasskazchik": ("bob", "wry", "slow", 0.90),
    "baron": ("bob", "dramatic", None, 0.88),
    "diktor": ("jon", "serious", None, 0.90),
}
VOICE = os.environ.get("ARKADY_VOICE", "znatok")  # единственная настройка голоса
TEMPO = float(os.environ.get("ARKADY_TEMPO", "1.2"))  # речь быстрее во столько раз, высота голоса прежняя
PORT = int(os.environ.get("ARKADY_VOICE_PORT", "2031"))
HOST = os.environ.get("ARKADY_VOICE_HOST", "127.0.0.1")
SLOTS, FRAMES = 16, 512  # кусков речи одновременно; длина куска вместе с текстом, в кадрах по 0,08 с
MAX_TEXT, MAX_WAITING, PIECE, GAP, TIMEOUT = 600, 40, 160, 0.3, 60
RATE = 24000
MODEL = "a29b9e64155bffd08966f180502ca412cb358c92"  # точная версия весов
TAG = re.compile(r"<[^<>]{0,40}>")


class Piece:
    def __init__(self, text, voice, style, pace, seed):
        self.args, self.seed, self.tries, self.done = (text, voice, style, pace), seed, 0, Future()


class Engine:
    """Постоянные места на видеокарте: новая реплика садится на свободное, не дожидаясь остальных."""

    def __init__(self):
        files = ["config.json", "tokenizer.json", "frontend/*", "model.safetensors", "codec.safetensors"]
        self.tts = t = LibraTTS(snapshot_download("Ekam/Libra-TTS", revision=MODEL, allow_patterns=files), backend="cuda", compile=False)
        self.be, self.cfg = t.backend, t.cfg
        with torch.inference_mode():
            self.st = self.be._frame_state(SLOTS, FRAMES, self.cfg.sampling)
        self.jobs = queue.Queue()
        threading.Thread(target=self.loop, daemon=True).start()

    def clean(self, text):
        keep = lambda m: f" {m[0].lower()} " if m[0].lower() in self.cfg.tags else " "
        return " ".join(re.sub(r"<[^<>]{0,40}>|[<>]", keep, text).split())

    def split(self, text):
        """Куски по целым предложениям. Метка держится за соседние слова, отдельно её не читаем."""
        out = []
        for s in re.split(r"(?<=[.!?…])\s+|(?<=[.!?…][»\"')])\s+", text):
            if out and (len(out[-1]) + len(s) < PIECE or not re.search(r"\w", TAG.sub("", s))):
                out[-1] += " " + s
            else:
                out.append(s)
        return [p for s in out for p in self.tts.front.utterances(s, "ru")]

    def say(self, text, voice, style=None, pace=None, seed=0):
        """Все куски реплики, склеенные через паузу: float32, 24 кГц."""
        ps = [Piece(p, voice, style, pace, seed * 1000003 + 7919 * i) for i, p in enumerate(self.split(self.clean(text)))]
        for p in ps:
            self.jobs.put(p)
        gap, out = np.zeros(int(GAP * RATE), np.float32), []
        for p in ps:
            w = p.done.result(TIMEOUT)
            out += [w * 10 ** ((-20 - loudness(w)) / 20), gap]  # куски одной громкости
        return np.concatenate(out[:-1])

    def seat(self, slots, pieces):
        """Кладёт начало новых реплик в память модели на свободные места."""
        be, st, T, dev = self.be, self.st, self.be.talker, self.be.device
        prompts = []
        for p in pieces:
            text, voice, style, pace = p.args
            ins = self.cfg.style_text(style, pace)
            prompts.append(build_prompt(self.cfg, self.tts.front.encode(text, "ru"), voice, "ru", self.tts.tok.encode_style(ins) if ins else None))
        n, m = len(prompts), max(map(len, prompts))
        lens = np.array([len(p) for p in prompts])
        pad = lambda k: torch.from_numpy(np.stack([np.pad(getattr(p, k), (0, m - len(p))) for p in prompts])).to(dev)
        rows = torch.tensor(slots, device=dev)
        x = be.text_embed(pad("text_ids").long()) * pad("text_mask")[..., None].to(be.dtype)
        x = x + be.codec_emb(pad("codec_ids").long()) * pad("codec_mask")[..., None].to(be.dtype)
        real = torch.arange(m, device=dev)[None] < torch.from_numpy(lens).to(dev)[:, None]
        mask = (torch.ones(m, m, dtype=torch.bool, device=dev).tril()[None, None] & real[:, None, None]) | torch.eye(m, dtype=torch.bool, device=dev)

        def keep(i, k, v):
            st.K[i][rows, :, :m], st.V[i][rows, :, :m] = k, v
            return k, v

        cs = T.rope(torch.arange(m, device=dev)[None].expand(n, m))
        for i in range(len(T.layers)):
            x = T.layer(i, x, cs, keep, mask)
        st.h[rows] = _rms(x, T.norm, T.eps)[torch.arange(n, device=dev), torch.from_numpy(lens - 1).to(dev)]
        st.seen[rows] = False
        st.seed[rows] = torch.tensor([p.seed & 0xFFFFFFFF for p in pieces], device=dev)
        for s, p, ln in zip(slots, pieces, lens):
            p.est = len(TAG.sub("", p.args[0])) / 13 * 12.5
            p.cap, p.codes = min(FRAMES - int(ln) - 1, int(p.est * 2.5) + 75), []
            self.pos[s], self.frame[s], self.on[s] = ln, 0, p

    @torch.inference_mode()
    def loop(self):
        self.pos, self.frame, self.on = np.zeros(SLOTS, np.int64), np.zeros(SLOTS, np.int64), [None] * SLOTS
        while True:
            try:
                free, new = [i for i, p in enumerate(self.on) if p is None], []
                idle = len(free) == SLOTS
                while len(new) < len(free):
                    try:
                        new.append(self.jobs.get(block=idle and not new))
                    except queue.Empty:
                        break
                if new:
                    try:
                        self.seat(free[: len(new)], new)
                    except Exception as e:
                        for p in new:
                            p.done.set_exception(e)
                        raise
                st = self.st
                st.frame.copy_(torch.from_numpy(self.frame))
                st.pos.copy_(torch.from_numpy(self.pos))
                st.graph.replay()
                codes, eos = st.codes.cpu().numpy(), st.eos.cpu().numpy()
                for i, p in enumerate(self.on):
                    if p is None:
                        continue
                    if not eos[i]:
                        p.codes.append(codes[i].astype(np.int16))
                        self.pos[i] += 1
                        self.frame[i] += 1
                    if eos[i] or len(p.codes) >= p.cap:
                        self.on[i], self.pos[i], self.frame[i] = None, 0, 0
                        if (not eos[i] or not p.codes) and p.tries < 2:  # заговорился: ещё раз, с другим зерном
                            p.tries += 1
                            p.seed += 101
                            self.jobs.put(p)
                        else:
                            p.done.set_result(end_run_on(self.be.decode(np.stack(p.codes)), p.est))
            except Exception as e:
                print("голос:", repr(e), file=sys.stderr, flush=True)
                for p in filter(None, self.on):
                    if not p.done.done():
                        p.done.set_exception(e)
                self.on = [None] * SLOTS
                self.pos[:], self.frame[:] = 0, 0


def loudness(x):
    """Громкость по BS.1770, LUFS."""
    f = 1j * np.fft.rfftfreq(len(x), 1 / RATE)
    shelf = (1.585 * f * f + 1.2587 * 1682 / 0.7072 * f + 1682**2) / (f * f + 1682 / 0.7072 * f + 1682**2)
    high = f * f / (f * f + 38.1 / 0.5003 * f + 38.1**2)
    y = np.fft.irfft(np.fft.rfft(x) * shelf * high, len(x))
    n, h = int(0.4 * RATE), int(0.1 * RATE)
    p = np.array([np.mean(y[i:i + n] ** 2) for i in range(0, max(1, len(y) - n), h)]) + 1e-12
    db = lambda q: -0.691 + 10 * np.log10(q)
    p = p[db(p) > -70] if (db(p) > -70).any() else p
    return db(p[db(p) > db(p.mean()) - 10].mean())


def mp3(x, pitch=1.0, bass=3, rate="64k"):
    """Делает голос ниже и солиднее, ровняет громкость до −16 LUFS."""
    fx = f"asetrate={int(RATE * pitch)},aresample={RATE},highpass=f=55,bass=g={bass}:f=130,acompressor=threshold=-22dB:ratio=2:attack=15:release=180"
    run = lambda data, *a: subprocess.run(["ffmpeg", "-loglevel", "error", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "-", *a, "-"], input=data.astype(np.float32).tobytes(), capture_output=True, check=True, timeout=30).stdout
    y = np.frombuffer(run(x, "-af", fx, "-f", "f32le"), np.float32)
    gain = -16 - loudness(y)
    return run(y, "-af", f"atempo={TEMPO},volume={gain:.2f}dB,alimiter=limit=0.84:level=0", "-b:a", rate, "-f", "mp3")


def main():
    waiting, lock, ready = 0, threading.Lock(), threading.Event()
    if VOICE not in VOICES:
        sys.exit(f"ARKADY_VOICE={VOICE}: нет такого голоса, есть {', '.join(VOICES)}")

    class Web(BaseHTTPRequestHandler):
        protocol_version, timeout = "HTTP/1.1", 90

        def send(self, code, data, kind="application/json"):
            body = data if isinstance(data, bytes) else json.dumps(data, ensure_ascii=False).encode()
            self.send_response(code)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(body)))
            if code >= 400:
                self.send_header("Connection", "close")
            try:
                self.end_headers()
                self.wfile.write(body)
            except ConnectionError:
                self.close_connection = True  # заказчик ушёл, не дождавшись реплики: это не поломка

        def log_message(self, *a):
            pass

        def do_GET(self):
            if self.path != "/health":
                return self.send(404, {"error": "нет такого адреса"})
            self.send(200, {"ready": ready.is_set(), "waiting": waiting, "voice": VOICE})

        def do_POST(self):
            nonlocal waiting
            if self.path != "/speak":
                return self.send(404, {"error": "нет такого адреса"})
            try:
                size = int(self.headers.get("Content-Length", 0))
                if not 0 < size <= 16384:
                    return self.send(413, {"error": "слишком большой запрос"})
                job = json.loads(self.rfile.read(size))
                text, name, style = job["text"], job.get("voice") or VOICE, job.get("style")
                assert isinstance(text, str) and isinstance(name, str) and (style is None or isinstance(style, str))
            except Exception:
                return self.send(400, {"error": "нужен JSON с полем text"})
            if not ready.is_set():
                return self.send(503, {"error": "голос ещё загружается"})
            if len(text) > MAX_TEXT:
                return self.send(413, {"error": f"текст длиннее {MAX_TEXT} знаков"})
            if name not in VOICES or (style and style not in engine.cfg.styles):
                return self.send(400, {"error": "нет такого голоса или манеры", "voices": list(VOICES), "styles": list(engine.cfg.styles)})
            if not re.search(r"\w", TAG.sub("", text)):
                return self.send(400, {"error": "нет слов"})
            with lock:
                full = waiting >= MAX_WAITING
                waiting += not full
            if full:
                return self.send(503, {"error": "очередь полна"})
            try:
                who, manner, pace, pitch = VOICES[name]
                sound = mp3(engine.say(text, who, style or manner, pace, time.time_ns() % 9973), pitch)
            except Exception as e:
                print("реплика:", repr(e), file=sys.stderr, flush=True)
                return self.send(500, {"error": "не получилось озвучить"})
            finally:
                with lock:
                    waiting -= 1
            self.send(200, sound, "audio/mpeg")

    web = ThreadingHTTPServer((HOST, PORT), Web)
    web.daemon_threads = True
    threading.Thread(target=web.serve_forever, daemon=True).start()
    engine = Engine()
    who, manner, pace, pitch = VOICES[VOICE]
    mp3(engine.say("Добрый вечер. Проверка голоса.", who, manner, pace), pitch)  # прогрев
    ready.set()
    print(f"голос {VOICE} готов: http://127.0.0.1:{PORT}", flush=True)
    threading.Event().wait()


if __name__ == "__main__":
    main()
