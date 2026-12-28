import { TILES } from "/menu.js";

const cues = new Map([
  ["label-in", "title"],
  ["tear-in", "sms"],
  ["stamp", "stamp"],
  ["ride-in", "ride"],
  ["land", "title"],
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
    const i = back ? 1 : ok ? current : (current + delta + tiles.length) % tiles.length;
    tiles[current].classList.remove("on");
    const tile = tiles[i];
    tile.classList.add("on");
    grid.classList.toggle("browsing", !!delta);
    doc.getElementById("about").textContent = ok ? "✓ " + TILES[i].name : TILES[i].about;
    if (tile.animate && !matchMedia("(prefers-reduced-motion: reduce)").matches)
      tile.animate([{ opacity: ok ? 0.42 : 0.72 }, { opacity: 1 }], { duration: ok ? 210 : 110 });
    player.play(ok ? "ok" : back ? "back" : "move");
  });
}
