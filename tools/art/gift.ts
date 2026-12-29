/** Открытка для «Поделиться», 1200×630: Аркадий в подарочной коробке. Коробка, бант и мандарины из Blender,
 *  сам Аркадий плоский, из рисунка лендинга, надписи косыми плашками.
 *  bun tools/art/gift.ts [куда] [проб на точку], по умолчанию app/web/hello/gift.jpg и 256 */
import { mkdirSync } from "node:fs";
import { chromium } from "../../app/node_modules/playwright-core";

const web = `${import.meta.dir}/../../app/web`;
const tmp = `${import.meta.dir}/../../cache/gift`;
const [out = `${web}/hello/gift.jpg`, samples = "256"] = process.argv.slice(2);
mkdirSync(tmp, { recursive: true });

const hello = await Bun.file(`${web}/hello.html`).text();
const host = /<svg class="host cheer".*?<\/svg>/s.exec(hello)![0];
/** По пояс: без ног, трусов и коврика */
const bust = host
  .slice(host.indexOf('<path d="M112 420h116'), host.lastIndexOf("</svg>"))
  // Белая бабочка на белой манишке: издали её видно только с обводкой
  .replace(
    'v50z" fill="#fff"/><circle r="11"',
    'v50z" fill="#fff" stroke="#a9b0bf" stroke-width="4" stroke-linejoin="round"/><circle r="11"',
  );
if (!bust.includes("#a9b0bf")) throw new Error("В рисунке Аркадия поменялась бабочка");

const browser = await chromium.launch({
  channel: "chrome",
  args: ["--no-proxy-server", "--allow-file-access-from-files"],
});
const shot = async (name: string, width: number, height: number, page: string, path: string) => {
  await Bun.write(`${tmp}/${name}.html`, `<!doctype html><meta charset="utf-8">${page}`);
  const tab = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 3 });
  await tab.goto(`file://${tmp}/${name}.html`);
  await tab.evaluate(() => document.fonts.ready);
  await tab.screenshot({ path, omitBackground: true });
  await tab.close();
};

// Белая кайма, как у наклейки: тот же рисунок, весь белый и толще
await shot(
  "host",
  480,
  600,
  `<style>*{margin:0;animation:none!important}svg{display:block}.edge *{fill:#fff!important;stroke:#fff!important;stroke-width:18px!important;stroke-linejoin:round;opacity:1!important}</style><svg width="480" height="600" viewBox="0 0 480 600"><g transform="translate(8 0)"><g class="edge">${bust}</g>${bust}</g></svg>`,
  `${tmp}/host.png`,
);

const scene = Bun.spawnSync(
  ["blender", "-b", "--factory-startup", "-P", `${import.meta.dir}/gift.py`, "--"].concat(
    `${tmp}/host.png`,
    `${tmp}/scene.png`,
    "2",
    samples,
  ),
);
const log = scene.stdout.toString() + scene.stderr.toString();
if (!log.includes("Saved:")) throw new Error(log.slice(-2000));

await shot(
  "card",
  1200,
  630,
  `<style>
@font-face{font-family:Dela;src:url(${web}/hello/dela-400-cyrillic.woff2);unicode-range:U+0400-04FF}
@font-face{font-family:Dela;src:url(${web}/hello/dela-400-latin.woff2);unicode-range:U+0000-00FF}
@font-face{font-family:Golos;font-weight:400 900;src:url(${web}/fonts/golos.woff2)}
*{margin:0}
body{position:relative;width:1200px;height:630px;overflow:hidden;background:url(scene.png) 0 0/100% 100%;color:#100f15}
.big{position:absolute;left:44px;top:92px;transform:rotate(-3deg);transform-origin:0 0;font:400 78px/1.1 Dela;letter-spacing:-.02em;color:#100f15}
.big p{width:max-content;padding:4px 26px 16px;background:#100f15;color:#fff;box-shadow:9px 9px 0 #f237f0}
.big p+p{margin:-2px 0 0 34px;padding:2px 24px 12px;font-size:56px;background:#fff;color:#100f15}
.what{position:absolute;left:50px;top:312px;font:800 43px/1.2 Golos}
.logo{position:absolute;left:46px;top:462px;padding:8px 24px 13px;background:#100f15;box-shadow:9px 9px 0 #f237f0;transform:rotate(-3deg)}
.logo img{display:block;width:396px}
</style><div class="big"><p>Вам подарок!</p><p>Внутри Аркадий</p></div>
<p class="what">Поставит песню, скажет<br>тост, устроит игры</p><div class="logo"><img src="${web}/brand/logo-still.svg"></div>`,
  `${tmp}/card.png`,
);
await browser.close();
// Снято втрое крупнее: после уменьшения косые края плашек гладкие
const small = Bun.spawnSync(
  ["magick", `${tmp}/card.png`, "-filter", "Lanczos", "-resize", "1200x630!", "-strip", "-quality", "88"].concat(
    "-sampling-factor",
    "4:4:4",
    out,
  ),
);
if (!small.success) throw new Error(small.stderr.toString());
