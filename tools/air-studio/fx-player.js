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
  ...["land", "sms", "stamp", "ride"].map((name) => [name, popEffect]),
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

  function play(name, signal, offset = 0, quiet = false) {
    if (name === "answer") name = answer[0];
    if (name === "win") name = choice;
    // У прикреплённого для сравнения фрагмента уже есть буфер. В банк эффектов он не попадает.
    const sample = typeof name !== "string" && name;
    const make = sample ? answerEffect : synth.get(name);
    if (!make || !context || !volume || document.hidden || signal?.aborted) return;
    // Одна кнопка, одна перебивка, один титр. Даже пока контекст просыпается.
    slots.get(make)?.cancel();
    const requested = performance.now();
    let source, deadline;
    function cancel() {
      clearTimeout(deadline);
      slots.delete(make);
      signal?.removeEventListener("abort", cancel);
      if (source) {
        source.onended = null;
        source.stop();
        source.disconnect();
      }
    }
    function start() {
      if (source || context.state !== "running") return;
      clearTimeout(deadline);
      if (performance.now() - requested > 70) return cancel();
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
      if (elapsed > 70) return cancel();
      source = context.createBufferSource();
      source.buffer = buffer;
      source.onended = cancel;
      source.connect(output);
      // У короткого звона важна атака, у перебивки — совпадение с кадром.
      source.start(0, make === chimeEffect || make === answerEffect ? 0 : offset + elapsed / 1000);
    }
    slots.set(make, { start, cancel, playing: () => !!source });
    if (context.state !== "running") deadline = setTimeout(cancel, 70);
    signal?.addEventListener("abort", cancel, { once: true });
    wake();
    start();
  }

  return {
    enable,
    play,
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
