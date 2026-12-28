// Состояния из program.js. «Ответ» и решение ведущего — разные события.
const stages = {
  G2: "round",
  G4: "answer",
  G5: "win",
  G6: "ask",
  "G6+": "answer",
  G9: "end",
};
const feedback = { U1: "#pause", U4: "#panel", U5: "#hud" };

// Один удар на весь кадр: на телефоне текст может быть под ТВ, а кнопки — рядом.
export function revealAnswer(docs, player, replay, reference, lead = reference ? 0 : player.answer[2]) {
  const tv = docs[docs.length - 1];
  const phone = docs.length > 1 ? docs[0] : null;
  const card = tv.getElementById("ans");
  const answer = card?.offsetWidth ? card : phone?.querySelector("#read strong");
  if (!answer?.offsetWidth || document.hidden) return;
  const style = answer.ownerDocument.defaultView.getComputedStyle(answer);
  if (style.opacity === "0") return;
  const animations = [];
  const motion = answer.animate && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  const flight = motion ? 120 : 0;
  const impact = Math.max(lead, (replay ? 560 : 0) + flight);
  const wait = impact - flight;
  const fade = (el, delay) => {
    if (el?.offsetWidth && el.animate)
      animations.push(
        el.animate([{ opacity: 0 }, { opacity: 1 }], { delay, duration: motion ? 130 : 1, fill: "backwards" }),
      );
  };
  if (motion) {
    // Учитываем угол и масштаб слоя, заданные в редакторе.
    const base = style.transform === "none" ? "" : style.transform;
    const pose = (t) => base + " " + t;
    animations.push(
      answer.animate(
        [
          { transform: pose("translate(-18%, 36%) rotate(-9deg) scale(0.55)"), opacity: 0 },
          { transform: pose("translate(0, 0) rotate(3deg) scale(1.13)"), opacity: 1, offset: 0.375 },
          { transform: pose("translate(0, 0) rotate(-1deg) scale(0.97)"), opacity: 1, offset: 0.68 },
          { transform: pose("translate(0, 0) rotate(0deg) scale(1)"), opacity: 1 },
        ],
        { duration: 320, delay: wait, fill: "backwards" },
      ),
    );
  } else if (wait) fade(answer, wait);
  fade(tv.querySelector("#game footer"), impact);
  fade(phone?.getElementById("who"), impact);
  fade(phone?.getElementById("ptext"), impact);
  let cue,
    cancelled = false;
  function start(buffer) {
    if (cancelled) return;
    if (reference?.ready) for (const a of animations) a.play();
    cue = setTimeout(() => {
      if (!answer.isConnected || document.querySelector("dialog[open]")) return;
      if (reference?.ready) reference.fire(buffer);
      else player.play(reference || "answer");
    }, impact - lead);
  }
  if (reference?.ready) {
    // Скрываем ответ сразу, а отсчёт до удара начинаем после декодирования MP3.
    for (const a of animations) a.pause();
    reference.ready.then(start);
  } else start();
  return () => {
    cancelled = true;
    clearTimeout(cue);
    for (const a of animations) a.cancel();
  };
}

export function sceneCue(doc, player, scene) {
  const game = stages[scene];
  if (game) {
    const tv = doc.getElementById("tv");
    const film = tv?.classList.contains("film");
    if (tv && !(film && game === "ask")) player.game(game, film);
    return;
  }
  const status = feedback[scene] && doc.querySelector(feedback[scene]);
  if (status?.offsetWidth && status.style.opacity !== "0") player.play("ok");
}

// Момент отскока в series.css: 65% от 540 мс, 68% от 580 мс, 78% от 380 мс.
const clicks = new Map([
  ["land", 0.351],
  ["ride-in", 0.394],
  ["stamp", 0.296],
]);
export function watchCues(doc, player, active) {
  let last = -Infinity;
  doc.addEventListener("animationstart", (event) => {
    const delay = clicks.get(event.animationName);
    const sms = event.animationName === "tear-in";
    if ((!delay && !sms) || !active() || performance.now() - last < 90 || document.querySelector("dialog[open]"))
      return;
    for (let el = event.target; el; el = el.parentElement) if (el.style.opacity === "0") return;
    last = performance.now();
    if (sms) return player.play("sms");
    // У печати в «Агентах» вход короче, чем у камеры.
    const short = event.animationName === "stamp" && event.target.closest(".show-art");
    player.play("click", undefined, short ? 0.25 : delay);
  });
}

export function remote(player, toggleSound, screen) {
  // Только монитор. В редакторе стрелки по-прежнему перемещают слои.
  document.addEventListener("click", toggleSound);
  document.addEventListener("keydown", (event) => {
    const { key } = event;
    const doc = screen();
    const grid = doc && doc.querySelector('[data-shot="S7"] #tiles');
    const ok = key === "Enter" || key === "OK";
    const browsing = grid && grid.offsetWidth && grid.classList.contains("browsing");
    if (key === "m" || key === "M" || (ok && !browsing)) {
      event.preventDefault();
      if (!event.repeat) toggleSound();
      return;
    }
    if (!grid || !grid.offsetWidth) return;
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 }[key];
    const back = ["Backspace", "BrowserBack", "GoBack", "Escape", "Back"].includes(key);
    if (!delta && !(browsing && (back || ok))) return;
    event.preventDefault();
    const tiles = Array.from(grid.children);
    const current = tiles.findIndex((tile) => tile.classList.contains("on"));
    let i = back ? 1 : ok ? current : (current + delta + tiles.length) % tiles.length;
    // У строки «Вопросы от своих» вся ширина сетки. Выходим из неё в средний столбец.
    const row = tiles.length - 1;
    if (delta === 3 && current >= row - 3) i = current === row ? 1 : row;
    if (delta === -3 && (current === row || current < 3)) i = current === row ? row - 1 - ((row - 2) % 3) : row;
    tiles[current].classList.remove("on");
    const tile = tiles[i];
    tile.classList.add("on");
    tile.scrollIntoView({ block: "nearest" });
    grid.classList.toggle("browsing", !!delta);
    doc.getElementById("about").textContent =
      ok && i !== row ? "✓ " + tile.querySelector("b").textContent : tile.dataset.about;
    if (tile.animate && !matchMedia("(prefers-reduced-motion: reduce)").matches)
      tile.animate([{ opacity: ok ? 0.42 : 0.72 }, { opacity: 1 }], { duration: ok ? 210 : 110 });
    if (ok) player.play("ok");
  });
}
