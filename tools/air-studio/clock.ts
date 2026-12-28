import { countdown, drawClock } from "../../app/web/clock.ts";
import { makeFlakes } from "../../app/web/snow.ts";
import { local } from "../../app/web/zone.ts";
import { fillClock } from "./snow-clock.js";
makeFlakes();
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
let timer: number,
  minute = -1,
  demoStart = 0;
const preview = 6000;
function tick() {
  clearTimeout(timer);
  if (document.hidden) return;
  const now = local();
  const till = document.querySelector("#till.live");
  if (till) {
    const { title, text } = countdown(now);
    const heading = till.querySelector("span")!;
    const left = till.querySelector("b")!;
    if (heading.textContent !== title) heading.textContent = title;
    if (left.textContent !== text) left.textContent = text;
  }
  const dial = document.querySelector(".dial");
  if (!dial) {
    drawClock();
    timer = window.setTimeout(tick, 3000);
    return;
  }
  const elapsed = now.getTime() - demoStart;
  const demo = elapsed < preview + 1200;
  const duration = demo ? preview : 60000;
  const shown = demo ? Math.floor(demoStart / 60000) * 60000 + (elapsed * 60000) / preview : now.getTime();
  const current = Math.floor(shown / 60000);
  const progress = (shown % 60000) / 60000;
  const remaining = duration * (1 - progress);
  const step = reduced.matches || !Element.prototype.animate;
  const shed = minute + 1 === current && progress < 0.05;
  fillClock(dial, new Date(shown), progress, step ? 0 : remaining, shed);
  minute = current;
  const wait = demo ? Math.min(remaining, preview + 1200 - elapsed) : remaining;
  timer = window.setTimeout(tick, Math.ceil(step ? Math.min(1000, wait) : wait));
}
tick();
document.addEventListener("clockboard", tick);
document.addEventListener("minute-preview", () => {
  if (document.documentElement.dataset.shot !== "D3") return;
  minute = -1;
  demoStart = local().getTime();
  tick();
});
document.addEventListener("visibilitychange", () => {
  minute = -1;
  demoStart = 0;
  tick();
});
reduced.addListener(tick);
