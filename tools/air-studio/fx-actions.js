// Состояния из program.js. «Ответ» и решение ведущего — разные события.
const stages = {
  G2: "round",
  G3: "ask",
  G4: "answer",
  G5: "win",
  G6: "ask",
  G7: "ask",
  G8: "answer",
  G9: "end",
  G10: "answer",
  G11: "win",
};
const feedback = { U1: "#pause", U4: "#panel", U5: "#hud" };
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

const cues = new Map([
  ["tear-in", "sms"],
  ["stamp", "stamp"],
  ["ride-in", "ride"],
  ["land", "land"],
]);
export function watchCues(doc, player, active) {
  let last = -Infinity;
  doc.addEventListener("animationstart", (event) => {
    const name = cues.get(event.animationName);
    if (!name || !active() || performance.now() - last < 90 || document.querySelector("dialog[open]")) return;
    for (let el = event.target; el; el = el.parentElement) if (el.style.opacity === "0") return;
    last = performance.now();
    // animationstart приходит после CSS-задержки. От ударов до отскока у
    // машины 68% от 580 мс, у печати 78% от 320 мс.
    const offset = name === "ride" ? 0.115 : name === "stamp" && event.target.closest(".show-art") ? 0.07 : 0;
    player.play(name, undefined, offset);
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
    if (delta === -3 && (current === row || current < 3)) i = current === row ? row - 2 : row;
    tiles[current].classList.remove("on");
    const tile = tiles[i];
    tile.classList.add("on");
    grid.classList.toggle("browsing", !!delta);
    doc.getElementById("about").textContent = ok && i !== row ? "✓ " + tile.querySelector("b").textContent : tile.dataset.about;
    if (tile.animate && !matchMedia("(prefers-reduced-motion: reduce)").matches)
      tile.animate([{ opacity: ok ? 0.42 : 0.72 }, { opacity: 1 }], { duration: ok ? 210 : 110 });
    if (ok) player.play("ok");
  });
}
