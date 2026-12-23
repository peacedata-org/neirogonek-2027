/** Картинка для ссылки в мессенджерах, 1200×630. Собрана из рисунков лендинга и эфира.
 *  bun tools/art/og.ts [куда], по умолчанию app/web/hello/og.jpg */
import { chromium } from "../../app/node_modules/playwright-core";

const web = `${import.meta.dir}/../../app/web`;
const out = process.argv[2] ?? `${web}/hello/og.jpg`;
const hello = await Bun.file(`${web}/hello.html`).text();
const host = /<svg class="host cheer".*?<\/svg>/s.exec(hello)![0];

/** Снежинки на одних и тех же местах при каждом запуске */
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const snow = Array.from({ length: 70 }, () => {
  const r = 1.5 + rnd() * rnd() * 7;
  return `<circle cx="${(rnd() * 1200).toFixed()}" cy="${(rnd() * 600).toFixed()}" r="${r.toFixed(1)}" opacity="${(0.45 + rnd() * 0.5).toFixed(2)}"/>`;
}).join("");

const page = `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="file://${web}/hello.css"><style>
html,body{width:1200px;height:630px;margin:0;padding:0;overflow:hidden;background:#0a3f95}
body::before{inset:0;height:auto;width:auto}
body>*{position:absolute}
*{animation:none!important}
.garland{left:0;right:0;top:0}
.logo{left:46px;top:74px;width:660px;height:auto}
.with{left:50px;top:262px;margin:0;color:#ffd86b;font:400 66px/1.08 "Dela",sans-serif;text-shadow:0 5px 0 #a94f0c}
.pill{left:50px;top:436px;margin:0;padding:14px 30px 17px;border-radius:40px;background:#e01f2d;box-shadow:0 7px 0 #8d0d18;color:#fff;font:700 35px/1.1 "PT Sans",sans-serif}
.host.cheer{right:8px;bottom:0;width:535px;max-width:none;height:auto;margin:0}
.over{inset:0;width:1200px;height:630px}
</style><body><div class="garland"><i></i><i></i></div>
<svg class="over" viewBox="0 0 1200 630"><g fill="#fff">${snow}</g></svg>
<img class="logo" src="file://${web}/brand/logo-dark.svg"><p class="with">с Аркадием<br>Мандариновым</p>
<p class="pill">Караоке и игры для всей компании</p>${host}
<svg class="over" viewBox="0 0 1200 630"><path d="M0 600q110-46 250-22t270 4 250-6 220 10 210-22v70H0z" fill="#fff"/><path d="M0 616q160-30 330-12t380-4 490 0v40H0z" fill="#cfe4ff"/></svg>
</body>`;
const file = `${web}/og-tmp.html`;
await Bun.write(file, page);
const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server", "--allow-file-access-from-files"] });
const tab = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await tab.goto(`file://${file}`);
await tab.evaluate(() => document.fonts.ready);
await tab.screenshot({ path: out, type: "jpeg", quality: 88 });
await browser.close();
await Bun.file(file).delete();
