// Перебивка в локальной примерке на живом эфире. В редакторе сменой управляет editor.js.
import { cutDirection, prepareSheet, sweep } from "./sweep.js";
import orbit from "./orbit-sheet.webp";

const tv = document.getElementById("tv");
const ident = document.getElementById("ident");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const print = new Image();
prepareSheet(print);
print.className = "orbit-cut";
print.src = orbit;
print.decode?.().catch(() => {});

// data-m уже указывает на новую сцену. До закрытия сохраняем старую декорацию,
// её окно со снегом и положение единственного видео. Координаты — из tv.css.
const style = document.createElement("style");
style.textContent = `
  #tv[data-orbit] #clip { transition: none }
  #tv[data-orbit="clip"] #clip { transform: none; z-index: 4 }
  #tv[data-orbit="studio"] #clip { transform: translate(12.118rem,2.46rem) scale(.7088); z-index: auto }
  #tv[data-orbit="rest"] #clip { transform: translate(68.5rem,20.6rem) scale(.28); z-index: 4 }
  #tv[data-orbit="studio"] #rest, #tv[data-orbit="clip"] #rest { display: none }
  #tv[data-orbit="studio"] .scene, #tv[data-orbit="studio"] .lights { display: block }
  #tv[data-orbit="studio"][data-m="rest"] #snow { left:90.58rem; top:7.03rem; width:9.42rem; height:31.5rem; z-index:auto }
  #tv[data-orbit="studio"] #snow::after { content: none }
  #tv[data-orbit="studio"] #snow i { animation: fall 16s steps(240) infinite }
  #tv[data-orbit="studio"] #snow i + i { animation: fall 32s steps(480) infinite }
  #tv[data-orbit="rest"] #rest, #tv[data-orbit="rest"] #snow { display: block }
  #tv[data-orbit="rest"] #snow { left:6.1rem; top:11.1rem; width:19rem; height:17.2rem; z-index:4 }
  #tv[data-orbit="rest"] #snow::after { content:""; position:absolute; left:9.15rem; top:0; width:.72rem; height:100%; background:#e8d6b0 }
  #tv[data-orbit="rest"] #snow i { animation:none }
  #tv[data-orbit="studio"] #now, #tv[data-orbit="studio"] #kar, #tv[data-orbit="studio"] #count,
  #tv[data-orbit="rest"] #now, #tv[data-orbit="rest"] #kar, #tv[data-orbit="rest"] #count { visibility: hidden }
  /* Таблица и часы меняются вместе под шторкой, без штатного наплыва. */
  #tv[data-orbit] > #standby, #tv[data-orbit] > #dial { transition:none; opacity:0; visibility:hidden }
  #tv[data-orbit="tv"] > #standby, #tv[data-orbit="tv"] > #dial,
  #tv[data-orbit="covered"][data-m="tv"] > #standby, #tv[data-orbit="covered"][data-m="tv"] > #dial {
    opacity:1; visibility:visible
  }
  #tv > .orbit-cut { z-index:41 }
`;
document.head.append(style);

let active;
let last = "";

function stop() {
  if (active) active.abort();
}

function wipe(from, direction) {
  if (!tv.animate || reduced.matches || document.hidden || !print.naturalWidth) return;
  const control = new AbortController();
  active = control;
  tv.dataset.orbit = from;
  // setStage снял covered для штатного зума. Пока въезжает «Орбита»,
  // оставляем студию в исходном состоянии. Раскладка меняется только под шторкой.
  tv.classList.toggle("covered", from !== "studio");
  const showTarget = () => tv.classList.toggle("covered", tv.dataset.m === "clip" || tv.dataset.m === "tv");
  const swap = () => {
    if (active !== control) return;
    tv.dataset.orbit = "covered";
    showTarget();
  };
  const finish = () => {
    if (active !== control) return;
    // Быстрая отмена, уход в меню или скрытие вкладки до середины.
    showTarget();
    delete tv.dataset.orbit;
    active = null;
  };
  control.signal.addEventListener("abort", finish, { once: true });
  sweep(tv, print, "orbit", direction, swap, control.signal).finally(finish);
}

function sync() {
  const before = last;
  const next = tv.dataset.m;
  const blocked = document.hidden || tv.dataset.eve || tv.matches(".idle,.off,.opener,.wait,.bg,.vowed,.eve") ||
    ident.classList.contains("on") || document.getElementById("moment-tv")?.classList.contains("on");
  last = blocked ? "" : next;
  if (last === before) return;

  // Пока полотно не закрылось, зритель видит исходный кадр. От него можно
  // вернуться без перебивки или сразу уйти в третью сцену.
  const from = active && tv.dataset.orbit !== "covered" ? tv.dataset.orbit : before;
  stop();
  const direction = cutDirection(from, last);
  if (direction) wipe(from, direction);
}
const observer = new MutationObserver(sync);
observer.observe(tv, { attributes: true, attributeFilter: ["data-m", "data-eve", "class"], childList: true });
observer.observe(ident, { attributes: true, attributeFilter: ["class"] });
document.addEventListener("visibilitychange", sync);
reduced.addListener(stop);
sync();
