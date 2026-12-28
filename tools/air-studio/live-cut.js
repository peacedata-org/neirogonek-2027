// Перебивка в локальной примерке на живом эфире. В редакторе сменой управляет editor.js.
import { prepareSheet, sweep } from "./sweep.js";
import orbit from "./orbit-sheet.webp";

const tv = document.getElementById("tv");
const ident = document.getElementById("ident");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const print = new Image();
prepareSheet(print);
print.className = "orbit-cut";
print.src = orbit;
print.decode?.().catch(() => {});

// Держим единственный видеослой в прежней позиции до закрытия шторки.
// После swap отключён только штатный зум, вплоть до конца перебивки.
const style = document.createElement("style");
style.textContent = `
  #tv[data-orbit] #clip { transition: none }
  #tv[data-orbit="clip"] #clip { transform: none; z-index: 4 }
  #tv[data-orbit="studio"] #clip { transform: translate(12.118rem,2.46rem) scale(.7088); z-index: auto }
  #tv[data-orbit="studio"] #now, #tv[data-orbit="studio"] #kar { visibility: hidden }
  #tv > .orbit-cut { z-index:14 }
`;
document.head.append(style);

let active;
let last = "";

function stop() {
  if (active) active.abort();
}

function wipe(from) {
  if (!tv.animate || reduced.matches || document.hidden || !print.naturalWidth) return;
  const control = new AbortController();
  active = control;
  tv.dataset.orbit = from;
  // setStage снял covered для штатного зума. Пока въезжает «Орбита»,
  // оставляем студию в исходном состоянии. Раскладка меняется только под шторкой.
  tv.classList.toggle("covered", from === "clip");
  const swap = () => {
    if (active !== control) return;
    tv.dataset.orbit = "covered";
    tv.classList.toggle("covered", tv.dataset.m === "clip");
  };
  const finish = () => {
    if (active !== control) return;
    // Быстрая отмена, уход в меню или скрытие вкладки до середины.
    tv.classList.toggle("covered", tv.dataset.m === "clip");
    delete tv.dataset.orbit;
    active = null;
  };
  control.signal.addEventListener("abort", finish, { once: true });
  sweep(tv, print, "orbit", from === "studio", swap, control.signal).finally(finish);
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
