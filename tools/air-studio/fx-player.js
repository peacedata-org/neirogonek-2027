import { chimes, gameSounds, chimeEffect } from "./fx-chimes.js";
import { cutEffect } from "./fx-cuts.js";
import { popEffect } from "./fx-pop.js";
import { percussion, answerCues } from "./fx-percussion.js";
import { brass } from "./fx-brass.js";

const RATE = 22050;
const answerEffect = (name, rate) => (name === "brass" ? brass(rate) : percussion(name === "drum", rate));
const synth = new Map([
  ...[...chimes, ...gameSounds].map(([name]) => [name, chimeEffect]),
  ["ok", chimeEffect],
  ...answerCues.map(([name]) => [name, answerEffect]),
  ...["orbit", "cassette", "spark"].map((name) => [name, cutEffect]),
  ["sms", popEffect],
  ["click", popEffect],
]);

// Вызвать enable(true) внутри жеста. Пока звук не включали, контекста и буферов нет.
export function createPlayer() {
  const buffers = new Map();
  const slots = new Map();
  let context, output, nap, waking;
  let volume = 0.3;
  let answer = answerCues[0];
  let choice = chimes[0][0],
    lastGame = -Infinity;

  function stop() {
    for (const slot of slots.values()) slot.cancel();
  }

  function rest() {
    if (context && !slots.size && context.state === "running") context.suspend().catch(() => {});
  }

  function hide() {
    if (!document.hidden) return;
    stop();
    rest();
  }

  function close() {
    stop();
    clearTimeout(nap);
    if (!context) return;
    document.removeEventListener("visibilitychange", hide);
    window.removeEventListener("pagehide", close);
    context.onstatechange = null;
    output?.disconnect();
    context.close().catch(() => {});
    context = output = waking = undefined;
  }

  function wake() {
    if (context.state !== "running" && waking !== context) {
      const current = (waking = context);
      current
        .resume()
        .catch(() => {})
        .finally(() => {
          if (waking === current) waking = undefined;
        });
    }
    clearTimeout(nap);
    nap = setTimeout(rest, 4000);
  }

  function enable(value) {
    if (!value) {
      close();
      return false;
    }
    if (document.hidden) return false;
    try {
      if (!context) {
        const Audio = window.AudioContext || window.webkitAudioContext;
        context = new Audio({ latencyHint: "interactive" });
        output = context.createGain();
        output.gain.value = volume;
        output.connect(context.destination);
        context.onstatechange = () => {
          if (context.state !== "running") {
            for (const slot of slots.values()) if (slot.playing()) slot.cancel();
            return;
          }
          if (document.hidden) return hide();
          for (const slot of slots.values()) slot.start();
        };
        document.addEventListener("visibilitychange", hide);
        window.addEventListener("pagehide", close);
      }
      wake();
      return true;
    } catch {
      close();
      return false;
    }
  }

  const audible = () => !!context && context.state !== "closed" && volume > 0 && !document.hidden;

  function playSample(buffer, { start = 0, duration, gain = 1, voice, enter, delay = 0, ended } = {}) {
    const available = buffer?.duration - start;
    const length = Math.min(duration ?? available, available);
    if (
      !Number.isFinite(start) ||
      start < 0 ||
      !Number.isFinite(length) ||
      length <= 0 ||
      !Number.isFinite(gain) ||
      gain <= 0
    )
      return ended?.();
    play(buffer, undefined, 0, false, { start, length, gain, voice, enter, delay, ended, trimmed: length < available });
  }

  function play(name, signal, offset = 0, quiet = false, clip) {
    if (name === "answer") name = answer[0];
    if (name === "win") name = choice;
    // У прикреплённого для сравнения фрагмента уже есть буфер. В банк эффектов он не попадает.
    const sample = typeof name !== "string" && name;
    const make = sample ? answerEffect : synth.get(name);
    if (!make || !audible() || signal?.aborted) return clip?.ended?.();
    // Одна кнопка, одна перебивка, один титр. Даже пока контекст просыпается.
    slots.get(make)?.cancel();
    // Обработчик окончания мог сменить сцену, запустить следующий звук или выключить всё.
    if (slots.has(make) || !audible() || signal?.aborted) return clip?.ended?.();
    const requested = performance.now();
    const timeout = name === "click" ? Math.max(250, offset * 1000) : 70;
    let source, deadline, level, host, bed;
    const slot = { start, cancel, playing: () => !!source };
    function cancel() {
      if (slots.get(make) !== slot) return;
      clearTimeout(deadline);
      slots.delete(make);
      signal?.removeEventListener("abort", cancel);
      if (source) {
        source.onended = null;
        source.stop();
        source.disconnect();
      }
      level?.disconnect();
      if (host) {
        host.onended = null;
        host.stop();
        host.disconnect();
        bed.disconnect();
      }
      // Запись может быть длиннее таймера засыпания.
      if (sample && !slots.size) {
        clearTimeout(nap);
        nap = setTimeout(rest, 4000);
      }
      clip?.ended?.();
    }
    function start() {
      if (slots.get(make) !== slot || source || context.state !== "running") return;
      if (!audible()) return cancel();
      clearTimeout(deadline);
      if (performance.now() - requested > timeout) return cancel();
      const key = quiet ? name + ":clip" : name;
      let buffer = sample || buffers.get(key);
      if (!buffer) {
        const data = make(name, RATE);
        if (quiet) for (let i = 0; i < data.length; i++) data[i] *= 0.5;
        buffer = context.createBuffer(1, data.length, RATE);
        buffer.getChannelData(0).set(data);
        buffers.set(key, buffer);
      }
      const elapsed = performance.now() - requested;
      if (elapsed > timeout) return cancel();
      const node = context.createBufferSource();
      try {
        node.buffer = buffer;
        node.onended = cancel;
        if (clip) {
          // Один исходный буфер на все сцены: края и громкость меняем только для этого источника.
          const { start, length, gain, trimmed, voice, enter } = clip;
          const now = context.currentTime + clip.delay;
          level = context.createGain();
          level.gain.setValueAtTime(start ? 0 : gain, now);
          if (start) level.gain.linearRampToValueAtTime(gain, now + Math.min(0.008, length / 4));
          if (trimmed) {
            level.gain.setValueAtTime(gain, now + length - Math.min(0.12, length / 3));
            level.gain.linearRampToValueAtTime(0, now + length);
          }
          if (voice) {
            // Обе дорожки на одних часах. Удар остаётся слышен, к первому слову фон уже стих.
            const at = now + enter;
            const end = at + voice.duration;
            bed = context.createGain();
            bed.gain.setValueAtTime(1, at - 0.18);
            bed.gain.linearRampToValueAtTime(0.18, at);
            bed.gain.setValueAtTime(0.18, end);
            if (end + 0.7 < now + length) bed.gain.linearRampToValueAtTime(1, end + 0.5);
            level.connect(bed);
            bed.connect(output);
            host = context.createBufferSource();
            host.buffer = voice;
            host.connect(output);
            if (end > now + length) {
              node.onended = null;
              host.onended = cancel;
            }
            host.start(at);
          } else level.connect(output);
          node.connect(level);
          node.start(now, start, length);
        } else if (name === "click") {
          // Отложенный старт без тишины в буфере: при смене сцены stop() отменит и ожидающий щелчок.
          node.connect(output);
          node.start(context.currentTime + Math.max(0, offset - elapsed / 1000));
        } else {
          node.connect(output);
          // У короткого звона важна атака, у перебивки — совпадение с кадром.
          node.start(0, make === chimeEffect || make === answerEffect ? 0 : offset + elapsed / 1000);
        }
        source = node;
      } catch {
        node.onended = null;
        node.disconnect();
        cancel();
      }
    }
    slots.set(make, slot);
    if (context.state !== "running") deadline = setTimeout(cancel, timeout);
    signal?.addEventListener("abort", cancel, { once: true });
    wake();
    start();
  }

  return {
    enable,
    play,
    playSample,
    get audible() {
      return audible();
    },
    stop,
    get answer() {
      return answer;
    },
    selectAnswer(name) {
      answer = answerCues.find(([id]) => id === name) || answerCues[0];
    },
    get choice() {
      return choice;
    },
    select(name) {
      if (chimes.some(([id]) => id === name)) choice = name;
    },
    game(name, overClip) {
      const now = performance.now();
      if (now - lastGame < 500 && name !== "win" && name !== "end") return;
      lastGame = now;
      play(name, undefined, 0, overClip);
    },
    volume(value) {
      volume = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
      if (output) output.gain.value = volume;
      if (!volume) {
        stop();
        rest();
      }
    },
  };
}
