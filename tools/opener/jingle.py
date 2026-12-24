"""Позывные канала: те же ноты, что в app/web/sound.ts (ident). jingle.py куда.wav, начало на склейке с полотном."""
import sys, wave
import numpy as np
from timing import FPS, HIT, N
SR, h, END = 48000, HIT/FPS, N/FPS
t = np.arange(int(END*SR))/SR; out = np.zeros_like(t)
def note(dst, f, at, length, gain, tri=False):
    m = (t >= at) & (t < at+length); x = t[m]-at
    env = np.where(x < .015, x/.015*gain, gain*(.0001/gain)**((x-.015)/(length-.015)))
    s = np.sin(2*np.pi*f*x); dst[m] += env*(2/np.pi*np.arcsin(s) if tri else s)
def bell(dst, f, at, length, gain):
    note(dst, f, at, length, gain); note(dst, f*2.76, at, length/1.66, gain*.35); note(dst, f*5.4, at, length/2.32, gain*.12)
# Взмах: шум через полосовой фильтр, частота едет вверх
n = int(1.6*SR); x = np.arange(n)/SR; f = 180*(2600/180)**(x/1.6); g = 2*np.sin(np.pi*f/SR); r = np.random.default_rng(3).uniform(-1, 1, n)
lo = bp = 0.; w = np.empty(n)
for i in range(n):
    hi = r[i]-lo-bp/1.2; bp += g[i]*hi; lo += g[i]*bp; w[i] = bp/1.2
env = np.interp(x, [0, .72, 1.6], [0, .3, 0]); k = int(h*SR); out[k:k+n] += w*env
for f in (196, 294, 392): note(out, f, h+1.25, 2.4, .11, True)
for i, f in enumerate((784, 988, 1175, 1568, 2349)): bell(out, f, h+1.3+i*.13, 2.2, .075)
mix = out*1.35; mix *= np.clip((t[-1]-t)/.25, 0, 1)
print("пик", round(float(np.abs(mix).max()), 2)); mix = np.clip(mix, -.98, .98)
with wave.open(sys.argv[1], "wb") as o:
    o.setnchannels(2); o.setsampwidth(2); o.setframerate(SR); o.writeframes(np.repeat(np.int16(mix*32767), 2).tobytes())
