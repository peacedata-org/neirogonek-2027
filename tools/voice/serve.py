"""Голос Аркадия: держит Qwen3-TTS на видеокарте, читает реплику несколькими дублями и отдаёт лучший.

POST /speak {"text", "careful"?} -> mp3, GET /health -> {"ready", "waiting", "voice"}. Слушает 127.0.0.1, другой адрес нужен только внутри контейнера.
careful: запись впрок. Не спешим, дублей больше, слова сверяем распознаванием, живых гостей пропускаем вперёд.
"""
import atexit, base64, collections, difflib, io, itertools, json, os, queue, re, signal, subprocess, sys, threading, time, urllib.request, wave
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
MAX_TEXT, MAX_WAITING, PIECE, GAP = 600, 40, 270, 0.3
LIKE, LOW, HIGH = 0.86, 140, 205  # похож на себя; высота голоса, Гц. Измерено на выбранных образцах
net = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def post(url, data, kind="application/json", wait=60):
    body = data if isinstance(data, bytes) else json.dumps(data).encode()
    with net.open(urllib.request.Request(url, body, {"Content-Type": kind}), timeout=wait) as r:
        return r.read()


class Engine:
    """Программа с моделью: запускаем, следим, упала или зависла — поднимаем снова."""

    def __init__(self):
        self.url, self.up, self.p, self.late, self.log = f"http://127.0.0.1:{INNER}", threading.Event(), None, 0, collections.deque(maxlen=12)
        atexit.register(lambda: self.p and self.p.kill())  # без нас программа осталась бы жить и держать видеопамять
        threading.Thread(target=self.watch, daemon=True).start()

    def watch(self):
        while True:
            try:
                self.p = p = subprocess.Popen([ENGINE, "--model", MODELS / "qwen-talker-1.7b-base-Q8_0.gguf", "--codec", MODELS / "qwen-tokenizer-12hz-Q8_0.gguf",
                                               "--codec-chunk-dur", "4", "--max-batch", str(SEATS), "--host", "127.0.0.1", "--port", str(INNER), "--lang", "Russian"],
                                              stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True, errors="replace")
                threading.Thread(target=lambda: self.log.extend(p.stderr), daemon=True).start()
                self.greet(p)
                self.late = 0
                self.up.set()
                p.wait()
            except Exception as e:
                print("движок не поднялся:", repr(e), file=sys.stderr, flush=True)
                if self.p:
                    self.p.kill()
                    self.p.wait()
            self.up.clear()
            print("движок остановился:", "".join(self.log), file=sys.stderr, flush=True)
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
        if not self.up.wait(5):
            raise RuntimeError("голос перезапускается")
        try:
            w = self.ask(text, seed)
            self.late = 0
        except TimeoutError:
            self.late += 1
            if self.late > 1:  # молчит второй раз подряд: завис
                self.p.kill()
            raise
        with wave.open(io.BytesIO(w)) as f:
            return np.frombuffer(f.readframes(f.getnframes()), "<i2").astype(np.float32) / 32768

    def ask(self, text, seed):
        return post(self.url + "/v1/audio/speech", dict(input=text, voice=VOICE, language="Russian", response_format="wav", seed=seed, temperature=0.75,
                                                     subtalker_temperature=0.3, top_k=30, top_p=0.9, max_new_tokens=300), wait=40)


def words(t):
    return re.findall(r"[а-я]+", t.lower().replace("ё", "е"))


# Это распознавание пишет цифрами и латиницей: «пятьсот пять» как 505, «Эй-си Ди-си» как AC DC
SKIP = re.compile(r"\b\w{1,3}(?:-\w{1,3})+\b|\b(?:перв|втор|трет|нол|один|два|две|три|четыр|пят|шест|сем[ьи]|восем|девят|десят|двадцат|сорок|сто\b|двест|тысяч)\w*", re.I)


def missed(text, heard):
    """Какой доли русских слов не слышно. Названия на латинице распознавание пишет как хочет, их не считаем."""
    heard = re.sub(r"Продолжение следует\W*$|Субтитры .*$", "", heard)  # это распознавание добавляет от себя, в тишине
    a, b = words(SKIP.sub(" ", text)), "".join(words(heard))
    if not a:
        return 0.0
    # Границы слов не важны: «Нейрогонёк» распознаётся как «не роганек»
    near = lambda x: x in b or any(difflib.SequenceMatcher(None, x, b[i:i + len(x)]).ratio() > 0.7 for i in range(max(1, len(b) - len(x) + 1)))
    extra = max(0, len(re.findall(r"\w+", heard)) - len(re.findall(r"\w+", text)) - max(2, len(re.findall(r"[A-Za-z]+", text)) // 2))
    # Русскую подсказку оно может узнать и записать по-своему: «Фифти Сент» как 50 Cent
    foreign = lambda t: len(re.findall(r"[A-Za-z]+|\d+", t))
    lost = max(0, sum(not near(x) for x in a) - max(0, foreign(heard) - foreign(text)))
    return (lost + extra) / len(a)


def hear(x):
    line = b"neirogonek"
    part = lambda name, more="": b"--" + line + f'\r\nContent-Disposition: form-data; name="{name}"{more}\r\n\r\n'.encode()
    body = (part("model") + b"deepdml/faster-whisper-large-v3-turbo-ct2\r\n" + part("language") + b"ru\r\n" + part("file", '; filename="a.wav"') + wav(x) + b"\r\n--" + line + b"--\r\n")
    return json.loads(post(STT + "/v1/audio/transcriptions", body, "multipart/form-data; boundary=" + line.decode(), 40))["text"]


class Take:
    """Дубль и то, насколько он удался."""

    def __init__(self, text, x):
        if len(x) < 0.3 * RATE or not np.isfinite(x).all() or np.abs(x).max() < 0.02:
            raise ValueError("пустая запись")
        whole = len(x) < 23.9 * RATE  # дошли до предела движка: фраза оборвана
        self.x = clean(x)
        self.sec, self.hz, self.like = len(self.x) / RATE, pitch(self.x), ear.like(self.x)
        self.pace, self.miss, self.heard = len(text) / max(self.sec, 0.1), None, ""
        short = len(text) < 45  # короткую фразу проверка узнаёт хуже
        self.good = whole and self.like > LIKE - 0.1 * short and LOW - 10 * short < self.hz < HIGH + 15 * short and (9 if not short else 6) < self.pace < 18
        self.mark = -100 * (not whole) + 14 * self.like - 1.2 * abs(12 * np.log2(max(self.hz, 60) / 172)) + 0.35 * min(self.pace, 15.5)

    def listen(self, text):
        if self.miss is None:
            self.heard = hear(self.x)
            self.miss = missed(text, self.heard)
            self.mark -= 25 * self.miss
        return self.miss


class Studio:
    """Очередь дублей. Живые гости впереди записи впрок."""

    def __init__(self):
        self.jobs, self.count, self.lock = queue.PriorityQueue(), itertools.count(), threading.Lock()
        self.live, self.last = 0, 0.0  # сколько дублей ждут живые гости; когда гость приходил в последний раз
        for i in range(SEATS):
            threading.Thread(target=self.work, args=(i,), daemon=True).start()

    def work(self, seat):
        while True:
            job = self.jobs.get()
            careful, _, text, seed, till, done = job
            if careful and seat and time.time() - self.last < 120:
                self.jobs.put(job)  # гости рядом: запись впрок занимает только одно место
                time.sleep(0.2)
                continue
            try:
                if time.time() > till:
                    raise TimeoutError("гость уже не ждёт")
                done.set_result(engine.read(text, seed))
            except Exception as e:
                done.set_exception(e)
            finally:
                if not careful:
                    with self.lock:
                        self.live -= 1

    def takes(self, text, n, careful, till):
        fs = []
        with self.lock:
            if not careful:
                n = min(n, 2 if self.live < 2 * SEATS else 1)  # гостей много: каждому по одному дублю, зато без ожидания
                self.live += n
                self.last = time.time()
        for _ in range(n):
            fs.append(Future())
            k = next(self.count)
            self.jobs.put((careful, k, text, (time.time_ns() // 1000 + 7919 * k) % 2**31, till, fs[-1]))
        out = []
        for f in fs:
            try:
                out.append(Take(text, f.result(max(1, till - time.time() + 40))))
            except Exception as e:
                print("дубль:", repr(e), file=sys.stderr, flush=True)
        return out

    def piece(self, text, careful, till):
        if not careful:
            got = self.takes(text, 2, False, till)
            if not any(t.good for t in got) and till - time.time() > 7:
                got += self.takes(text, 2, False, till)
        else:
            got = []
            for i, n in enumerate((2, 2, 3, 3)):
                if time.time() > till:
                    break
                got += self.takes(text, n, True, till)
                for t in sorted((t for t in got if t.good), key=lambda t: -t.mark):
                    # Со второго захода прощаем одно слово: имена распознавание часто слышит по-своему
                    if t.listen(text) <= 0.08 or (i and t.miss * len(words(text)) < 1.1):
                        return t
            for t in got:
                t.listen(text)
            got = [t for t in got if t.miss <= 0.2 or t.miss * len(words(text)) < 2.1]  # запись останется навсегда: лучше никакой, чем с потерянными словами
        if not got:
            raise RuntimeError("ни одного годного дубля: " + text[:80])
        return max(got, key=lambda t: (t.good, t.mark))

    def say(self, text, careful=False):
        till = time.time() + (150 if careful else 12)  # сайт ждёт 170 и 15 секунд
        got = [self.piece(p, careful, till) for p in split(text)]
        gap, out = np.zeros(int(GAP * RATE), np.float32), []
        for t in got:
            out += [t.x * 10 ** ((-20 - loudness(t.x)) / 20), gap]  # куски одной громкости
        return np.concatenate(out[:-1]), got


def split(text):
    """Длинную реплику читаем кусками по целым предложениям."""
    out = []
    for s in re.split(r"(?<=[.!?…])\s+|(?<=[.!?…][»\"')])\s+", text):
        while len(s) > PIECE:  # предложение длиннее, чем движок читает за раз: режем по запятой или пробелу
            i = max(s.rfind(", ", 100, PIECE) + 1, 0) or max(s.rfind(" ", 100, PIECE), 0) or PIECE
            out.append(s[:i].strip())
            s = s[i:].strip()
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
            if not (ready.is_set() and engine.up.is_set()):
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
