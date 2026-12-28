import { keyEffect } from "./fx-keys.js";
import { cutEffect } from "./fx-cuts.js";
import { popEffect } from "./fx-pop.js";

const RATE = 22050;
const synth = new Map([
  ...["move", "ok", "back", "pause"].map((name) => [name, keyEffect]),
  ...["orbit", "cassette", "spark"].map((name) => [name, cutEffect]),
  ...["title", "sms", "stamp", "ride"].map((name) => [name, popEffect]),
]);

// Вызвать enable(true) внутри жеста. Пока звук не включали, контекста и буферов нет.
export function createPlayer() {
  const buffers = new Map();
  const slots = new Map();
  let context, output, nap, waking;
  let volume = 0.3;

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

  function play(name, signal, offset = 0) {
    const make = synth.get(name);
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
      let buffer = buffers.get(name);
      if (!buffer) {
        const data = make(name, RATE);
        // У бумажных ударов плотнее середина. Сводим их с более тихими перебивками.
        if (make === popEffect) for (let i = 0; i < data.length; i++) data[i] *= 0.64;
        buffer = context.createBuffer(1, data.length, RATE);
        buffer.getChannelData(0).set(data);
        buffers.set(name, buffer);
      }
      const elapsed = performance.now() - requested;
      if (elapsed > 70) return cancel();
      source = context.createBufferSource();
      source.buffer = buffer;
      source.onended = cancel;
      source.connect(output);
      // Стык заставки и удара важнее начала шороха. Щелчки кнопок звучат с первого семпла.
      source.start(0, make === keyEffect ? 0 : offset + elapsed / 1000);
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
