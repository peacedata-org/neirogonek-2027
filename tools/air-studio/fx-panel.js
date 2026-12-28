const effects = [
  [
    "Кнопки",
    [
      ["move", "Стрелки", "M7 5l-5 7 5 7m10-14 5 7-5 7m-6-7h2"],
      ["ok", "ОК", "M4 13l5 5L20 6"],
      ["back", "Назад", "M9 5l-6 6 6 6M3 11h12q6 0 6 6v2"],
      ["pause", "Пауза", "M7 5h3v14H7zM14 5h3v14h-3z"],
    ],
  ],
  [
    "В эфире",
    [
      ["title", "Титр", "M3 4h18v16H3zM6 13h8m-8 3.5h12"],
      ["sms", "СМС", "M3 4h18v13H10l-6 4v-4H3zM7 9h10M7 13h6"],
      ["stamp", "Печать", "M7 13h3q.5-2-1-5a3.5 3.5 0 1 1 6 0q-1.5 3-1 5h3l3 4H4zM5 21h14"],
      [
        "ride",
        "Машина",
        "M2 16V9h5l4-4h5l3 5 3 2v4h-3m-5 0h-4m-5 0H2m3 0a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0m9 0a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M7 9h11",
      ],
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

export function soundPanel(player, view) {
  let on = false;
  let volume = 30;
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

  function paint(failed = false) {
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
    paint(failed);
  }

  sound.onclick = power.onclick = toggle;
  slider.oninput = () => {
    volume = slider.valueAsNumber;
    player.volume(volume / 100);
    paint();
  };
  bank.onclick = () => dialog.showModal();
  dialog.querySelector("#fx-close").onclick = () => dialog.close();
  dialog.onclose = () => player.stop();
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
    player.stop();
    player.play(pad.dataset.fx);
  };
  paint();
  return toggle;
}
