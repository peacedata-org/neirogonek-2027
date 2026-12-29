"""Локальный отбор песен: http://localhost:2027. У предложений свои отметки, отдельно от эфира."""
import json, os, pathlib, re, secrets, shutil, subprocess, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote
D = pathlib.Path(__file__).resolve().parent
OUT, BACKUPS, PORT = D / "playlist.json", D.parents[1] / "data/playlist-backups", 2027
HOSTS = {f"127.0.0.1:{PORT}", f"localhost:{PORT}"}
CLIPS = D.parents[1] / "data/clips"
PICKS = CLIPS.parent / "playlist-picks.json"
VERSIONS = CLIPS.parent / "playlist-versions.json"
LOCAL = CLIPS.parent / "playlist-files"
POSTERS = CLIPS.parent / "playlist-posters"
WEB = D.parents[1] / "app/web"
ASSETS = {
    "/picker.css": (D / "picker.css", "text/css"),
    "/picker.js": (D / "picker.js", "text/javascript"),
    "/logo.svg": (WEB / "brand/logo-still.svg", "image/svg+xml"),
    "/icon.svg": (WEB / "brand/icon.svg", "image/svg+xml"),
    "/hat.svg": (WEB / "hello/hat-1.svg", "image/svg+xml"),
    "/dela-cyr.woff2": (WEB / "hello/dela-400-cyrillic.woff2", "font/woff2"),
    "/dela-lat.woff2": (WEB / "hello/dela-400-latin.woff2", "font/woff2"),
    "/golos.woff2": (WEB / "fonts/golos.woff2", "font/woff2"),
    "/sofia.woff2": (WEB / "fonts/sofia.woff2", "font/woff2"),
}
PREFETCH = "--prefetch" in sys.argv
save_lock, cond = threading.Lock(), threading.Condition()
queue, active, failed = [], set(), {}

def choices():
    rows = []
    videos = json.loads((D / "versions.json").read_text())
    for line in (D / "picks.txt").read_text().splitlines():
        if not line: continue
        year, artist, title, section, ref, note, *variant = line.split("|")
        key = f"{artist} — {title}"
        options = videos.get(key, [{"id": ref, "title": key}])
        for path in sorted((LOCAL / ref).glob("*.mp4")):
            if re.fullmatch(r"[\w-]{11}", path.stem):
                name = path.with_suffix(".txt")
                options.append(dict(id=path.stem, local=True, title=name.read_text() if name.is_file() else "С диска"))
        rows.append(dict(id=key, year=int(year), artist=artist, videos=options,
                         title=title, section=section, ref=ref, note=note,
                         variant=variant[0] if variant else ""))
    return rows

def read_map(path):
    return json.loads(path.read_text()) if path.exists() else {}

def remember(path, key, value):
    data = read_map(path)
    if value: data[key] = value
    else: data.pop(key, None)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2))
    os.replace(tmp, path)

def want(ids, now=False):
    """Новая очередь вместо прежней. now: первый клип выбран на странице, качаем его сразу, не дожидаясь места."""
    with cond:
        todo = [i for i in dict.fromkeys(ids) if i not in active and not (CLIPS / f"{i}.mp4").exists()]
        if now and ids[0] in todo:
            failed.pop(ids[0], None); active.add(ids[0]); todo.remove(ids[0])
            threading.Thread(target=run, args=(ids[0],), daemon=True).start()
        queue[:] = [i for i in todo if i not in failed]
        cond.notify_all()

def run(i):
    err = download(i)
    with cond:
        active.discard(i)
        if err: failed[i] = err; print("не скачался", i, err, flush=True)

def worker():
    while True:
        with cond:
            while not queue: cond.wait()
            i = queue.pop(0)
            if i in active or (CLIPS / f"{i}.mp4").exists(): continue
            active.add(i)
        run(i)

def start_order():
    """Порядок при запуске: от первой неразобранной песни и далее по кругу. Сначала выбранные версии, потом остальные."""
    st = json.loads(OUT.read_text()).get("state", {}) if OUT.exists() else {}
    votes, alt = st.get("votes", {}), st.get("alt", {})
    songs = json.loads((D / "index.html").read_text().split("const SONGS=", 1)[1].split(";\n", 1)[0]) + st.get("own", [])
    k = next((n for n, s in enumerate(songs) if s["id"] not in votes), 0)
    songs = [s for s in songs[k:] + songs[:k] if s.get("videos") and votes.get(s["id"]) != "no"]
    chosen = [s["videos"][alt.get(s["id"], 0) % len(s["videos"])]["id"] for s in songs]
    return chosen + [v["id"] for s in songs for v in s["videos"]]

def download(i):
    tmp = CLIPS / "tmp" / i
    tmp.mkdir(parents=True, exist_ok=True)
    env = {k: v for k, v in os.environ.items() if not k.lower().endswith("_proxy")}  # без прокси
    try:
        r = subprocess.run(["uvx", "--with", "yt-dlp[default]", "yt-dlp", "--proxy", "", "-q", "--no-warnings", "--no-playlist", "--js-runtimes", "node",
            "-f", "bv*[height<=480][vcodec^=avc1]+ba[ext=m4a]/b[height<=480]", "--merge-output-format", "mp4", "--ppa", "Merger:-movie_timescale 1000 -movflags +faststart",
            "-o", str(tmp / "clip.%(ext)s"), "--", f"https://www.youtube.com/watch?v={i}"], env=env, capture_output=True, text=True, timeout=240)
        if r.returncode or not (tmp / "clip.mp4").exists(): return (r.stderr.strip() or "нет файла")[-300:]
        os.replace(tmp / "clip.mp4", CLIPS / f"{i}.mp4")
    except Exception as e: return str(e)[:300]
    finally: shutil.rmtree(tmp, ignore_errors=True)

class H(BaseHTTPRequestHandler):
    def add_video(self, ref):
        """Файлы для сравнения храним отдельно от готовых клипов эфира."""
        if not any(s["ref"] == ref for s in choices()): return self.reply(404)
        size = self.headers.get("Content-Length", "")
        if not size.isdecimal() or not 12 <= int(size) <= 1024**3: return self.reply(413)
        start = self.rfile.read(12)
        if start[4:8] != b"ftyp": return self.reply(415)
        folder = LOCAL / ref
        folder.mkdir(parents=True, exist_ok=True)
        key = secrets.token_urlsafe(8)
        title = unquote(self.headers.get("X-Name", ""))[:180] or "С диска"
        tmp = folder / (key + ".tmp")
        try:
            with tmp.open("xb") as f:
                f.write(start)
                left = int(size) - len(start)
                while left:
                    chunk = self.rfile.read(min(262144, left))
                    if not chunk: return self.reply(400)
                    f.write(chunk)
                    left -= len(chunk)
            tmp.with_suffix(".txt").write_text(title)
            os.replace(tmp, tmp.with_suffix(".mp4"))
        finally:
            tmp.unlink(missing_ok=True)
        self.reply(201, json.dumps(dict(id=key, title=title, local=True)).encode())

    def reply(self, code, body=b"", kind="application/json", **headers):
        self.send_response(code)
        for k, v in {"Content-Type": kind + "; charset=utf-8", "Content-Length": str(len(body)), "Cache-Control": "no-store", **headers}.items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)
    def clip(self, f):
        size, a, b = f.stat().st_size, 0, None
        m = re.fullmatch(r"bytes=(\d*)-(\d*)", self.headers.get("Range") or "")
        if m and (m[1] or m[2]):
            a = int(m[1]) if m[1] else max(0, size - int(m[2]))
            b = min(int(m[2]), size - 1) if m[1] and m[2] else size - 1
            if a > b: return self.reply(416, **{"Content-Range": f"bytes */{size}"})
        self.send_response(200 if b is None else 206)
        if b is None: b = size - 1
        else: self.send_header("Content-Range", f"bytes {a}-{b}/{size}")
        for k, v in {"Content-Type": "video/mp4", "Accept-Ranges": "bytes", "Content-Length": str(b - a + 1)}.items(): self.send_header(k, v)
        self.end_headers()
        try:
            with f.open("rb") as h:
                h.seek(a); left = b - a + 1
                while left and (chunk := h.read(min(262144, left))): self.wfile.write(chunk); left -= len(chunk)
        except (BrokenPipeError, ConnectionResetError): pass
    def do_GET(self):
        host = self.headers.get("Host")
        if host not in HOSTS: return self.reply(403)
        if self.path == "/" and host.startswith("127."):
            return self.reply(302, Location=f"http://localhost:{PORT}/")
        if self.path == "/": return self.reply(200, (D / "index.html").read_bytes(), "text/html")
        if self.path in ASSETS:
            path, kind = ASSETS[self.path]
            return self.reply(200, path.read_bytes(), kind)
        if self.path == "/picks":
            draft = dict(songs=choices(), votes=read_map(PICKS), selected=read_map(VERSIONS))
            return self.reply(200, json.dumps(draft, ensure_ascii=False).encode())
        if m := re.fullmatch(r"/local/([\w-]{11})/([\w-]{11})", self.path):
            f = LOCAL / m[1] / (m[2] + ".mp4")
            return self.clip(f) if f.is_file() else self.reply(404)
        if m := re.fullmatch(r"/poster/([\w-]{11})", self.path):
            for folder in (POSTERS, CLIPS.parent / "covers"):
                f = folder / (m[1] + ".jpg")
                if f.is_file(): return self.reply(200, f.read_bytes(), "image/jpeg", **{"Cache-Control": "private, max-age=86400"})
            return self.reply(404)
        if self.path == "/state": return self.reply(200, OUT.read_bytes() if OUT.exists() else b"{}")
        if self.path == "/clips":
            with cond: q = {"ready": [f.stem for f in CLIPS.glob("*.mp4")], "failed": failed, "left": len(queue) + len(active), "prefetch": PREFETCH}
            return self.reply(200, json.dumps(q).encode())
        if m := re.fullmatch(r"/karaoke/([\w-]{11})", self.path):
            f = D.parents[1] / "data/karaoke" / f"{m[1]}.json"
            return self.reply(200, f.read_bytes()) if f.exists() else self.reply(404)
        m = re.fullmatch(r"/clip/([\w-]{11})", self.path)
        if m and (f := CLIPS / f"{m[1]}.mp4").exists(): return self.clip(f)
        self.reply(404)
    def do_PUT(self):
        origin = (self.headers.get("Origin") or "").removeprefix("http://")
        if self.headers.get("Host") not in HOSTS or origin not in HOSTS: return self.reply(403)
        if m := re.fullmatch(r"/local/([\w-]{11})", self.path):
            return self.add_video(m[1])
        if self.path not in ("/state", "/want", "/picks"): return self.reply(404)
        n = int(self.headers.get("Content-Length") or 0)
        if n > 5_000_000: return self.reply(413)
        if self.path == "/picks":
            try: change = json.loads(self.rfile.read(n))
            except ValueError: return self.reply(400)
            if not isinstance(change, dict): return self.reply(400)
            song = next((s for s in choices() if s["id"] == change.get("id")), None)
            if (not song or not {"vote", "video"}.intersection(change)
                    or change.get("vote") not in ("must", "yes", "no", None)
                    or ("video" in change and not any(v["id"] == change["video"] for v in song["videos"]))):
                return self.reply(400)
            with save_lock:
                if "video" in change: remember(VERSIONS, song["id"], change["video"])
                if "vote" in change: remember(PICKS, song["id"], change["vote"])
            return self.reply(204)
        if self.path == "/want":
            if not PREFETCH: return self.reply(403)
            try: ids = json.loads(self.rfile.read(n)); assert ids and all(re.fullmatch(r"[\w-]{11}", i) for i in ids)
            except Exception: return self.reply(400)
            want(ids, now=True); return self.reply(204)
        try: data = json.loads(self.rfile.read(n)); votes = data["state"]["votes"]; assert isinstance(data["songs"], list)
        except Exception: return self.reply(400)
        with save_lock:
            if OUT.exists() and set(json.loads(OUT.read_text())["state"]["votes"]) - set(votes):  # отметка пропала: оставить копию
                BACKUPS.mkdir(parents=True, exist_ok=True)
                shutil.copy(OUT, BACKUPS / f"playlist-{time.time_ns()}.json")
            tmp = OUT.with_suffix(".tmp")
            tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2))
            os.replace(tmp, OUT)
        self.reply(204)
    def log_message(self, *a): pass

if __name__ == "__main__":
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), H)
    if PREFETCH:
        shutil.rmtree(CLIPS / "tmp", ignore_errors=True); CLIPS.mkdir(parents=True, exist_ok=True)
        want(start_order())
        for _ in range(3): threading.Thread(target=worker, daemon=True).start()
    print(f"Открывайте http://localhost:{PORT}", flush=True)
    try: srv.serve_forever()
    except KeyboardInterrupt: print("\nОстановлено")
