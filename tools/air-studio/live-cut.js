// Перебивка в локальной примерке на живом эфире. В редакторе сменой управляет editor.js.
import { playCut } from "./cuts.js";
import { palettes } from "./palettes.js";

const tv = document.getElementById("tv");
const ident = document.getElementById("ident");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");

// Держим единственный видеослой в прежней позиции до закрытия шторки.
// После swap отключён только штатный зум, вплоть до конца перебивки.
const style = document.createElement("style");
style.textContent = `
  #tv[data-orbit] #clip { transition: none }
  #tv[data-orbit="clip"] #clip { transform: none; z-index: 4 }
  #tv[data-orbit="studio"] #clip { transform: translate(12.118rem,2.46rem) scale(.7088); z-index: auto }
  #tv[data-orbit="studio"] #now, #tv[data-orbit="studio"] #kar { visibility: hidden }
  #tv > .orbit-cut { position:absolute; left:0; top:0; width:100%; height:100%; overflow:hidden; z-index:14; pointer-events:none }
`;
document.head.append(style);

let active;
let last = "";

function stop() {
  if (active) active.abort();
}

function wipe(from) {
  if (!tv.animate || reduced.matches || document.hidden) return;
  const control = new AbortController();
  active = control;
  const layer = document.createElement("div");
  layer.className = "orbit-cut";
  tv.dataset.orbit = from;
  tv.append(layer);
  const swap = () => {
    if (active === control) tv.dataset.orbit = "covered";
  };
  const finish = () => {
    layer.remove();
    if (active !== control) return;
    delete tv.dataset.orbit;
    active = null;
  };
  control.signal.addEventListener("abort", finish, { once: true });
  Promise.resolve(playCut(layer, "orbit", from === "studio", swap, control.signal, null, palettes.chrome))
    .finally(finish);
}

function sync() {
  const before = last;
  const next = tv.dataset.m;
  const blocked = document.hidden || tv.dataset.eve || tv.matches(".idle,.off,.opener,.wait,.bg,.vowed,.eve") ||
    ident.classList.contains("on") || document.getElementById("moment-tv")?.classList.contains("on");
  last = blocked ? "" : next;
  if (last === before) return;

  // При быстрой отмене до середины перебивки исходный кадр ещё на месте.
  const cancelled = active && tv.dataset.orbit === next;
  stop();
  const crossing = (before === "clip" && last === "studio") || (before === "studio" && last === "clip");
  if (!cancelled && crossing) wipe(before);
}
const observer = new MutationObserver(sync);
observer.observe(tv, { attributes: true, attributeFilter: ["data-m", "data-eve", "class"], childList: true });
observer.observe(ident, { attributes: true, attributeFilter: ["class"] });
document.addEventListener("visibilitychange", sync);
reduced.addListener(stop);
sync();
