// Перебивка при переключении режима эфира. В редакторе сменой управляет editor.js.
import { cutDirection, park, prepareSheet, sweep } from "./sweep.js";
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

let parked;
/** Скоро стык с рекламой. Не понадобилось: через пять секунд убираем */
function ahead({ detail: { direction } }) {
  if (!tv.animate || reduced.matches || document.hidden || !print.naturalWidth || active) return;
  park(tv, print, "orbit", direction);
  clearTimeout(parked);
  parked = setTimeout(() => active || print.remove(), 5000);
}
/** То же полотно между песней и рекламой, зовёт tv.ts. Сцена прежняя, меняется клип. ready: новый клип показал первый кадр */
function cross({ detail: { direction, ready } }) {
  if (!tv.animate || reduced.matches || document.hidden || !print.naturalWidth || active) return;
  const control = new AbortController();
  active = control;
  sweep(tv, print, "orbit", direction, null, control.signal, undefined, ready).finally(() => {
    if (active === control) active = null;
  });
}

function sync() {
  if (!tv.isConnected) return stop();
  const before = last;
  const next = tv.dataset.m;
  const blocked =
    document.hidden ||
    tv.dataset.eve ||
    tv.matches(".idle,.off,.opener,.wait,.bg,.vowed,.eve") ||
    ident.classList.contains("on") ||
    document.getElementById("moment-tv")?.classList.contains("on");
  last = blocked ? "" : next;
  if (last === before) return;

  // Пока полотно не закрылось, зритель видит исходный кадр. От него можно
  // вернуться без перебивки или сразу уйти в третью сцену.
  const from = active && tv.dataset.orbit && tv.dataset.orbit !== "covered" ? tv.dataset.orbit : before;
  stop();
  const direction = cutDirection(from, last);
  if (direction) wipe(from, direction);
}
const observer = new MutationObserver(sync);
observer.observe(tv, { attributes: true, attributeFilter: ["data-m", "data-eve", "class"], childList: true });
observer.observe(ident, { attributes: true, attributeFilter: ["class"] });
tv.addEventListener("ahead", ahead);
tv.addEventListener("cross", cross);
document.addEventListener("visibilitychange", sync);
reduced.addListener(stop);
sync();
