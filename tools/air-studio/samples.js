import { icon } from "./icons.js";

// Личные записи доступны только редактору. Декодируем одну по нажатию.
export function samples(root, listen, play, stop) {
  let active, end, catalog, current;
  function paint(button, playing) {
    button.setAttribute("aria-pressed", String(playing));
    button.querySelector("svg").outerHTML = icon(playing ? "stop" : "play");
    button.title = playing ? "Остановить" : "Послушать";
  }
  function clear() {
    clearTimeout(end);
    if (!active) return;
    active.controller.abort();
    paint(active.button, false);
    active = null;
    return true;
  }
  function buttonFor({ label, seconds, gain = 1, lead = 0 }, index) {
    const button = document.createElement("button");
    const duration = document.createElement("small");
    const length = seconds.toFixed(1).replace(".", ",") + " с";
    duration.textContent = length;
    button.innerHTML = icon("play");
    button.append(label, duration);
    paint(button, false);
    button.onclick = async () => {
      const same = active?.button === button;
      stop();
      if (same || !listen()) return;
      duration.textContent = length;
      const controller = new AbortController();
      const { signal } = controller;
      active = { button, controller };
      paint(button, true);
      try {
        const response = await fetch("/samples/" + index + ".mp3", { signal });
        if (!response.ok) throw new Error();
        const decoder = new OfflineAudioContext(1, 1, 22050);
        const data = await decoder.decodeAudioData(await response.arrayBuffer());
        if (signal.aborted) return;
        for (let channel = 0; channel < data.numberOfChannels; channel++) {
          const samples = data.getChannelData(channel);
          for (let i = 0; i < samples.length; i++) samples[i] *= gain;
        }
        const delay = play(data, lead);
        end = setTimeout(clear, data.duration * 1000 + delay);
      } catch {
        if (signal.aborted) return;
        clear();
        button.title = "Не удалось открыть запись";
        duration.textContent = "Нет файла";
      }
    };
    return button;
  }
  return {
    clear,
    async show(scene) {
      current = scene;
      root.hidden = true;
      if (!["G3", "G4", "G5"].includes(scene)) return;
      catalog ??= fetch("/samples/index.json")
        .then((r) => r.json())
        .then((list) => root.append(...list.map(buttonFor)));
      try {
        await catalog;
        if (current === scene) root.hidden = !root.querySelector("button");
      } catch {
        catalog = null;
      }
    },
  };
}
