import { icon } from "./icons.js";

// Точки монтажа в личных записях: название, начало и длина (с), уровень относительно оригинала.
const videoAnswer = ["Табло", 0, 1.8, 0.45];
const scenes = {
  G0: ["Таймер", 0.99, 28.96, 0.8],
  "G0+": ["Верно", 0.045, 1.87, 0.78],
  G1: ["Вопрос", 0.055, 1.9, 0.62],
  G2: ["Реклама", 4.19, 1.94],
  G3: ["Вопрос", 0.055, 21.32, 0.5],
  G4: ["Табло"],
  G5: ["Верно"],
  G6: ["Вопрос", 8.67, 12.67, 0.5],
  G7: ["Таймер", 0.055, 29.9, 0.85],
  G8: videoAnswer,
  G9: ["Реклама", 0.025, 7.55],
  G10: videoAnswer,
  G11: ["Верно", 0, 1.6, 0.5],
  M4: videoAnswer,
  M5: videoAnswer,
};
const pads = { round: "G2", ask: "G3", answer: "G4", win: "G5", miss: "G7", end: "G9" };

export async function samples(root, player, listen, stop, reveal) {
  // На сетевой монитор не передаём ни список, ни сами файлы.
  if (!["localhost", "127.0.0.1"].includes(location.hostname)) return;
  const list = await fetch("/samples/index.json")
    .then((r) => r.json())
    .catch(() => []);
  if (!Array.isArray(list) || !list.length) return;
  const tracks = new Map(list.map((item, index) => [item.label, { ...item, index }]));
  const cache = new Map();
  let active, current;

  function paint(button, playing) {
    if (!button) return;
    button.setAttribute("aria-pressed", String(playing));
    if (button.dataset.fx) return;
    button.querySelector("svg").outerHTML = icon(playing ? "stop" : "play");
    button.title = playing ? "Остановить" : "Послушать";
  }

  function clear() {
    if (!active) return;
    active.controller.abort();
    paint(active.button, false);
    active = null;
    return true;
  }

  async function decode(index, signal) {
    if (cache.has(index)) return cache.get(index);
    const response = await fetch("/samples/" + index + ".mp3", { signal });
    if (!response.ok) throw new Error();
    const decoder = new OfflineAudioContext(1, 1, 22050);
    const buffer = await decoder.decodeAudioData(await response.arrayBuffer());
    if (!signal.aborted) {
      // Не держим всю библиотеку в памяти при проходе по кадрам.
      if (cache.size >= 2) cache.delete(cache.keys().next().value);
      cache.set(index, buffer);
    }
    return buffer;
  }

  function play([label, start = 0, duration, level = 1], button, animate, replay) {
    const { index, gain = 1, lead = 0 } = tracks.get(label);
    const controller = new AbortController();
    const { signal } = controller;
    active = { button, controller };
    paint(button, true);
    const ended = () => {
      if (!signal.aborted) clear();
    };
    const ready = decode(index, signal).catch(() => {
      if (signal.aborted) return;
      clear();
      if (button) button.title = "Не удалось открыть запись";
    });
    const fire = (buffer) => {
      if (buffer && !signal.aborted) player.playSample(buffer, { start, duration, gain: gain * level, ended });
    };
    if (!animate || !lead || !reveal(replay, { ready, fire }, lead)) ready.then(fire);
  }

  function buttonFor(cue, title, scene) {
    const button = document.createElement("button");
    button.innerHTML = icon("play");
    button.append(title);
    if (scene) button.className = "primary";
    else {
      const duration = document.createElement("small");
      duration.textContent = tracks.get(cue[0]).seconds.toFixed(1).replace(".", ",") + " с";
      button.append(duration);
    }
    paint(button, false);
    button.onclick = () => {
      const same = active?.button === button;
      stop();
      if (!same && listen()) play(cue, button, current === "G4", true);
    };
    return button;
  }
  const originals = root ? list.map(({ label }) => buttonFor([label], label)) : [];
  return {
    clear,
    complete: Object.values(scenes).every(([label]) => tracks.has(label)),
    show(scene) {
      if (!root || scene === current) return;
      current = scene;
      const cue = scenes[scene];
      root.hidden = !cue || !tracks.has(cue[0]);
      root.textContent = "";
      if (root.hidden) return;
      const title = { G2: "Рубрика", G9: "Финал" }[scene] || cue[0];
      root.append(buttonFor(cue, "Миллионер · " + title, true), ...originals);
    },
    scene(id, replay, animate) {
      const cue = scenes[id];
      if (!cue || !tracks.has(cue[0]) || !player.audible) return false;
      stop();
      play(cue, root?.firstElementChild, animate, replay);
      return true;
    },
    pad(button) {
      const cue = scenes[pads[button.dataset.fx]];
      if (!cue || !tracks.has(cue[0])) return false;
      const same = active?.button === button;
      stop();
      if (!same) play(cue, button);
      return true;
    },
  };
}
