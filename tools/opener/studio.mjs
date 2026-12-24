/** Рисует студию покадрово, 1920x1080, 25 к/с: настоящая app/web/index.html без сервера, время задаём сами.
 *  bun studio.mjs КУДА plan.json ДОЛЯ/ВСЕГО. Доли запускаем отдельными процессами: так быстрее. */
import { mkdirSync, readFileSync } from "node:fs";
import { chromium } from "../../app/node_modules/playwright-core";
const [out, plan, share = "0/1"] = process.argv.slice(2);
const [part, parts] = share.split("/").map(Number);
const frames = JSON.parse(readFileSync(plan, "utf8"));
mkdirSync(out, { recursive: true });
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
await page.goto(`file://${import.meta.dir}/../../app/web/index.html`);
await page.evaluate(() => {
  const tv = document.getElementById("tv"), $ = (id) => document.getElementById(id);
  tv.className = "wait opener"; // на экране студии заставка
  $("logo").style.opacity = 0; // логотип и часы страница показывает поверх кино сама
  document.body.className = "still";
  for (const e of [...tv.children]) if (!e.matches(".scene,.lights,#snow,#still,#ident,#logo")) e.remove();
  // Хлопья: в приложении их рисует tv.ts
  const c = document.createElement("canvas"); c.width = c.height = 512;
  const g = c.getContext("2d"); g.fillStyle = "#fff";
  let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 34; i++) { g.globalAlpha = 0.5 + r() * 0.5; g.beginPath(); g.arc(12 + r() * 488, 12 + r() * 488, 2 + r() * 4, 0, 7); g.fill(); }
  document.documentElement.style.setProperty("--flakes", `url(${c.toDataURL()})`);
  const st = document.createElement("style"); st.textContent = "*{transition:none!important}"; document.head.append(st);
  $("ident").lastElementChild.textContent = "Нейрогонёк";
  window.setT = ({ ident, t, look, blink, tw }) => {
    $("ident").classList.toggle("on", ident !== null);
    tv.classList.toggle("tw", tw); tv.classList.toggle("blink", blink);
    tv.style.setProperty("--px", `${look[0]}px`); tv.style.setProperty("--py", `${look[1]}px`);
    for (const a of document.getAnimations()) { a.pause(); a.currentTime = ($("ident").contains(a.effect.target) ? (ident ?? 0) : t + 5) * 1000; }
  };
});
for (let i = part; i < frames.length; i += parts) {
  await page.evaluate((f) => window.setT(f), frames[i]);
  await page.screenshot({ path: `${out}/${String(i).padStart(4, "0")}.png` });
}
await browser.close();
