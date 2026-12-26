"""Голос Аркадия: держит Qwen3-TTS на видеокарте, читает реплику несколькими дублями и отдаёт лучший.

POST /speak {"text", "careful"?} -> mp3, GET /health -> {"ready", "waiting", "voice"}. Слушает 127.0.0.1, другой адрес нужен только внутри контейнера.
careful: запись впрок. Не спешим, дублей больше, слова сверяем распознаванием, живых гостей пропускаем вперёд.
"""
import atexit, base64, difflib, io, itertools, json, os, queue, re, signal, subprocess, sys, threading, time, urllib.request, wave
from concurrent.futures import Future
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import numpy as np

from sound import RATE, Ear, clean, loudness, mp3, pitch, wav

HOME = Path(__file__).resolve().parents[2] if len(Path(__file__).resolve().parents) > 2 else Path("/")
MODELS = Path(os.environ.get("MODELS", HOME / "cache/tts/komik"))
ENGINE = os.environ.get("ENGINE", str(HOME / "cache/tts/astra-qwen/build-cuda/tts-server"))
STT = os.environ.get("STT_URL", "http://127.0.0.1:2032")  # распознавание для записи впрок
HOST, PORT = os.environ.get("ARKADY_VOICE_HOST", "127.0.0.1"), int(os.environ.get("ARKADY_VOICE_PORT", "2031"))
INNER = int(os.environ.get("ARKADY_ENGINE_PORT", "18770"))
VOICE = "komik"
SEATS = int(os.environ.get("ARKADY_SEATS", "2"))  # дублей одновременно: каждое место это память видеокарты
MAX_TEXT, MAX_WAITING, PIECE, GAP, TIMEOUT = 600, 40, 270, 0.3, 150
LIKE, LOW, HIGH = 0.86, 140, 205  # похож на себя; высота голоса, Гц. Измерено на выбранных образцах
net = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def post(url, data, kind="application/json", wait=60):
    body = data if isinstance(data, bytes) else json.dumps(data).encode()
    with net.open(urllib.request.Request(url, body, {"Content-Type": kind}), timeout=wait) as r:
        return r.read()


class Engine:
    """Программа с моделью: запускаем, следим, упала — поднимаем снова."""

    def __init__(self):
        self.url, self.up = f"http://127.0.0.1:{INNER}", threading.Event()
        threading.Thread(target=self.watch, daemon=True).start()

    def watch(self):
        while True:
            p = subprocess.Popen([ENGINE, "--model", MODELS / "qwen-talker-1.7b-base-Q8_0.gguf", "--codec", MODELS / "qwen-tokenizer-12hz-Q8_0.gguf",
                                  "--codec-chunk-dur", "4", "--max-batch", str(SEATS), "--host", "127.0.0.1", "--port", str(INNER), "--lang", "Russian"],
                                 stdout=subprocess.DEVNULL, stderr=open("/tmp/engine.log", "wb"))
            atexit.register(p.kill)  # без нас программа осталась бы жить и держать видеопамять
            try:
                self.greet(p)
                self.up.set()
                p.wait()
            except Exception as e:
                print("движок не поднялся:", repr(e), file=sys.stderr, flush=True)
                p.kill()
                p.wait()
            self.up.clear()
            print("движок упал:", Path("/tmp/engine.log").read_text(errors="replace")[-600:], file=sys.stderr, flush=True)
            time.sleep(3)

    def greet(self, p):
        """Ждёт запуска и знакомит модель с голосом."""
        b = lambda x: base64.b64encode((MODELS / f"arkady.{x}").read_bytes()).decode()
        who = dict(name=VOICE, spk_b64=b("spk"), rvq_b64=b("rvq"), ref_text=(MODELS / "arkady.txt").read_text().strip())
        for i in range(120):
            if p.poll() is not None:
                raise RuntimeError("закрылся сразу")
            try:
                return post(self.url + "/v1/audio/voices", who)
            except OSError:
                time.sleep(0.5)
        raise RuntimeError("не отвечает")

    def read(self, text, seed):
        """Один дубль: float32, 24 кГц."""
        if not self.up.wait(20):
            raise RuntimeError("голос перезапускается")
        w = post(self.url + "/v1/audio/speech", dict(input=text, voice=VOICE, language="Russian", response_format="wav", seed=seed, temperature=0.75,
                                                     subtalker_temperature=0.3, top_k=30, top_p=0.9, max_new_tokens=300))
        with wave.open(io.BytesIO(w)) as f:
            return np.frombuffer(f.readframes(f.getnframes()), "<i2").astype(np.float32) / 32768


def words(t):
    return re.findall(r"[а-я]+", t.lower().replace("ё", "е"))


def missed(text, heard):
    """Какой доли русских слов не слышно. Названия на латинице распознавание пишет как хочет, их не считаем."""
    a, b = words(text), words(heard)
    if not a:
        return 0.0
    near = lambda x: any(x == y or difflib.SequenceMatcher(None, x, y).ratio() > 0.74 for y in b)
    extra = max(0, len(re.findall(r"\w+", heard)) - len(re.findall(r"\w+", text)) - 3)
    return (sum(not near(x) for x in a) + extra) / len(a)


def hear(x):
    line = b"neirogonek"
    part = lambda name, more="": b"--" + line + f'\r\nContent-Disposition: form-data; name="{name}"{more}\r\n\r\n'.encode()
    body = (part("model") + b"deepdml/faster-whisper-large-v3-turbo-ct2\r\n" + part("language") + b"ru\r\n" + part("file", '; filename="a.wav"') + wav(x) + b"\r\n--" + line + b"--\r\n")
    return json.loads(post(STT + "/v1/audio/transcriptions", body, "multipart/form-data; boundary=" + line.decode(), 40))["text"]


class Take:
    """Дубль и то, насколько он удался."""

    def __init__(self, text, x):
        self.x = clean(x)
        self.sec, self.hz, self.like = len(self.x) / RATE, pitch(self.x), ear.like(self.x)
        self.pace, self.miss, self.heard = len(text) / max(self.sec, 0.1), None, ""
        short = len(text) < 45  # короткую фразу проверка узнаёт хуже
        self.good = self.like > LIKE - 0.1 * short and LOW - 10 * short < self.hz < HIGH + 15 * short and (9 if not short else 6) < self.pace < 18
        self.mark = 14 * self.like - 1.2 * abs(12 * np.log2(max(self.hz, 60) / 172)) + 0.35 * min(self.pace, 15.5)

    def listen(self, text):
        if self.miss is None:
            try:
                self.heard = hear(self.x)
                self.miss = missed(text, self.heard)
            except Exception as e:
                print("распознавание:", repr(e), file=sys.stderr, flush=True)
                self.miss = 0.0
            self.mark -= 25 * self.miss
        return self.miss


class Studio:
    """Очередь дублей. Живые гости впереди записи впрок."""

    def __init__(self):
        self.jobs, self.count, self.live = queue.PriorityQueue(), itertools.count(), 0  # live: сколько дублей ждут живые гости
        for _ in range(SEATS):
            threading.Thread(target=self.work, daemon=True).start()

    def work(self):
        while True:
            _, _, text, seed, done = self.jobs.get()
            try:
                done.set_result(engine.read(text, seed))
            except Exception as e:
                done.set_exception(e)

    def takes(self, text, n, careful):
        fs = []
        self.live += 0 if careful else n
        for _ in range(n):
            fs.append(Future())
            k = next(self.count)
            self.jobs.put((careful, k, text, (time.time_ns() // 1000 + 7919 * k) % 2**31, fs[-1]))
        out = []
        for f in fs:
            try:
                out.append(Take(text, f.result(TIMEOUT)))
            except Exception as e:
                print("дубль:", repr(e), file=sys.stderr, flush=True)
        self.live -= 0 if careful else n
        return out

    def piece(self, text, careful):
        if not careful:
            n = 2 if self.live < 2 * SEATS else 1  # гостей много: каждому по одному дублю, зато без ожидания
            got = self.takes(text, n, False)
            if not any(t.good for t in got) and self.live < 4 * SEATS:
                got += self.takes(text, n, False)
        else:
            got = []
            for n in (2, 2, 3, 3):
                got += self.takes(text, n, True)
                for t in sorted((t for t in got if t.good), key=lambda t: -t.mark):
                    if t.listen(text) <= 0.08:
                        return t
            for t in got:
                t.listen(text)
        if not got:
            raise RuntimeError("ни одного дубля")
        return max(got, key=lambda t: (t.good, t.mark))

    def say(self, text, careful=False):
        parts = split(text)
        got = [self.piece(p, careful) for p in parts]
        gap, out = np.zeros(int(GAP * RATE), np.float32), []
        for t in got:
            out += [t.x * 10 ** ((-20 - loudness(t.x)) / 20), gap]  # куски одной громкости
        return np.concatenate(out[:-1]), got


def split(text):
    """Длинную реплику читаем кусками по целым предложениям."""
    out = []
    for s in re.split(r"(?<=[.!?…])\s+|(?<=[.!?…][»\"')])\s+", text):
        if out and len(out[-1]) + len(s) < PIECE:
            out[-1] += " " + s
        else:
            out.append(s)
    return out


def main():
    global engine, ear
    signal.signal(signal.SIGTERM, lambda *_: sys.exit())
    waiting, lock, ready = 0, threading.Lock(), threading.Event()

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
            self.send(200, {"ready": ready.is_set() and engine.up.is_set(), "waiting": waiting, "voice": VOICE})

        def do_POST(self):
            nonlocal waiting
            if self.path != "/speak":
                return self.send(404, {"error": "нет такого адреса"})
            try:
                size = int(self.headers.get("Content-Length", 0))
                if not 0 < size <= 16384:
                    return self.send(413, {"error": "слишком большой запрос"})
                job = json.loads(self.rfile.read(size))
                text, careful = job["text"], bool(job.get("careful"))
                assert isinstance(text, str)
            except Exception:
                return self.send(400, {"error": "нужен JSON с полем text"})
            if not ready.is_set():
                return self.send(503, {"error": "голос ещё загружается"})
            text = " ".join(re.sub(r"<[^<>]{0,40}>|[<>]", " ", text).split())
            if len(text) > MAX_TEXT:
                return self.send(413, {"error": f"текст длиннее {MAX_TEXT} знаков"})
            if not re.search(r"\w", text):
                return self.send(400, {"error": "нет слов"})
            with lock:
                full = waiting >= MAX_WAITING
                waiting += not full
            if full:
                return self.send(503, {"error": "очередь полна"})
            try:
                x, got = studio.say(text, careful)
                sound = mp3(x)
            except Exception as e:
                print("реплика:", repr(e), file=sys.stderr, flush=True)
                return self.send(500, {"error": "не получилось озвучить"})
            finally:
                with lock:
                    waiting -= 1
            if careful:  # по этому журналу видно, какие записи послушать ушами
                note = dict(good=all(t.good for t in got), miss=round(max(t.miss for t in got), 2), like=round(min(t.like for t in got), 2), hz=round(got[0].hz), sec=round(len(x) / RATE, 1), text=text, heard=" ".join(t.heard for t in got))
                print(json.dumps(note, ensure_ascii=False), flush=True)
            self.send(200, sound, "audio/mpeg")

    web = ThreadingHTTPServer((HOST, PORT), Web)
    web.daemon_threads = True
    threading.Thread(target=web.serve_forever, daemon=True).start()
    ear = Ear(str(MODELS / "voxceleb_resnet34_LM.onnx"), str(MODELS / "arkady.npy"))
    engine, studio = Engine(), Studio()
    while not engine.up.wait(60):
        print("жду движок", flush=True)
    studio.say("Добрый вечер! Проверяю голос, раз, два, три!")  # прогрев
    ready.set()
    print(f"голос {VOICE} готов: http://{HOST}:{PORT}", flush=True)
    threading.Event().wait()


if __name__ == "__main__":
    main()
