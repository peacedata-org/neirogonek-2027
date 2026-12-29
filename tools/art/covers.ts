/** Квадраты 512×512 для карточки плеера на экране блокировки: рисунки плиток, урок и фирменная картинка.
 *  bun tools/art/covers.ts [куда], по умолчанию app/web/cover. Поменяли плитку в channels.ts: запустить снова */
import { mkdirSync, rmSync } from "node:fs";
import { chromium } from "../../app/node_modules/playwright-core";
import { TILES } from "../../app/tiles.ts";
import { CHANNELS } from "../../app/web/channels.ts";

const web = `${import.meta.dir}/../../app/web`;
const out = process.argv[2] ?? `${web}/cover`;
mkdirSync(out, { recursive: true });
const hello = await Bun.file(`${web}/hello.html`).text();
const host = /<svg class="host cheer".*?<\/svg>/s.exec(hello)![0];

/** Плитка шире квадрата, и рисунок стоит у неё вверху. Ставим его в середину, а фон рисуем заново: свой обрывается на краю плитки.
 *  x, y: середина рисунка, wide: сколько плитки попадает в квадрат */
type Card = { x: number; y: number; wide: number; ground: string; art?: string };
const fill = (color: string) => `<path fill="${color}" d="M-60-90h320v300H-60z"/>`;
const CARDS: Record<string, Card> = {
  frame: { x: 100, y: 47, wide: 152, ground: fill("#07384c") },
  battle: { x: 92, y: 45, wide: 156, ground: `${fill("#1a0a26")}<path fill="#2a1040" d="M0 160L200-60v90L70 160z"/>` },
  reviews: { x: 110, y: 44, wide: 172, ground: fill("#f1ece0") },
  movies: { x: 95, y: 46, wide: 190, ground: fill("#00994a") },
  art: { x: 101, y: 50, wide: 196, ground: `${fill("#2b1a66")}<path fill="#3b2590" d="M-50 110L250-10v60L-50 160z"/>` },
  news: { x: 94, y: 50, wide: 184, ground: `${fill("#0a1d4d")}<path fill="#12337a" d="M-60-90h320v63L-60 117z"/>` },
  missions: { x: 84, y: 46, wide: 146, ground: fill("#0c0c0f") },
  awards: { x: 100, y: 52, wide: 150, ground: `${fill("#ff7a3c")}<path fill="#ff935c" d="M-60 160L100 0l160 160z"/>` },
  potter: { x: 100, y: 54, wide: 198, ground: `${fill("#302066")}<path fill="#6443b9" d="M-50 121.5L250-19.5V180H-50z"/>` },
  // Плиток у этих двух нет
  own: {
    x: 100,
    y: 60,
    wide: 160,
    ground: fill("#d3122a"),
    art: `<g transform="rotate(-6 100 56)"><rect x="40" y="12" width="120" height="84" rx="18" fill="#fff"/><path d="M62 88l-6 32 38-30z" fill="#fff"/><path d="M100 72c-8-11-23-13-33-6-7 5-13 7-23 3 3 19 25 28 44 17 5-3 8-5 12-5s7 2 12 5c19 11 41 2 44-17-10 4-16 2-23-3-10-7-25-5-33 6z" transform="translate(30 27) scale(.7)" fill="#ff9328"/><text x="100" y="66" text-anchor="middle" font-size="58" font-weight="800" fill="#d3122a">?</text></g>`,
  },
  guide: {
    x: 100,
    y: 62,
    wide: 170,
    ground: `${fill("#0a5bd0")}<path fill="#1f6fe0" d="M-60 200L140-60h120v60L20 200z"/>`,
    art: `<rect x="26" y="12" width="136" height="88" rx="12" fill="#fff"/><rect x="35" y="21" width="118" height="70" rx="6" fill="#0b1c3a"/><path d="M76 38v36l32-18z" fill="#ffd86b" stroke="#ffd86b" stroke-width="5" stroke-linejoin="round"/><rect x="128" y="50" width="48" height="76" rx="11" fill="#ff7a3c" stroke="#0a5bd0" stroke-width="7"/><circle cx="152" cy="80" r="13" fill="#fff"/><path d="M143 108h18" stroke="#fff" stroke-width="5" stroke-linecap="round"/>`,
  },
};
/** Снежинки на одних и тех же местах при каждом запуске */
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const snow = (n: number) =>
  Array.from({ length: n }, () => {
    const r = 1.5 + rnd() * rnd() * 5;
    return `<circle cx="${(rnd() * 512).toFixed()}" cy="${(rnd() * 440).toFixed()}" r="${r.toFixed(1)}" opacity="${(0.45 + rnd() * 0.5).toFixed(2)}"/>`;
  }).join("");
const drifts = `<path d="M0 478q60-34 128-16t130 2 122-8 132 8v60H0z" fill="#fff"/><path d="M0 492q80-22 170-8t190-3 152 2v40H0z" fill="#cfe4ff"/>`;

const pages: Record<string, string> = {};
for (const [name, { x, y, wide, ground, art }] of Object.entries(CARDS)) {
  const tile = CHANNELS[TILES.findIndex((t) => t.game === name || t.story === name)];
  const drawing = art ?? tile!.art.replace(/<path fill="#\w+" d="M0 [^"]*"\/>/g, "");
  pages[name] = `<svg class="over" viewBox="${x - wide / 2} ${y - wide / 2} ${wide} ${wide}">${ground}${drawing}</svg>`;
}
const studio = `<div class="garland"><i></i><i></i></div><svg class="over" viewBox="0 0 512 512"><g fill="#fff">${snow(46)}</g></svg>`;
pages.brand = `${studio}<img class="logo" src="file://${web}/brand/logo-dark.svg">${host}<svg class="over" viewBox="0 0 512 512">${drifts}</svg>`;

const page = (inside: string) => `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="file://${web}/hello.css"><style>
html,body{width:512px;height:512px;margin:0;padding:0;overflow:hidden;background:#0a3f95}
body::before{inset:0;height:auto;width:auto}
body>*{position:absolute}
*{animation:none!important}
svg text{font-family:"Golos",sans-serif}
.garland{left:0;right:0;top:0}
.logo{left:36px;top:58px;width:440px;height:auto}
.host.cheer{left:36px;top:168px;bottom:auto;width:500px;max-width:none;height:auto;margin:0}
.over{inset:0;width:512px;height:512px}
</style><body>${inside}</body>`;
const file = `${web}/cover-tmp.html`;
const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server", "--allow-file-access-from-files"] });
const tab = await browser.newPage({ viewport: { width: 512, height: 512 } });
for (const [name, inside] of Object.entries(pages)) {
  await Bun.write(file, page(inside));
  await tab.goto(`file://${file}`);
  await tab.evaluate(() => document.fonts.ready);
  await tab.screenshot({ path: `${out}/${name}.jpg`, type: "jpeg", quality: 88 });
}
await browser.close();
rmSync(file);
