"""Звук: чистка вдохов, радийная обработка, громкость и проверка, что дубль похож на ведущего."""
import subprocess

import kaldi_native_fbank as knf
import numpy as np
import onnxruntime as ort

RATE = 24000
STEP = 240  # 10 мс
# Как в радиостудии: низкий гул прочь, голос сжат и ровный, добавлены тело, разборчивость и воздух
RADIO = ("highpass=f=95,acompressor=threshold=-22dB:ratio=4:attack=4:release=90:makeup=5dB,"
         "equalizer=f=180:t=q:w=1:g=2,equalizer=f=3600:t=q:w=1.1:g=3,treble=g=2:f=9000")


def ffmpeg(data, *args, rate=RATE):
    cmd = ["ffmpeg", "-loglevel", "error", "-f", "f32le", "-ar", str(rate), "-ac", "1", "-i", "-", *args, "-"]
    return subprocess.run(cmd, input=np.asarray(data, np.float32).tobytes(), capture_output=True, check=True, timeout=30).stdout


def frames(x):
    """Громкость в дБ, голосистость от 0 до 1 и высота в Гц на каждые 10 мс."""
    n, w = len(x) // STEP, 960
    pad = np.concatenate([np.zeros(w // 2), x, np.zeros(w)])
    f = np.lib.stride_tricks.sliding_window_view(pad, w)[:: STEP][:n]
    f = f - f.mean(1, keepdims=True)
    db = 10 * np.log10((f**2).mean(1) + 1e-10)
    a = np.fft.irfft(np.abs(np.fft.rfft(f * np.hanning(w), 4096)) ** 2)
    k = a[:, 68:340].argmax(1) + 68
    return db, a[np.arange(n), k] / (a[:, 0] + 1e-9), RATE / k


def clean(x):
    """Убирает вдохи: тихие места без тона между словами. Паузы длиннее 0,32 с ужимает, края срезает."""
    db, v, _ = frames(x)
    n = len(db)
    ref = np.percentile(db[v > 0.5], 60) if (v > 0.5).any() else db.max()
    quiet = (v < 0.45) & (db < ref - 13) | (db < ref - 38)
    g, i = np.ones(n), 0
    while i < n:
        j = i
        while j < n and quiet[j]:
            j += 1
        if j == i:
            i += 1
            continue
        still = (db[i:j] < ref - 34).sum()
        # Короткое без тишины рядом это «ш» или «с», не вдох
        if j - i >= 28 or (j - i >= 12 and still >= 3) or (i == 0 and j - i >= 5):
            a, b = i + (10 if i else 0), j - (9 if j < n else 0)
            if i == 0 and still < 3:
                b = j - 18  # тишины перед словом нет: это может быть глухое «с» или «ш», не режем вплотную
            if b > a and not db[a:b].max() > ref - 14:
                g[a:b] = 0
        i = j
    k = np.repeat(g, STEP)
    k = np.concatenate([k, np.full(len(x) - len(k), k[-1])])
    s = np.hanning(960)
    y = x * np.convolve(k, s / s.sum(), "same")[: len(x)]
    z = np.array([np.abs(y[q * STEP:q * STEP + STEP]).max() < 1e-3 for q in range(n)])
    out, i = [], 0
    while i < n:
        j = i
        while j < n and z[j] == z[i]:
            j += 1
        m = min(j - i, 3 if i == 0 or j == n else 32) if z[i] else j - i
        out.append(y[(j - m) * STEP:j * STEP] if i == 0 else y[i * STEP:(i + m) * STEP])
        i = j
    return np.concatenate(out).astype(np.float32)


def pitch(x):
    """Средняя высота голоса, Гц."""
    db, v, hz = frames(x)
    ok = (v > 0.5) & (db > db.max() - 25)
    return float(np.median(hz[ok])) if ok.sum() > 20 else 0.0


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


def mp3(x):
    """Радийная обработка, −16 LUFS, ровно 64 кбит/с: по размеру файла сайт считает длину."""
    y = np.frombuffer(ffmpeg(x, "-af", RADIO, "-f", "f32le"), np.float32)
    return ffmpeg(y, "-af", f"volume={-16 - loudness(y):.2f}dB,alimiter=limit=0.84:level=0", "-b:a", "64k", "-f", "mp3")


def wav(x):
    return ffmpeg(x, "-ar", "16000", "-f", "wav")


class Ear:
    """Узнаёт ведущего: близость записи к его голосу, от −1 до 1. WeSpeaker VoxCeleb ResNet34-LM, CC BY 4.0."""

    def __init__(self, model, voice):
        o = ort.SessionOptions()
        o.intra_op_num_threads = 2
        self.model = ort.InferenceSession(model, o, providers=["CPUExecutionProvider"])
        self.voice = np.load(voice)

    def like(self, x):
        pcm = np.frombuffer(ffmpeg(x, "-ar", "16000", "-f", "s16le"), "<i2").astype(np.float32)
        opt = knf.FbankOptions()
        opt.frame_opts.samp_freq = 16000
        opt.frame_opts.dither = 0
        opt.mel_opts.num_bins = 80
        bank = knf.OnlineFbank(opt)
        bank.accept_waveform(16000, pcm.tolist())
        bank.input_finished()
        if bank.num_frames_ready < 20:
            return -1.0
        f = np.stack([bank.get_frame(i) for i in range(bank.num_frames_ready)])
        e = self.model.run(["embs"], {"feats": (f - f.mean(0))[None]})[0][0]
        return float(e @ self.voice / (np.linalg.norm(e) + 1e-9))
