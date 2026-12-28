import { chimes, gameSounds } from "./fx-chimes.js";

const gameIcons = {
  round: "M3 5h18v14H3zM8 5 5 10m10-5-3 5m10-5-3 5M3 10h18",
  ask: "M7 8a5 5 0 1 1 7 4q-2 1-2 4m0 4h.01",
  answer: "M2 12Q12 -3 22 12 12 27 2 12ZM9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0",
  win: "M12 2l3 7 7 .5-5 5 1 7-6-3.5L6 21.5l1-7-5-5L9 9Z",
  miss: "M6 6l12 12M6 18 18 6",
  end: "M5 22V3h14l-3 5 3 5H5",
};

const effects = [
  ["Игры", gameSounds.map(([id, label]) => [id, label, gameIcons[id]])],
  [
    "Очко в игре · выбери звон",
    chimes.map(([id, label], i) => [
      id,
      label,
      [
        "M12 7c-6-3-10 2-9 7 1 10 17 10 18 0 1-5-3-10-9-7ZM12 7Q11 1 20 2Q19 7 12 7Z",
        "M3 15 14 4q4-4 7 0 2 3-1 6L10 21q-4 3-7-1-2-3 1-5 3-2 5 1 1 3-2 3",
        "M12 2v20M3 7l18 10M3 17 21 7M9 4l3 3 3-3M9 20l3-3 3 3",
      ][i],
    ]),
  ],
  [
    "В эфире",
    [
      ["ok", "ОК пульта", "M4 13l5 5L20 6"],
      ["sms", "СМС", "M3 4h18v13H10l-6 4v-4H3zM7 9h10M7 13h6"],
      ["click", "Щелчок", "M4 13h16v6H4zM8 13V9h8v4M12 2v3M5 5l2 2m12-2-2 2"],
    ],
  ],
  [
    "Перебивки",
    [
      ["orbit", "Орбита", "M7 10a5.4 5.4 0 1 1 7 7M7 11C-6 22 11 17 19 11 26 6 20 6 17 7"],
      [
        "cassette",
        "Кассета",
        "M2 5h20v14H2zM5 19l2-4h10l2 4M6 10a2 2 0 1 1 4 0 2 2 0 1 1-4 0m8 0a2 2 0 1 1 4 0 2 2 0 1 1-4 0M8 8h8M8 12h8",
      ],
      ["spark", "Разряд", "M14 2 4 14h7l-1 8 10-13h-7z"],
    ],
  ],
];

function glyph(path) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
}

function speaker(on) {
  return glyph("M3 9h4l5-4v14l-5-4H3z" + (on ? "M16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14" : "M16 10l5 5m0-5-5 5"));
}

export function soundPanel(player, view, samples) {
  let on = false;
  let volume = 30;
  // При сохранении макета студия перезагружает страницу. Настройка принадлежит только этой вкладке.
  if (!view) {
    try {
      const saved = JSON.parse(sessionStorage.getItem("air-sound"));
      if (saved && Number.isInteger(saved.volume) && saved.volume >= 0 && saved.volume <= 100) {
        volume = saved.volume;
        on = saved.on === true;
      }
    } catch {}
  }
  function remember() {
    try {
      sessionStorage.setItem("air-sound", JSON.stringify({ on, volume }));
    } catch {}
  }
  player.volume(volume / 100);
  function flip() {
    const next = !on;
    on = player.enable(next) !== false && next;
    return next && !on;
  }
  if (view) {
    const toast = document.createElement("div");
    toast.className = "fx-toast";
    toast.setAttribute("role", "status");
    toast.hidden = true;
    document.body.append(toast);
    let timer;
    return function toggle() {
      const failed = flip();
      toast.innerHTML = speaker(on) + (failed ? "Звук недоступен" : on ? "Звук включён" : "Звук выключен");
      toast.hidden = false;
      clearTimeout(timer);
      timer = setTimeout(() => {
        toast.hidden = true;
      }, 1450);
    };
  }

  const sound = document.getElementById("sound");
  const bank = document.getElementById("soundBank");
  const dialog = document.createElement("dialog");
  dialog.id = "fx-panel";
  dialog.setAttribute("aria-labelledby", "fx-title");
  const panels = effects
    .map(
      ([group, buttons]) => `
    <section class="fx-section">
      <h3>${group}</h3>
      <div class="fx-pads">
        ${buttons.map(([name, label, path]) => `<button data-fx="${name}">${glyph(path)}${label}</button>`).join("")}
      </div>
    </section>`,
    )
    .join("");
  dialog.innerHTML = `
    <div class="head"><strong id="fx-title">Звуки эфира</strong>
      <button id="fx-close" aria-label="Закрыть">${glyph("M6 6l12 12M18 6 6 18")}</button>
    </div>
    <div class="fx-master">
      <button id="fx-power" aria-label="Звук эфира"></button>
      <input id="fx-volume" type="range" min="0" max="100" step="1" value="${volume}" aria-label="Громкость звуков эфира">
      <output for="fx-volume"></output>
    </div>
    ${panels}
    <p id="fx-note" role="status"></p>`;
  document.body.append(dialog);
  bank.setAttribute("aria-haspopup", "dialog");
  bank.setAttribute("aria-controls", dialog.id);
  const power = dialog.querySelector("#fx-power");
  const slider = dialog.querySelector("#fx-volume");
  const value = dialog.querySelector("output");
  const note = dialog.querySelector("#fx-note");
  const choices = chimes.map(([id]) => dialog.querySelector('[data-fx="' + id + '"]'));
  if (samples?.complete) {
    dialog.querySelector("h3").textContent = "Игры · Миллионер";
    choices[0].closest("section").hidden = true;
    const timer = dialog.querySelector('[data-fx="miss"]');
    timer.innerHTML = glyph("M12 5a8 8 0 1 1 0 16 8 8 0 1 1 0-16M12 5V2m-3 0h6m-3 7v4l3 2") + "Таймер";
  }

  function paint(failed = false) {
    choices.forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.fx === player.choice)));
    for (const button of [sound, power]) {
      button.setAttribute("aria-pressed", String(on));
      button.title = on ? "Выключить звук эфира" : "Включить звук эфира";
      button.innerHTML = speaker(on && volume > 0);
    }
    value.textContent = volume + "%";
    slider.setAttribute("aria-valuetext", volume + "%");
    note.textContent = failed
      ? "Не удалось включить звук. Попробуй ещё раз."
      : !volume
        ? "Громкость на нуле. Сдвинь ползунок, чтобы услышать эффекты."
        : on
          ? "Звук включён для этого экрана."
          : "Нажатие на эффект включит звук на этом экране.";
  }
  function toggle() {
    const failed = flip();
    remember();
    paint(failed);
  }

  if (on) {
    // Возвращаем AudioContext внутри первого жеста после перезагрузки, не включая звук в фоне.
    const restore = () => {
      if (document.hidden) return;
      document.removeEventListener("pointerdown", restore, true);
      document.removeEventListener("keydown", restore, true);
      document.removeEventListener("click", restore, true);
      if (on && !player.enable(true)) {
        on = false;
        paint(true);
      }
    };
    document.addEventListener("pointerdown", restore, true);
    document.addEventListener("keydown", restore, true);
    document.addEventListener("click", restore, true);
  }

  sound.onclick = power.onclick = toggle;
  slider.oninput = () => {
    volume = slider.valueAsNumber;
    player.volume(volume / 100);
    remember();
    paint();
  };
  bank.onclick = () => dialog.showModal();
  dialog.querySelector("#fx-close").onclick = () => dialog.close();
  dialog.onclose = () => {
    samples?.clear();
    player.stop();
  };
  dialog.onclick = (event) => {
    if (event.target === dialog) {
      const r = dialog.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom)
        dialog.close();
      return;
    }
    const pad = event.target.closest("[data-fx]");
    if (!pad) return;
    if (!volume) {
      slider.focus();
      return;
    }
    if (!on) toggle();
    if (!on) return;
    if (samples?.complete && samples.pad(pad)) return;
    samples?.clear();
    player.stop();
    player.select(pad.dataset.fx);
    paint();
    player.play(pad.dataset.fx);
  };
  paint();
  return toggle;
}
