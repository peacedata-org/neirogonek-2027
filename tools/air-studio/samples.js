import { icon } from "./icons.js";
import { answerFilm } from "./answer-film.js";

export const isReveal = (scene) => scene === "G4" || scene === "G6+";

// Точки монтажа в личных записях: название, начало и длина (с), уровень относительно оригинала.
const scenes = {
  G0: ["Таймер", 0.99, 28.96, 0.8],
  "G0+": ["Верно", 0.045, 1.87, 0.78],
  G2: ["Реклама", 4.19, 1.94],
  G3: ["Вопрос", 0.055, 21.32, 0.5],
  G4: ["Табло"],
  G5: ["Верно"],
  G6: ["Вопрос", 8.67, 12.67, 0.5],
  "G6+": ["Табло"],
  G9: ["Реклама", 0.025, 7.55],
};
const pads = { round: "G2", ask: "G3", answer: "G4", win: "G5", miss: "G0", end: "G9" };
// От начала отбивки, в секундах. Сначала даём прозвучать удару на ответе и очке.
const entrance = {
  G0: 0.45,
  "G0+": 0.94,
  G2: 2.1,
  G3: 0.45,
  G4: 0.98,
  G5: 0.94,
  G6: 0.45,
  "G6+": 0.98,
  G9: 1.24,
  G11: 0.94,
};

// На G0 тиканье продолжается и после короткого комментария.
function showReply(doc, delay, duration, signal) {
  const tv = doc.getElementById("tv");
  const caption = tv.querySelector(".collect-reply");
  if (!caption) return;
  const hide = () => {
    tv.classList.remove("talk");
    caption.classList.remove("on");
  };
  const start = setTimeout(() => {
    tv.classList.add("talk");
    caption.classList.add("on");
  }, delay * 1000);
  const end = setTimeout(hide, (delay + duration) * 1000);
  signal.addEventListener(
    "abort",
    () => {
      clearTimeout(start);
      clearTimeout(end);
      hide();
    },
    { once: true },
  );
}

export async function samples(root, player, listen, stop, reveal) {
  // На сетевой монитор не передаём ни список, ни сами файлы.
  if (!["localhost", "127.0.0.1"].includes(location.hostname)) return;
  const catalog = (name) =>
    fetch("/samples/" + name + ".json")
      .then((r) => r.json())
      .catch(() => []);
  const [list, voices] = await Promise.all([catalog("index"), catalog("voice")]);
  if (!Array.isArray(list)) return;
  const tracks = new Map(list.map((item, index) => [item.label, { ...item, index }]));
  const cache = new Map();
  let active, current, screen, film;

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

  function play(cue, button, animate, replay, scene) {
    const [label, start = 0, duration, level = 1] = cue || [];
    const onlyHost = scene === "G3" && clip.checked;
    const withVoice = voices.includes(scene) && (film ? scene === "G11" : host.checked);
    if (onlyHost && !withVoice) return;
    const { index, gain = 1, lead = 0 } = tracks.get(label) || {};
    const controller = new AbortController();
    const { signal } = controller;
    active = { button, controller };
    paint(button, true);
    const finish = () => {
      if (!signal.aborted) clear();
    };
    const movie = film && scene ? answerFilm(screen, scene, signal, finish) : null;
    const ended = movie ? () => movie.duck(false) : finish;
    const skipEffect = onlyHost || !!movie;
    const speech = withVoice ? decode(scene, signal).catch(() => null) : null;
    const ready = Promise.all([skipEffect ? null : decode(index, signal), speech, movie?.ready]).catch(() => {
      if (signal.aborted) return;
      clear();
      if (button) button.title = "Не удалось открыть запись";
    });
    const fire = (pair) => {
      if (!pair || signal.aborted) return;
      const [buffer, voice] = pair;
      if (withVoice && !voice) switcher.title = "Реплика недоступна";
      if (withVoice && (scene === "G0" || scene === "G0+"))
        showReply(screen, entrance[scene], voice?.duration ?? 3.5, signal);
      if (movie && voice) {
        const timer = setTimeout(() => movie.duck(true), (entrance[scene] - 0.1) * 1000);
        signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
      }
      if (skipEffect) {
        if (voice) player.playSample(voice, { delay: entrance[scene], ended });
        else ended();
        return;
      }
      player.playSample(buffer, { start, duration, gain: gain * level, voice, enter: entrance[scene], ended });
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
      if (same || !listen()) return;
      if (scene === "G3" && clip.checked) host.checked = true;
      play(cue, button, isReveal(current), true, scene);
    };
    return button;
  }
  const switcher = document.createElement("label");
  const host = document.createElement("input");
  host.type = "checkbox";
  host.id = "withHost";
  switcher.append(host, "С Аркадием");
  // На G3 фоновый клип показан стоп-кадром. Примеряем оба варианта звука.
  const clipSwitch = document.createElement("label");
  const clip = document.createElement("input");
  clip.type = "checkbox";
  clip.id = "withClip";
  clip.checked = true;
  clipSwitch.append(clip, "Клип играет");
  clipSwitch.title = "При звучащем клипе убираем подложку вопроса. В редакторе клип показан стоп-кадром.";
  function questionMode() {
    const button = root.firstElementChild;
    button.lastChild.textContent = clip.checked ? "Только голос" : "Миллионер · Вопрос";
    button.hidden = clip.checked && !voices.includes("G3");
  }
  function replay() {
    stop();
    if (current === "G3") {
      questionMode();
      if (clip.checked && !host.checked) return;
    }
    if (listen()) play(scenes[current], root.firstElementChild, isReveal(current), true, current);
  }
  for (const option of [host, clip]) option.onchange = replay;
  const originals = root ? list.map(({ label }) => buttonFor([label], label)) : [];
  return {
    clear,
    complete: Object.values(scenes).every(([label]) => tracks.has(label)),
    show(scene, doc) {
      screen = doc;
      film = !!doc?.querySelector("[data-answer-poster]");
      if (!root || scene === current) return;
      current = scene;
      const cue = scenes[scene];
      root.hidden = !film && (!cue || !tracks.has(cue[0]));
      root.textContent = "";
      if (root.hidden) return;
      if (film) {
        root.append(buttonFor(null, scene === "G11" ? "Видео с реакцией" : "Ответ с видео", scene));
        return;
      }
      const title = { G2: "Рубрика", G9: "Финал" }[scene] || cue[0];
      switcher.hidden = !voices.includes(scene);
      root.append(buttonFor(cue, "Миллионер · " + title, scene), switcher);
      if (scene === "G3") {
        root.append(clipSwitch);
        questionMode();
      }
      root.append(...originals);
    },
    scene(id, replay, animate) {
      const cue = scenes[id];
      if (!player.audible || (!film && (!cue || !tracks.has(cue[0])))) return false;
      stop();
      play(cue, root?.firstElementChild, animate, replay, id);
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
