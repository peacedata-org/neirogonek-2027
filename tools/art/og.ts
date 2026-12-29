/** Картинка для ссылки в мессенджерах, 1200×630. Собрана из рисунков лендинга и эфира.
 *  Аркадий выглядывает из телевизора, к нему летят просьбы с телефонов гостей.
 *  bun tools/art/og.ts [куда] [c1|c2|c3], по умолчанию c3 в app/web/hello/og.jpg
 *  Открытка для «Поделиться», Аркадий в подарочной коробке: bun tools/art/og.ts app/web/hello/gift.jpg gift */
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

const at = (x: number, y: number, s: number, turn: number, inner: string) =>
  `<g transform="translate(${x} ${y}) rotate(${turn}) scale(${s})">${inner}</g>`;
const label = (x: number, y: number, size: number, text: string, color = "#21201f") =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${color}" text-anchor="middle">${text}</text>`;

/** Аркадий по пояс: из рисунка лендинга убираем ноги, трусы и коврик */
const bust = host.slice(host.indexOf('<path d="M112 420h116'), host.lastIndexOf("</svg>"));

/** Телевизор из мультиков программы (web/toons.ts), экран 640×360. Аркадий высунулся: снизу его режет экран, сверху и сбоку нет */
const tv = (size: number, x: number) =>
  `<path d="M250-70l60 60M400-80l-60 70" stroke="#c9954a" stroke-width="9" stroke-linecap="round"/><path d="M90 430l-26 74M550 430l26 74" stroke="#4a2512" stroke-width="20" stroke-linecap="round"/><rect x="-34" y="-30" width="708" height="476" rx="42" fill="#7b4526"/><clipPath id="glass"><rect width="640" height="360" rx="26"/></clipPath><g clip-path="url(#glass)"><rect width="640" height="360" fill="#7a1730"/><circle cx="${x + 170 * size}" cy="150" r="270" fill="#a81a2a"/></g><path d="M10 404h420" stroke="#4a2512" stroke-width="22" stroke-dasharray="6 6"/><circle cx="520" cy="404" r="19" fill="#f4d9a4"/><circle cx="590" cy="404" r="19" fill="#f4d9a4"/><clipPath id="out"><path d="M-300-500H1000V360H-300z"/></clipPath><g clip-path="url(#out)">${at(x, 360 - 412 * size, size, 0, bust)}</g>`;

/** Телефон в руке, 260×500. button: нажатая жёлтая кнопка пульта */
const phone = (button: string, rest: string[], cloth: string, skin = "#f2bb96", grip = 0) =>
  `<path d="M130 460V900" stroke="${cloth}" stroke-width="150"/><path d="M56 540h148v34H56z" fill="#fff"/><rect x="30" y="340" width="200" height="205" rx="70" fill="${skin}"/><rect x="-14" y="-14" width="288" height="528" rx="44" fill="#111318"/><rect width="260" height="500" rx="32" fill="#fff"/><rect x="85" y="14" width="90" height="16" rx="8" fill="#111318"/><rect x="16" y="52" width="228" height="112" rx="30" fill="#ffdd00"/>${label(130, 126, 62, button)}${rest.map((t, i) => `<rect x="16" y="${180 + i * 92}" width="228" height="78" rx="24" fill="#f3f1ef"/>${label(130, 232 + i * 92, 40, t)}`).join("")}<g fill="${skin}" transform="translate(0 ${grip})"><rect x="-34" y="300" width="62" height="42" rx="21"/><rect x="-36" y="348" width="64" height="42" rx="21"/><rect x="-34" y="396" width="62" height="42" rx="21"/><path d="M302 600q-4-160-20-258 0-34-26-34-24 0-26 32l-6 74q0 90 36 186z"/></g>`;

/** Просьба летит к экрану: плашка и хвост из точек. Нота из мультиков программы */
const ask = (x: number, y: number, turn: number, w: number, text: string, size = 52) =>
  at(x, y, 1, turn, `<rect x="${-w / 2}" y="-40" width="${w}" height="88" rx="42" fill="#b9821a"/><rect x="${-w / 2}" y="-46" width="${w}" height="86" rx="42" fill="#ffdd00"/>${label(0, 15, size, text)}`);
const song = (x: number, y: number) =>
  at(x, y, 1, 6, `<circle cy="6" r="46" fill="#a4124a"/><circle r="46" fill="#fa5797"/><path transform="translate(-11 20) scale(.8)" d="M0 0v-46l34-8v46a13 10 0 1 1-8-9v-26l-18 4v39a13 10 0 1 1-8 0z" fill="#fff"/>`);
const trail = (d: string) =>
  `<path d="${d}" fill="none" stroke="#ffdd00" stroke-width="13" stroke-linecap="round" stroke-dasharray="1 27"/>`;

/** Подарок открыт: внутри Аркадий, а крышка у него вместо шапки. Коробка 520×234, крышка 330×66 и бант над ней */
const box = `<path d="M8 0h504l-22 220a16 16 0 0 1-16 14H46a16 16 0 0 1-16-14z" fill="#e5262f"/><path d="M8 0h504l-3 28H11z" fill="#a90f1a"/><path d="M214 0h92v234h-92z" fill="#ffdd00"/><path d="M214 0h92v28h-92z" fill="#d99a00"/><rect x="-12" y="-26" width="544" height="38" rx="15" fill="#ff4b4b"/><path d="M212-26h96v38h-96z" fill="#ffe84d"/>`;
const lid = `<rect width="330" height="66" rx="20" fill="#ff4b4b"/><path d="M0 40h330v6a20 20 0 0 1-20 20H20A20 20 0 0 1 0 46z" fill="#c4141f"/><path d="M134 0h64v66h-64z" fill="#ffdd00"/><path d="M134 40h64v26h-64z" fill="#d99a00"/><path d="M160 4C92 8 28-8 24-54 20-96 78-108 116-76c30 24 42 50 44 80zM172 4c68 4 132-12 136-58 4-42-54-54-92-22-30 24-42 50-44 80z" fill="#ffdd00"/><path d="M140-12c-38 0-74-10-78-36-2-22 26-24 44-10 20 14 28 30 34 46zM192-12c38 0 74-10 78-36 2-22-26-24-44-10-20 14-28 30-34 46z" fill="#d99a00"/><rect x="132" y="-34" width="68" height="50" rx="20" fill="#ffe84d"/>`;
const mandarin = `<circle r="17" fill="#ff8a1f"/><path d="M-12-6c2-5 6-8 11-8-3 3-6 6-7 10-1 3-5 1-4-2z" fill="#ffc27a"/><g fill="#e06c0a"><circle cx="7" cy="6" r="1.3"/><circle cx="1" cy="10" r="1.3"/><circle cx="10" cy="-2" r="1.3"/></g><path d="M0-14c2-8 10-11 19-8-2 8-10 12-19 8z" fill="#0a9a3c"/>`;
const star = (x: number, y: number, s: number) =>
  at(x, y, s, 0, `<path d="M0-20l5 15 15 5-15 5-5 15-5-15-15-5 15-5z" fill="#ffdd00"/>`);

const TOAST = ["Анекдот", "Песня"];
const SONG = ["Тост", "Игры"];
const layouts = {
  c1: {
    css: `.logo{left:46px;top:62px;width:540px}
.with{left:48px;top:206px;font-size:62px}`,
    text: `<p class="with">Просите тост<br>с телефона!</p>`,
    art: `${at(640, 214, 0.76, 0, tv(1.42, 50))}
${trail("M190 392Q300 345 420 388")}
${at(80, 392, 0.68, -8, phone("Тост", TOAST, "#c3222f", "#f2bb96", -120))}${at(318, 412, 0.68, 7, phone("Песня", SONG, "#1d8a5b", "#f6c9a8", -120))}
${ask(510, 398, -6, 190, "Тост!")}${song(556, 502)}`,
  },
  c3: {
    css: `.logo{left:46px;top:58px;width:500px}
.with{left:48px;top:192px;font-size:54px}`,
    text: `<p class="with">Включу любую<br>песню и скажу<br>тост!</p>`,
    art: `${at(640, 214, 0.76, 0, tv(1.42, 50))}
${trail("M250 420Q340 380 420 394")}
${at(80, 412, 0.64, -8, phone("Песня", ["Тост", "Анекдот"], "#c3222f", "#f2bb96", -120))}${at(300, 428, 0.64, 7, phone("Тост", ["Анекдот", "Игры"], "#1d8a5b", "#f6c9a8", -120))}
${ask(510, 408, -6, 190, "Тост!")}${song(556, 508)}`,
  },
  gift: {
    css: `.logo{left:46px;top:62px;width:500px}
.with{left:46px;top:206px;font-size:92px}
.more{left:44px;top:440px;margin:0;padding:8px 30px 14px;border-radius:44px;background:#ffdd00;box-shadow:0 6px 0 #b9821a;color:#21201f;font:700 42px/1.15 "PT Sans",sans-serif}`,
    text: `<p class="with">Вам<br>подарок!</p><p class="more">Караоке, игры и тосты</p>`,
    art: `<clipPath id="in"><path d="M400-200H1300V424H400z"/></clipPath><g clip-path="url(#in)">${at(676, 48, 1, 0, bust)}</g>${at(757, 97, 0.56, -5, lid)}${at(594, 416, 1, 0, box)}
${at(1130, 566, 2.2, 10, mandarin)}${at(574, 572, 1.8, -14, mandarin)}${star(640, 128, 1.5)}${star(690, 226, 0.9)}${star(1086, 150, 1.3)}${star(604, 300, 0.9)}`,
  },
  c2: {
    css: `.logo{left:366px;top:46px;width:540px}
.pill{left:50%;top:531px;transform:translateX(-50%);margin:0;padding:5px 40px 12px;border-radius:48px;background:#e01f2d;box-shadow:0 7px 0 #8d0d18;color:#fff;font:700 62px/1.1 "PT Sans",sans-serif;white-space:nowrap}`,
    text: `<p class="pill">Гости просят, Аркадий отвечает</p>`,
    art: `${at(370, 222, 0.72, 0, tv(1.24, 109))}
${at(54, 226, 0.72, -8, phone("Тост", TOAST, "#c3222f", "#f2bb96", -70))}${at(956, 200, 0.72, 8, phone("Песня", SONG, "#1d8a5b", "#f6c9a8", -70))}
${ask(322, 232, -8, 190, "Тост!")}${song(892, 236)}`,
  },
};
const card = layouts[(process.argv[3] ?? "c3") as keyof typeof layouts];

const page = `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="file://${web}/hello.css"><style>
html,body{width:1200px;height:630px;margin:0;padding:0;overflow:hidden;background:#0a3f95}
body::before{inset:0;height:auto;width:auto;background:url("file://${web}/hello/hall.svg") 50% 100%/cover}
body>*{position:absolute}
*{animation:none!important}
.garland{left:0;right:0;top:0}
.logo{height:auto}
.with{margin:0;color:#ffd86b;font:400 62px/1.08 "Dela",sans-serif;text-shadow:0 5px 0 #a94f0c}
.over{inset:0;width:1200px;height:630px}
.over text{font-family:"PT Sans",sans-serif;font-weight:700}
${card.css}
</style><body><div class="garland"><i></i><i></i></div>
<svg class="over" viewBox="0 0 1200 630"><g fill="#fff">${snow}</g></svg>
<svg class="over" viewBox="0 0 1200 630">${card.art}<path d="M0 600q110-46 250-22t270 4 250-6 220 10 210-22v70H0z" fill="#fff"/><path d="M0 616q160-30 330-12t380-4 490 0v40H0z" fill="#cfe4ff"/></svg>
<img class="logo" src="file://${web}/brand/logo-dark.svg">${card.text}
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
