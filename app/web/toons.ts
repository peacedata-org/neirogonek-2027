/** Мультики в программе передач: сценка из нескольких кадров, камера ездит, шаги снизу можно нажимать. */
import { telly } from "./arrows.ts";
import "./toons.css";
import host from "./hello/ph-host.webp";
import moment from "./hello/ph-moment.webp";
import remote from "./hello/ph-remote.webp";
import songs from "./hello/ph-songs.webp";

type Shot = {
  name: string;
  text: string;
  ms: number;
  /** Куда смотрит камера: центр и ширина кадра */ cam: [number, number, number];
};
type Toon = { label: string; scene: () => string; shots: Shot[] };

// Из чего собраны сценки

let ids = 0;
/** Кусок сцены, который виден только в кадрах `on`. pop: появляется с подскоком */
const on = (steps: string, inner: string, kind = "") => `<g data-on="${steps}" class="${kind}"><g>${inner}</g></g>`;
/** Кусок, который переезжает: «кадр: x y размер поворот» */
const move = (path: Record<number, [number, number, number?, number?]>, inner: string, kind = "") =>
  `<g class="mv ${kind}" data-path='${JSON.stringify(path)}'>${inner}</g>`;
const at = (x: number, y: number, s: number, inner: string) =>
  `<g transform="translate(${x} ${y}) scale(${s})">${inner}</g>`;
const words = (x: number, y: number, size: number, text: string, color = "#fff3d9", kind = "") =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${color}" class="${kind}">${text}</text>`;

type Look = { cloth: string; skin?: string; hair: string; style: "short" | "bun" | "long" | "bald" | "cap" };
const HAIR = {
  short: `<path d="M-50-150q-6-66 50-66t50 66q-10-30-34-32-34 10-66 32z"/>`,
  bun: `<circle cy="-218" r="24"/><path d="M-50-146q-6-68 50-68t50 68q-14-36-50-36t-50 36z"/>`,
  long: `<path d="M-50-150q-6-66 50-66t50 66q-6-26-26-36-36 18-74 36z"/>`,
  bald: `<path d="M-52-150q-4-22 6-34l6 30zM52-150q4-22-6-34l-6 30z"/>`,
  cap: "",
};
/** Гость по пояс. sing: в каких кадрах поёт или кричит */
function guest({ cloth, skin = "#f2bb96", hair, style }: Look, sing = "") {
  const back = style === "long" ? `<path d="M-54-160q0-58 54-58t54 58v76h-108z" fill="${hair}"/>` : "";
  const cap =
    style === "cap"
      ? `<path d="M-52-168q-4-54 52-54 20-30 62-6-20 10-12 62z" fill="#d8283c"/><rect x="-60" y="-182" width="120" height="26" rx="13" fill="#fff"/><circle cx="66" cy="-222" r="14" fill="#fff"/>`
      : "";
  return `<g class="guest" data-sing="${sing}">${back}<path d="M-84 0q0-98 84-98t84 98z" fill="${cloth}"/><path d="M-16-118h32v26q-16 14-32 0z" fill="#d99a72"/><g class="nod"><ellipse cy="-152" rx="48" ry="54" fill="${skin}"/><g fill="${hair}">${HAIR[style]}</g>${cap}<g fill="#2a1a14" class="eyes"><circle cx="-18" cy="-150" r="5.500"/><circle cx="18" cy="-150" r="5.500"/></g><g fill="#ff8a7a" opacity=".45"><circle cx="-32" cy="-134" r="9"/><circle cx="32" cy="-134" r="9"/></g><path class="smile" d="M-15-126q15 14 30 0" fill="none" stroke="#7a2b20" stroke-width="5" stroke-linecap="round"/><ellipse class="mouth-o" cy="-120" rx="13" ry="14" fill="#6a1420"/></g></g>`;
}
const VERA: Look = { cloth: "#c3222f", hair: "#7a3b1e", style: "bun" };
const GENA: Look = { cloth: "#2f7bff", hair: "#3a2a22", style: "short" };
const ZINA: Look = { cloth: "#1d8a5b", hair: "#e0a23a", style: "long", skin: "#f6c9a8" };
const PETYA: Look = { cloth: "#8a4fd8", hair: "#c9c4bd", style: "bald" };
const KID: Look = { cloth: "#ff9a3d", hair: "#7a3b1e", style: "cap", skin: "#f6c9a8" };
const arm = (x: number, y: number, cloth: string, skin = "#f2bb96", flip = 1) =>
  `<g transform="translate(${x} ${y}) scale(${flip} 1)"><path d="M0 0q50-20 54-110" fill="none" stroke="${cloth}" stroke-width="34" stroke-linecap="round"/><circle cx="55" cy="-132" r="21" fill="${skin}"/></g>`;

/** Аркадий с лендинга, но без коробки и крышки на голове */
const HOST = () => {
  const host = document.querySelector(".side .pop")!.cloneNode(true) as Element;
  host.querySelector(".hat")!.remove();
  return host.innerHTML;
};
/** Аркадий. sing: в каких кадрах говорит */
const arkady = (sing = "") => `<g class="host" data-sing="${sing}">${HOST()}</g>`;

const notes = (color = "#f3c465") =>
  `<g class="notes" fill="${color}"><path d="M0 0v-46l34-8v46a13 10 0 1 1-8-9v-26l-18 4v39a13 10 0 1 1-8 0z"/><path d="M90-30v-46l34-8v46a13 10 0 1 1-8-9v-26l-18 4v39a13 10 0 1 1-8 0z"/><path d="M180 10v-46l34-8v46a13 10 0 1 1-8-9v-26l-18 4v39a13 10 0 1 1-8 0z"/></g>`;
const hand = `<path d="M17 5a5 5 0 0 1 10 0v20l12 3q6 2 5 8l-3 14q-2 8-10 8H20q-5 0-8-5L3 38q-2-4 2-6t7 1l5 5z" transform="scale(2.600) translate(-22 0)" fill="#fff" stroke="#21201f" stroke-width="2.500" stroke-linejoin="round"/>`;
const bubble = (x: number, y: number, w: number, lines: string[], side: "left" | "right" = "left") => {
  const h = 40 + lines.length * 46;
  const tail = side === "left" ? `M40 ${h - 6}l-46 48 96-48z` : `M${w - 40} ${h - 6}l46 48-96-48z`;
  return at(
    x,
    y,
    1,
    `<rect width="${w}" height="${h}" rx="26" fill="#fff3d9"/><path d="${tail}" fill="#fff3d9"/>${lines.map((t, i) => words(w / 2, 58 + i * 46, 36, t, "#241703", "mid")).join("")}`,
  );
};
const heart = "M0 20C-60-20-34-66 0-34 34-66 60-20 0 20z";
const confetti = `<g class="confetti">${Array.from({ length: 34 }, (_, i) => `<rect x="${(i * 197) % 1560}" y="${-40 - ((i * 83) % 500)}" width="16" height="22" rx="4" fill="${["#f3c465", "#ff6b6b", "#7ec8ff", "#8fd06a", "#f58a2c"][i % 5]}" transform="rotate(${(i * 47) % 90} ${(i * 197) % 1560} 0)"/>`).join("")}</g>`;

/** Телевизор: внутри экран 640×360 */
function tv(x: number, y: number, s: number, screen: string) {
  const id = `tv${++ids}`;
  return at(
    x,
    y,
    s,
    `<path d="M250-70l60 60M400-80l-60 70" stroke="#c9954a" stroke-width="9" stroke-linecap="round"/><path d="M90 430l-26 74M550 430l26 74" stroke="#4a2512" stroke-width="20" stroke-linecap="round"/><rect x="-34" y="-30" width="708" height="476" rx="42" fill="#7b4526"/><clipPath id="${id}"><rect width="640" height="360" rx="26"/></clipPath><g clip-path="url(#${id})"><rect width="640" height="360" fill="#0b1c3a"/>${screen}</g><path d="M10 404h420" stroke="#4a2512" stroke-width="22" stroke-dasharray="6 6"/><circle cx="520" cy="404" r="19" fill="#f4d9a4"/><circle cx="590" cy="404" r="19" fill="#f4d9a4"/>`,
  );
}
const studio = (inner: string) =>
  `<rect width="640" height="360" fill="#1d4680"/><path d="M0 0h640v30q-40 26-80 0t-80 0-80 0-80 0-80 0-80 0-80 0-80 0z" fill="#8f1d3a"/>${inner}<path d="M0 312h640v60H0z" fill="#7c4322"/><path d="M0 306h640v14H0z" fill="#a8633a"/>`;
/** Телефон с настоящим экраном пульта, 260×500. Снимки делает test/phones.ts */
function phone(screen: string, extra = "") {
  const id = `ph${++ids}`;
  return `<rect x="-14" y="-14" width="288" height="528" rx="44" fill="#111318"/><clipPath id="${id}"><rect width="260" height="500" rx="32"/></clipPath><g clip-path="url(#${id})"><image href="${screen}" width="260" height="500"/>${extra}</g>`;
}
/** Палец жмёт кнопку: подсветка по её размеру, круги и рука. x и y — середина кнопки */
const press = (x: number, y: number, w: number, h: number) =>
  `<rect x="${x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" rx="13" class="tapped"/>${at(x, y, 1, `<circle r="34" class="ripple"/>`)}`;
const finger = (x: number, y: number) => at(x, y, 0.62, `<g class="tap">${hand}</g>`);

const window_ = (x: number, y: number, extra = "") =>
  at(
    x,
    y,
    1,
    `<rect width="260" height="270" fill="#0a1730"/><circle cx="60" cy="56" r="24" fill="#fff3d9"/><path d="M0 220h40v-60h50v50h40v-80h50v70h40v-40h40v110H0z" fill="#162a4e"/>${extra}<path d="M0 244q70-26 130-6t130-8v40H0z" fill="#dfe9f7"/><g class="flakes" fill="#fff"><circle cx="40" cy="30" r="4"/><circle cx="110" cy="90" r="5"/><circle cx="190" cy="50" r="4"/><circle cx="230" cy="150" r="5"/><circle cx="80" cy="170" r="4"/></g><path d="M0 0h260v270H0zM130 0v270" fill="none" stroke="#e8d6b0" stroke-width="14"/><path d="M-20 270h300v18H-20z" fill="#e8d6b0"/>`,
  );
const tree = (x: number, y: number, s: number) =>
  at(
    x,
    y,
    s,
    `<path d="M0-330l90 130h-44l76 110H60L150 40h-300l90-130h-62l76-110h-44z" fill="#1d5b43"/><path d="M0-330l90 130h-44l76 110H60L150 40H0z" fill="#174a37"/><rect x="-22" y="40" width="44" height="40" fill="#5b3018"/><path d="M0-372l12 28 30 2-23 20 8 29-27-16-27 16 8-29-23-20 30-2z" fill="#f3c465"/><g class="lamps"><circle cx="-30" cy="-170" r="10" fill="#ff6b6b"/><circle cx="36" cy="-120" r="10" fill="#7ec8ff"/><circle cx="-54" cy="-60" r="11" fill="#f3c465"/><circle cx="50" cy="-20" r="11" fill="#ff6b6b"/><circle cx="-10" cy="10" r="11" fill="#7ec8ff"/></g>`,
  );
const room = (wall = "#1d4680") =>
  `<rect x="-400" y="-300" width="2400" height="1060" fill="${wall}"/><g fill="#fff" opacity=".05">${Array.from({ length: 12 }, (_, i) => `<rect x="${-380 + i * 200}" y="-300" width="90" height="1060"/>`).join("")}</g><rect x="-400" y="740" width="2400" height="600" fill="#3a2016"/><rect x="-400" y="728" width="2400" height="16" fill="#e8d6b0"/>`;
const garland = `<path d="M-60 30q220 110 440 0t440 0 440 0 440 0" fill="none" stroke="#0c1f42" stroke-width="6"/><g class="lamps">${Array.from({ length: 16 }, (_, i) => `<circle cx="${10 + i * 110}" cy="${i % 4 === 1 || i % 4 === 2 ? 88 : 62}" r="13" fill="${["#f3c465", "#ff6b6b", "#7ec8ff", "#8fd06a"][i % 4]}"/>`).join("")}</g>`;

const salad = `<g><circle cx="-34" cy="-46" r="20" fill="#8fd06a"/><circle cx="0" cy="-56" r="22" fill="#ffe08a"/><circle cx="34" cy="-46" r="20" fill="#ff9d5c"/><circle cx="-14" cy="-44" r="14" fill="#ff9d90"/><path d="M-70-40H70q0 58-70 58t-70-58z" fill="#dff1ff"/><path d="M-70-40H70l-3 13H-67z" fill="#7ec8ff"/></g>`;
const fur = `<g><path d="M-74-10q0-52 74-52t74 52z" fill="#b8265e"/><path d="M-70-22q14-10 28 0t28 0 28 0 28 0 28 0" stroke="#fff" stroke-width="7" fill="none"/><path d="M-86-10H86q-10 26-86 26T-86-10z" fill="#fff"/></g>`;
const oranges = `<g fill="#f58a2c"><circle cx="-22" r="20"/><circle cx="22" r="20"/><circle cy="-30" r="20"/></g><path d="M-2-50q10-16 24-8-6 14-24 8z" fill="#2f7a4f"/>`;
const glass = `<path d="M-16-70h32l-5 40q-11 12-22 0z" fill="#ffe7a3" opacity=".9"/><path d="M0-24V0M-14 0h28" stroke="#fff3d9" stroke-width="5"/>`;
const table = (y = 700, food = "") =>
  `<path d="M860 ${y}h760v260H860z" fill="#fff"/><path d="M860 ${y}h760v36q-32 30-64 0t-64 0-64 0-64 0-64 0-64 0-64 0-64 0-64 0-64 0-64 0-56 0z" fill="#d8283c"/>${food}`;

const cat = (sing = "") =>
  `<g class="sonya" data-sing="${sing}"><path class="belly" d="M60 232Q20 120 170 62q170-58 290 26 84 62 62 144z" fill="#8b8f9c"/><g stroke="#666a78" stroke-width="17" fill="none" stroke-linecap="round"><path d="M256 54q26 40 6 92M324 52q30 42 10 98M390 68q30 38 14 86"/></g><path d="M360 232q-14-104 82-104 70 8 78 104z" fill="#969aa7"/><path d="M536 196q-6 44-110 44H270" stroke="#767a88" stroke-width="40" fill="none" stroke-linecap="round"/><rect x="8" y="196" width="140" height="44" rx="22" fill="#b9bdc8"/><g transform="translate(-6 34) scale(.92)"><path d="M28 92L30 14q2-12 12-4l56 46zM212 92l-2-78q-2-12-12-4l-56 46z" fill="#9a9eab"/><path d="M42 72l2-40 32 26zM198 72l-2-40-32 26z" fill="#e8a3a3"/><path d="M120 44c62 0 104 36 104 86s-46 74-104 74S16 180 16 130s42-86 104-86z" fill="#a3a7b4"/><path d="M96 50l8 34M120 46v38M144 50l-8 34" stroke="#666a78" stroke-width="10" stroke-linecap="round"/><ellipse cx="96" cy="166" rx="32" ry="24" fill="#cfd2da"/><ellipse cx="144" cy="166" rx="32" ry="24" fill="#cfd2da"/><path d="M108 146h24q2 10-12 16-14-6-12-16z" fill="#e58b8b"/><path d="M120 162v8q-8 12-20 6M120 170q8 12 20 6" stroke="#2c2f3a" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M56 124q18 16 38 0" stroke="#2c2f3a" stroke-width="7" fill="none" stroke-linecap="round"/><path class="shut" d="M146 124q18 16 38 0" stroke="#2c2f3a" stroke-width="7" fill="none" stroke-linecap="round"/><g class="peek"><ellipse cx="165" cy="122" rx="19" ry="13" fill="#ffd21f"/><ellipse cx="163" cy="122" rx="5" ry="12" fill="#1b0f09"/></g></g></g>`;
const fire = `<g class="flame"><path d="M50 0c6 26 42 40 42 70 0 20-18 30-42 30S8 90 8 70C8 46 30 40 34 18c8 6 12 12 12 20 6-10 8-24 4-38z" fill="#f0641e"/><path d="M50 34c2 20 24 26 24 44 0 12-10 20-24 20s-24-8-24-20c0-18 22-24 24-44z" fill="#ffd05a"/></g>`;
const fireplace = `<rect width="640" height="360" fill="#2a3f6b"/><rect y="300" width="640" height="60" fill="#4a2512"/><path d="M200 60h240v240H200z" fill="#9c5540"/><path d="M236 300V170q0-50 84-50t84 50v130z" fill="#170a06"/>${at(270, 180, 1.1, fire)}<rect x="180" y="48" width="280" height="18" fill="#7c4322"/>${at(170, 210, 0.56, cat())}`;

// Сценки

/** Высота второй песни на снимке */
const MANDARIN = 273;

const QR = Array.from({ length: 121 }, (_, i) => {
  const [x, y] = [i % 11, Math.floor(i / 11)];
  const corner = (x < 4 && y < 4) || (x > 6 && y < 4) || (x < 4 && y > 6);
  return !corner && (i * 7 + x * y * 5) % 9 < 4 ? `<path d="M${x * 20} ${y * 20}h20v20h-20z"/>` : "";
}).join("");
const eye = (x: number, y: number) =>
  `<path d="M${x} ${y}h60v60h-60z" fill="none" stroke="#111318" stroke-width="16"/><path d="M${x + 20} ${y + 20}h20v20h-20z"/>`;
/** Похоже на код, но никуда не ведёт. 220×220 */
const qr = `<rect x="-16" y="-16" width="252" height="252" rx="16" fill="#fff"/><g fill="#111318">${QR}${eye(8, 8)}${eye(152, 8)}${eye(8, 152)}</g>`;

const TOONS: Record<string, Toon> = {
  // Только для урока на телевизоре, server/parts/guide.ts
  start: {
    label: "Телефон наводят на код, и он становится пультом",
    shots: [
      { name: "Код", text: "Камера телефона смотрит на код", ms: 3800, cam: [760, 430, 1340] },
      { name: "Пауза", text: "Круг в середине: пауза", ms: 3000, cam: [1034, 380, 560] },
      { name: "Дальше", text: "Вправо два раза: следующая песня", ms: 3600, cam: [1034, 380, 560] },
      { name: "Меню", text: "Меню: игры и передачи", ms: 3600, cam: [760, 430, 1340] },
    ],
    scene: () =>
      room() +
      garland +
      tv(
        120,
        200,
        1.02,
        on(
          "0",
          `<rect width="640" height="360" fill="#7a1730"/>${at(60, 70, 1, qr)}${words(340, 170, 50, "Это пульт", "#fff3d9")}${words(340, 220, 27, "Наведите камеру", "#fff3d9")}`,
        ) +
          on("12", studio(at(200, 40, 0.68, arkady("1")))) +
          on(
            "3",
            `<rect width="640" height="360" fill="#0b1c3a"/>${["#ff0a8c", "#00c8fb", "#2596ec", "#0a6bea", "#c3222f", "#ff7200", "#6a4bd8", "#0a9a3c", "#f3c465"].map((c, i) => `<rect x="${34 + (i % 3) * 196}" y="${30 + Math.floor(i / 3) * 104}" width="180" height="90" rx="14" fill="${c}"/>`).join("")}<rect x="30" y="26" width="188" height="98" rx="18" fill="none" stroke="#fff" stroke-width="9" class="shine"/>`,
          ),
      ) +
      at(1330, 850, 1.1, guest(GENA, "")) +
      move(
        { 0: [930, 300, 0.92, -7], 1: [900, 200, 1, 0], 3: [930, 210, 0.98, 3] },
        phone(
          remote,
          on(
            "0",
            `<rect width="260" height="500" fill="#5c1026"/><g class="pulse">${at(53, 160, 0.7, qr)}</g><path d="M36 190v-50h50M174 140h50v50M224 290v50h-50M86 340h-50v-50" fill="none" stroke="#ffdd00" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>${words(130, 420, 24, "Наводим…", "#fff3d9", "mid")}`,
          ) +
            on("1", press(130, 164, 72, 72)) +
            on("2", press(191, 164, 46, 46)) +
            on("3", press(191, 281, 118, 38)),
        ) +
          on("1", finger(134, 176)) +
          on("2", finger(194, 172)) +
          on("3", finger(196, 288)),
      ),
  },
  music: {
    label: "Гость выбирает песню на телефоне, она летит в телевизор, и все поют",
    shots: [
      { name: "Выбрали", text: "Зина нашла песню на своём телефоне", ms: 3800, cam: [1080, 480, 720] },
      { name: "Отправили", text: "Нажала, и песня полетела в очередь", ms: 2800, cam: [800, 440, 1500] },
      { name: "Поём", text: "Слова идут по экрану, поют все. Даже Гена", ms: 4200, cam: [830, 440, 1420] },
      { name: "Очередь", text: "Пока поют, остальные уже выбрали свои", ms: 3400, cam: [560, 400, 1150] },
    ],
    scene: () =>
      room() +
      garland +
      tv(
        120,
        200,
        1.02,
        on("01", studio(at(200, 40, 0.68, arkady("0")))) +
          on(
            "23",
            `<rect width="640" height="360" fill="#3b1d6e"/><circle cx="320" cy="150" r="230" fill="#ff5aa8" opacity=".35" class="pulse"/>${at(210, 110, 1.3, notes("#ffd21f"))}<rect y="236" width="640" height="96" fill="#050a16" opacity=".7"/>${words(320, 278, 34, "Мандарины, мандарины,", "#8f9bb8", "mid")}<g class="sung">${words(320, 278, 34, "Мандарины, мандарины,", "#f3c465", "mid")}</g>${words(320, 318, 26, "мы вас чистим до весны", "#fff", "mid")}`,
          ),
      ) +
      move({ 0: [1010, 800], 2: [1010, 800] }, guest(GENA, "2")) +
      move({ 0: [1210, 790] }, guest(ZINA, "2")) +
      move({ 0: [1420, 800] }, guest(PETYA, "2")) +
      table(
        720,
        at(1050, 740, 1, salad) + at(1240, 716, 1, oranges) + at(1400, 740, 1, fur) + at(1530, 742, 1, glass),
      ) +
      move(
        { 0: [890, 270, 0.92, -3], 1: [1064, 620, 0.36, -6], 2: [1064, 1000, 0.3, 0] },
        phone(songs, press(130, MANDARIN, 244, 38)) + finger(150, MANDARIN + 4),
      ) +
      move(
        { 0: [1010, 450, 0.2], 1: [650, 440, 1.35, -8], 2: [650, 440, 0.1] },
        `<g data-on="1"><rect x="-110" y="-34" width="220" height="68" rx="24" fill="#ffdd00"/>${words(0, 10, 30, "♪ Мандарины", "#21201f", "mid")}</g>`,
        "fly",
      ) +
      on("2", at(900, 430, 1.4, notes()) + at(1260, 440, 1.2, notes("#7ec8ff"))) +
      [
        ["2. Тает салат", "Гена"],
        ["3. Ёлки-моталки", "Пётр Ильич"],
        ["4. Шуба-дуба", "Зина опять"],
      ]
        .map(([t, w], i) =>
          on(
            "3",
            at(
              690,
              140 + i * 128,
              1,
              `<g class="late${i}"><rect width="380" height="108" rx="26" fill="#fff"/>${words(28, 48, 32, t!, "#21201f", "b")}${words(28, 84, 24, `заказ: ${w}`, "#7d7f86")}</g>`,
            ),
          ),
        )
        .join(""),
  },
  battle: {
    label: "Две команды разгадывают ребус, а Аркадий судит",
    shots: [
      { name: "Ребус", text: "Кастрюля, компас и селёдка. Какая это песня?", ms: 3400, cam: [560, 400, 1100] },
      { name: "Думаем", text: "«Оливье» шепчется, «Шуба» уже подпрыгивает", ms: 3200, cam: [1080, 585, 1100] },
      { name: "Знаю!", text: "Кто крикнул первым, тот и прав. Иногда", ms: 3000, cam: [1270, 520, 760] },
      { name: "Счёт", text: "Очко «Шубе». Судья очень доволен собой", ms: 3600, cam: [560, 400, 1150] },
    ],
    scene: () =>
      room("#5c1026") +
      garland +
      tv(
        120,
        200,
        1.02,
        on(
          "012",
          `<rect width="640" height="360" fill="#0b1c3a"/>${words(320, 62, 34, "Угадайте песню", "#f3c465", "mid")}${at(130, 210, 1.2, `<path d="M-58-40H58v62q0 24-24 24h-68q-24 0-24-24z" fill="#ff6b6b"/><path d="M-66-52H66v16H-66z" fill="#c3222f"/><circle cy="-60" r="9" fill="#f3c465"/><g class="steam" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round"><path d="M-24-78q-10-14 0-26M4-82q-10-14 0-26M30-78q-10-14 0-26"/></g>`)}${words(236, 226, 56, "+", "#fff", "mid")}${at(330, 205, 1.1, `<circle r="58" fill="#f4d9a4" stroke="#c9954a" stroke-width="10"/><g class="needle"><path d="M0-44l12 44h-24z" fill="#d8283c"/><path d="M0 44l12-44h-24z" fill="#2c2f3a"/></g>`)}${words(424, 226, 56, "+", "#fff", "mid")}${at(530, 210, 1.1, `<path d="M-62 0q50-46 100 0l28-24v48L38 0q-50 46-100 0z" fill="#7ec8ff"/><circle cx="-36" cy="-6" r="6" fill="#0b1c3a"/>`)}`,
        ) +
          on(
            "3",
            `<rect width="640" height="360" fill="#0b1c3a"/>${at(24, 60, 0.72, arkady("3"))}${words(440, 92, 34, "Счёт", "#f3c465", "mid")}<rect x="300" y="120" width="280" height="130" rx="24" fill="#1d3866"/>${words(440, 212, 84, "4 : 5", "#fff", "mid")}${words(366, 292, 26, "Оливье", "#8fd06a", "mid")}${words(516, 292, 26, "Шуба", "#ff7ab0", "mid")}`,
          ),
      ) +
      at(1000, 800, 1, `<g data-bob="1">${guest(GENA, "")}</g>`) +
      at(1140, 800, 0.96, `<g data-bob="1">${guest(PETYA, "")}</g>`) +
      at(1370, 800, 0.98, `<g class="jump">${on("23", arm(56, -56, "#1d8a5b", "#f6c9a8"))}${guest(ZINA, "2")}</g>`) +
      at(1510, 810, 0.82, `<g class="jump b">${on("23", arm(56, -56, "#ff9a3d", "#f6c9a8"))}${guest(KID, "23")}</g>`) +
      table(720, at(1070, 742, 1.1, salad) + at(1440, 742, 1.1, fur)) +
      at(1070, 830, 1, words(0, 20, 40, "Оливье", "#1d8a5b", "mid")) +
      at(1440, 830, 1, words(0, 20, 40, "Шуба", "#b8265e", "mid")) +
      on(
        "1",
        at(
          1070,
          520,
          1,
          words(-70, 0, 90, "?", "#8fd06a", "mid sway") + words(70, -30, 70, "?", "#8fd06a", "mid sway"),
        ),
        "pop",
      ) +
      on("2", bubble(960, 330, 330, ["Знаю! Знаю!"], "right"), "pop") +
      on("3", confetti),
  },
  rest: {
    label: "Все едят, телевизор притих, и в эфире спит кошка",
    shots: [
      { name: "Горячее!", text: "Несут горячее, а эфир гремит", ms: 3000, cam: [800, 440, 1500] },
      { name: "Нажали", text: "Одна кнопка на пульте: «Мы едим»", ms: 3000, cam: [1140, 480, 600] },
      { name: "Тихо", text: "Музыка фоном, в эфире Соня у камина", ms: 3600, cam: [470, 400, 900] },
      { name: "Почти", text: "Корреспондент работает и вне эфира", ms: 3800, cam: [1240, 765, 780] },
    ],
    scene: () =>
      room() +
      garland +
      tv(
        120,
        200,
        1.02,
        on(
          "01",
          `<rect width="640" height="360" fill="#3b1d6e"/><circle cx="320" cy="180" r="220" fill="#ff5aa8" opacity=".5" class="pulse"/>${at(180, 210, 1.7, notes("#ffd21f"))}`,
        ) + on("23", fireplace),
      ) +
      on(
        "01",
        `<g class="blast" fill="none" stroke="#f3c465" stroke-width="16" stroke-linecap="round"><path d="M850 280q60 120 0 240"/><path d="M900 230q90 170 0 340"/></g>`,
      ) +
      at(1010, 800, 1, guest(VERA, "0")) +
      at(1210, 800, 1, guest(PETYA, "0")) +
      at(1420, 800, 1, guest(ZINA, "")) +
      move(
        { 0: [1040, 640, 1], 1: [1040, 640], 2: [1210, 700] },
        `<path d="M-90 0H90l-16 22H-74z" fill="#c9d2df"/><path d="M-60-2q0-52 60-52T60-2z" fill="#c77a3a"/><path d="M50-26q34-18 40-34" stroke="#c77a3a" stroke-width="18" stroke-linecap="round"/><g class="steam" stroke="#fff" stroke-width="7" fill="none" stroke-linecap="round"><path d="M-24-66q-12-16 0-32M6-70q-12-16 0-32M34-66q-12-16 0-32"/></g>`,
      ) +
      table(720, at(1040, 742, 0.9, salad) + at(1545, 742, 1, glass)) +
      move(
        { 0: [1400, 730, 1], 3: [1424, 808, 1, 40] },
        `<g fill="#e0695a" stroke="#b84738" stroke-width="4"><rect x="-70" y="-16" width="64" height="26" rx="13"/><rect x="-6" y="-16" width="64" height="26" rx="13"/></g>`,
        "slow",
      ) +
      move(
        { 0: [1390, 1120, 0.9], 2: [1390, 1120, 0.9], 3: [1386, 812, 0.9] },
        `<rect x="6" y="-30" width="44" height="260" rx="22" fill="#8b8f9c"/><rect x="2" y="-44" width="52" height="56" rx="26" fill="#cfd2da"/><path d="M16-40v18M29-42v18M42-40v18" stroke="#767a88" stroke-width="5" stroke-linecap="round"/>`,
        "slow",
      ) +
      move(
        { 0: [1080, 1100, 0.9], 2: [1080, 1100, 0.9], 3: [1090, 800, 0.9] },
        `<g data-sing="3" class="sonya">${cat("3")}</g>`,
        "slow",
      ) +
      move(
        { 0: [1400, 1200, 0.5], 1: [1010, 170, 1], 2: [1400, 1200, 0.5] },
        phone(remote, press(160, 377, 57, 61)) + finger(166, 388),
      ),
  },
  guess: {
    label: "Аркадий читает странный отзыв, гости гадают, что купили",
    shots: [
      { name: "Отзыв", text: "Аркадий читает отзыв. Что это за товар?", ms: 3800, cam: [560, 400, 1150] },
      { name: "Версии", text: "Кактус? Сосед? Шкаф?", ms: 3400, cam: [1210, 500, 920] },
      { name: "Ответ", text: "Ёлка! Искусственная, из коробки", ms: 3200, cam: [560, 440, 1150] },
      { name: "Спор", text: "Пётр Ильич уверен, что шкаф подошёл бы", ms: 3200, cam: [1210, 500, 820] },
    ],
    scene: () =>
      room("#174a37") +
      garland +
      tv(
        120,
        200,
        1.02,
        on(
          "01",
          `<rect width="640" height="360" fill="#0b1c3a"/>${at(18, 78, 0.68, arkady("0"))}<rect x="256" y="50" width="360" height="236" rx="26" fill="#fff"/><g fill="#ffb400">${[0, 1, 2, 3, 4].map((i) => `<path transform="translate(${296 + i * 42} 92) scale(.9)" d="M0-18l5 12 13 1-10 9 3 13-11-7-11 7 3-13-10-9 13-1z"/>`).join("")}</g>${words(282, 150, 27, "Стоит третий год.", "#21201f", "b")}${words(282, 188, 27, "Не поливаю.", "#21201f", "b")}${words(282, 226, 27, "Соседи завидуют.", "#21201f", "b")}${words(282, 262, 20, "Недостатки: одна нога", "#7d7f86")}`,
        ) +
          on(
            "23",
            `<rect width="640" height="360" fill="#5c1026"/><path d="M180 270h280v90H180z" fill="#c99a5a"/><path d="M180 270l-40-34h70l30 34zM460 270l40-34h-70l-30 34z" fill="#e0b579"/><g class="grow">${tree(320, 250, 0.62)}</g>${words(560, 90, 60, "!", "#f3c465", "mid")}`,
          ),
      ) +
      at(1000, 800, 1, guest(GENA, "")) +
      at(1210, 800, 1, guest(VERA, "2")) +
      at(1420, 800, 1, guest(PETYA, "3")) +
      table(720, at(1060, 742, 1, salad) + at(1240, 716, 1, oranges) + at(1540, 742, 1, glass)) +
      on(
        "1",
        at(
          1000,
          430,
          1,
          `<g class="late0"><circle cx="0" cy="0" r="84" fill="#fff3d9"/><circle cx="4" cy="106" r="14" fill="#fff3d9"/><path d="M-26 44V-20q0-28 26-28t26 28v64z" fill="#2f7a4f"/><path d="M-26 4h-26v-26M26-6h26v-26" fill="none" stroke="#2f7a4f" stroke-width="18" stroke-linecap="round"/><path d="M-36 40h72l-10 30h-52z" fill="#c77a3a"/></g>`,
        ) +
          at(
            1210,
            400,
            1,
            `<g class="late1"><circle r="84" fill="#fff3d9"/><circle cx="2" cy="106" r="14" fill="#fff3d9"/>${at(0, 72, 0.52, guest({ ...GENA, cloth: "#7a7f8c", style: "bald" }, ""))}</g>`,
          ) +
          at(
            1420,
            430,
            1,
            `<g class="late2"><circle r="84" fill="#fff3d9"/><circle cx="0" cy="106" r="14" fill="#fff3d9"/><rect x="-42" y="-54" width="84" height="108" rx="6" fill="#a4572a"/><path d="M0-54V54" stroke="#6b3a1e" stroke-width="5"/><circle cx="-9" r="5" fill="#f3c465"/><circle cx="9" r="5" fill="#f3c465"/></g>`,
          ),
      ) +
      on("2", confetti) +
      on("3", bubble(1000, 330, 380, ["А шкаф, значит,", "поливают?"], "right"), "pop"),
  },
  ask: {
    label: "Гость рассказывает Аркадию про пирог, а тот вспоминает о нём в нужный момент",
    shots: [
      { name: "Шепнули", text: "Гена пишет ведущему с телефона", ms: 3400, cam: [1130, 455, 740] },
      { name: "Ответил", text: "Аркадий отвечает голосом и запоминает", ms: 3400, cam: [500, 400, 960] },
      { name: "Прошёл час", text: "Все поют и про пирог забыли", ms: 3000, cam: [900, 440, 1400] },
      { name: "Вспомнил!", text: "А он не забыл", ms: 3800, cam: [800, 440, 1500] },
    ],
    scene: () =>
      room() +
      window_(900, 170) +
      tv(
        120,
        200,
        1.02,
        on("013", studio(at(190, 34, 0.7, arkady("13")))) +
          on(
            "2",
            `<rect width="640" height="360" fill="#3b1d6e"/><circle cx="320" cy="180" r="220" fill="#ff5aa8" opacity=".4" class="pulse"/>${at(190, 210, 1.6, notes("#ffd21f"))}`,
          ),
      ) +
      on("1", bubble(560, 170, 420, ["Вера печёт пирог.", "Я его жду"], "left"), "pop") +
      on("3", bubble(590, 90, 400, ["Вера! Пирог!"], "left"), "pop") +
      `<g><rect x="1390" y="400" width="230" height="340" rx="16" fill="#dfe4ec"/><rect x="1416" y="500" width="178" height="170" rx="14" fill="#2c2f3a"/><rect x="1430" y="514" width="150" height="142" rx="8" fill="#ff9a3c" class="oven"/><path d="M1450 640q55-60 110 0z" fill="#8a4a1e"/><g fill="#8d96a5"><circle cx="1436" cy="446" r="12"/><circle cx="1480" cy="446" r="12"/><circle cx="1524" cy="446" r="12"/></g></g>` +
      on(
        "23",
        `<g class="smoke" fill="#5a5e6c"><circle cx="1470" cy="380" r="34"/><circle cx="1530" cy="320" r="46"/><circle cx="1470" cy="240" r="56"/></g>`,
      ) +
      at(1020, 800, 1, guest(GENA, "2")) +
      move(
        { 0: [1240, 800], 2: [1240, 800], 3: [1340, 790, 1, 8] },
        `${on("3", arm(60, -56, "#c3222f"))}${guest(VERA, "23")}`,
      ) +
      `<path d="M860 720h460v260H860z" fill="#fff"/><path d="M860 720h460v36q-32 30-64 0t-64 0-64 0-64 0-64 0-64 0-76 0z" fill="#d8283c"/>` +
      at(960, 742, 1, salad) +
      at(1130, 716, 1, oranges) +
      on("2", at(960, 440, 1.3, notes())) +
      move({ 0: [1110, 220, 0.95, 3], 1: [1110, 1100, 0.4] }, phone(host, press(130, 180, 241, 37)) + finger(176, 186)),
  },
  moment: {
    label: "Гость тайно готовит предложение, гаснет свет, и звучит «да»",
    shots: [
      { name: "Тайно", text: "Всё готовится на телефоне, никто не видит", ms: 3400, cam: [1015, 540, 680] },
      { name: "Темнеет", text: "Музыка стихла, на экране зажглись звёзды", ms: 3200, cam: [760, 440, 1500] },
      { name: "Вопрос", text: "Аркадий молчит. Говорите вы", ms: 3600, cam: [790, 460, 1400] },
      { name: "Да!", text: "И салют, и слёзы, и усы мокрые", ms: 4200, cam: [800, 440, 1500] },
    ],
    scene: () => {
      const stars = Array.from(
        { length: 26 },
        (_, i) => `<circle cx="${(i * 97) % 640}" cy="${(i * 61) % 300}" r="${2 + (i % 3)}"/>`,
      ).join("");
      return (
        room("#2a1a4e") +
        garland +
        on("12", `<rect x="-400" y="-300" width="2400" height="1700" fill="#050a16" opacity=".66"/>`) +
        on("12", `<path d="M1180-100h120l260 980H940z" fill="#ffe9b0" opacity=".2"/>`) +
        tv(
          120,
          200,
          1.02,
          on("0", studio(at(190, 34, 0.7, arkady("0")))) +
            on(
              "12",
              `<rect width="640" height="360" fill="#0a0f2c"/><g fill="#fff" class="lamps">${stars}</g>${on("2", `${words(320, 176, 62, "Вера", "#f3c465", "mid")}${words(320, 236, 34, "Давай поженимся?", "#fff", "mid")}`)}`,
            ) +
            on(
              "3",
              `<rect width="640" height="360" fill="#0a0f2c"/><g class="boom" fill="none" stroke-width="8" stroke-linecap="round"><g stroke="#f3c465">${Array.from({ length: 10 }, (_, i) => `<path d="M0-24v-44" transform="translate(150 110) rotate(${i * 36})"/>`).join("")}</g><g stroke="#ff6b6b">${Array.from({ length: 10 }, (_, i) => `<path d="M0-24v-44" transform="translate(520 130) rotate(${i * 36})"/>`).join("")}</g></g>${at(190, 60, 0.7, arkady("") + `<path class="tear" d="M218 214q-14 24 0 34 14-10 0-34z" fill="#7ec8ff"/>`)}`,
            ),
        ) +
        at(1390, 850, 1.15, `<g class="hop3">${guest(VERA, "23")}</g>`) +
        move(
          { 0: [1130, 850, 1.15], 2: [1130, 920, 1.15, 6], 3: [1230, 850, 1.15, 0] },
          `${on("2", arm(50, -60, "#2f7bff") + `<g transform="translate(112 -206)"><rect x="-30" y="0" width="60" height="34" rx="8" fill="#c3222f"/><circle cy="-14" r="17" fill="none" stroke="#f3c465" stroke-width="7"/><path d="M-10-42h20l6 9-16 13-16-13z" fill="#bfeaff" class="shine"/></g>`)}${guest(GENA, "3")}`,
        ) +
        move({ 0: [800, 350, 0.95, -4], 1: [800, 1100, 0.4] }, phone(moment)) +
        on("0", bubble(1160, 440, 170, ["Тссс…"], "left"), "pop") +
        on(
          "3",
          `<g class="hearts" fill="#ff5a6b">${[1000, 1130, 1300, 1450, 1540].map((x, i) => `<path transform="translate(${x} ${640 - (i % 3) * 90}) scale(${0.7 + (i % 3) * 0.3})" d="${heart}"/>`).join("")}</g>` +
            confetti,
        )
      );
    },
  },
  quiet: {
    label: "Аркадия выключают, бьют куранты, все обнимаются, а он выглядывает из телевизора",
    shots: [
      { name: "23:55", text: "Аркадий всё ещё поздравляет", ms: 3400, cam: [640, 400, 1250] },
      { name: "На ТВ", text: "Одна кнопка, и он замолчал", ms: 3000, cam: [1160, 480, 600] },
      { name: "Полночь", text: "Куранты, объятия, желания", ms: 4400, cam: [820, 440, 1500] },
      { name: "Можно?", text: "Вернётся, когда позовёте", ms: 3400, cam: [540, 410, 980] },
    ],
    scene: () => {
      const blast = (x: number, y: number, c: string) =>
        `<g stroke="${c}" stroke-width="6" stroke-linecap="round">${Array.from({ length: 9 }, (_, i) => `<path d="M0-12v-26" transform="translate(${x} ${y}) rotate(${i * 40})"/>`).join("")}</g>`;
      return (
        room() +
        window_(890, 130, on("23", `<g class="boom">${blast(180, 70, "#f3c465")}${blast(80, 130, "#ff6b6b")}</g>`)) +
        garland +
        tv(
          120,
          200,
          1.02,
          on("01", studio(at(190, 34, 0.7, arkady("0")))) +
            on(
              "2",
              `<rect width="640" height="360" fill="#122a55"/><circle cx="320" cy="180" r="140" fill="#fff3d9" stroke="#c9954a" stroke-width="16"/><g stroke="#241703" stroke-width="8" stroke-linecap="round">${Array.from({ length: 12 }, (_, i) => `<path d="M0-122v14" transform="translate(320 180) rotate(${i * 30})"/>`).join("")}</g><path d="M320 180V96" stroke="#241703" stroke-width="14" stroke-linecap="round"/><g class="strike"><path d="M320 190V74" stroke="#d8283c" stroke-width="8" stroke-linecap="round"/></g>`,
            ) +
            on(
              "3",
              `<rect width="640" height="360" fill="#eadfb8"/><g stroke="#c3bb93" stroke-width="4">${Array.from({ length: 10 }, (_, i) => `<path d="M${32 + i * 64} 0v360M0 ${i * 48}h640"/>`).join("")}</g>${words(320, 90, 44, "Оставайтесь с нами", "#17241f", "mid")}<g class="peeking">${at(330, 120, 0.86, arkady(""))}</g>`,
            ),
        ) +
        on(
          "0",
          [
            [560, 90, 440, "И ещё одно слово…"],
            [690, 260, 420, "…обо мне…"],
            [620, 430, 450, "…в прошлом году…"],
          ]
            .map(
              ([x, y, w, t], i) =>
                `<g class="late${i}">${bubble(x as number, y as number, w as number, [t as string])}</g>`,
            )
            .join(""),
        ) +
        on(
          "2",
          `<g class="blast" fill="none" stroke="#f3c465" stroke-width="14" stroke-linecap="round"><path d="M850 280q60 120 0 240"/><path d="M900 230q90 170 0 340"/></g>`,
        ) +
        move({ 0: [1000, 830], 2: [1130, 830, 1, 7] }, guest(GENA, "2")) +
        move({ 0: [1420, 830], 2: [1330, 830, 1, -7] }, guest(ZINA, "2")) +
        move({ 0: [1210, 830, 1.02], 2: [1230, 830, 1.02] }, guest(VERA, "2")) +
        move({ 0: [1530, 880, 0.8], 2: [1230, 900, 0.8] }, guest(KID, "2")) +
        move(
          { 0: [1400, 1200, 0.5], 1: [1010, 170, 1], 2: [1400, 1200, 0.5] },
          phone(remote, press(218, 377, 57, 61)) + finger(224, 388),
        ) +
        on("2", confetti) +
        on("3", bubble(770, 300, 230, ["Можно?"], "left"), "pop")
      );
    },
  },
};

// Проигрыватель: идёт, только пока сценка видна

const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

const PLAY = "M8 5v14l11-7z";
const HOLD = "M7 5h4v14H7zM13 5h4v14h-4z";
const PREV = "M6 5h3v14H6zM20 5v14L10 12z";
const NEXT = "M15 5h3v14h-3zM4 5v14l10-7z";
const sign = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="currentColor"/></svg>`;
const clock = (ms: number) => `0:${String(Math.round(ms / 1000)).padStart(2, "0")}`;

function mount(box: HTMLElement, toon: Toon) {
  const { shots } = toon;
  const total = shots.reduce((sum, s) => sum + s.ms, 0);
  box.classList.add("toon");
  box.innerHTML = `<div class="frame"><svg viewBox="0 0 1600 900" role="img" aria-label="${toon.label}"><g class="world">${toon.scene()}</g></svg></div>
<p><b></b><span></span></p>
<div class="deck"><button type="button" class="run"></button><button type="button" aria-label="Прошлый кадр">${sign(PREV)}</button><button type="button" aria-label="Следующий кадр">${sign(NEXT)}</button><div class="steps">${shots.map((s) => `<button type="button" style="flex-grow:${s.ms}"><i><u></u></i><b>${s.name}</b></button>`).join("")}</div><time></time></div>`;
  const world = box.querySelector<SVGGElement>(".world")!;
  const [count, text] = box.querySelectorAll<HTMLElement>("p > *");
  const time = box.querySelector("time")!;
  const [run, prev, next] = box.querySelectorAll<HTMLButtonElement>(".deck > button");
  const buttons = [...box.querySelectorAll<HTMLButtonElement>(".steps button")];
  const movers = [...box.querySelectorAll<SVGGElement>(".mv")].map((e) => ({
    e,
    path: JSON.parse(e.dataset.path!) as Record<string, [number, number, number?, number?]>,
  }));
  let step = 0;
  let seen = false;
  let paused = still || telly; // телевизору движение тяжело: сценку включают нажатием
  /** Сколько кадра уже показали и когда пошли дальше */
  let done = 0;
  let from = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  const past = () => done + (from && performance.now() - from);
  const tick = () => {
    if (past() >= shots[step]!.ms) return show((step + 1) % shots.length);
    const before = shots.slice(0, step).reduce((sum, s) => sum + s.ms, 0);
    time.textContent = `${clock(before + past())} / ${clock(total)}`;
  };
  const play = () => {
    clearInterval(timer);
    done = past();
    const go = seen && !paused && !document.hidden;
    from = go ? performance.now() : 0;
    box.classList.toggle("play", go);
    run!.innerHTML = sign(paused ? PLAY : HOLD);
    run!.ariaLabel = paused ? "Смотреть" : "Пауза";
    if (go) timer = setInterval(tick, 200);
    tick();
  };
  function show(to: number) {
    const { cam, text: line, ms } = shots[to]!;
    // Начинаем сначала: всё встаёт на места сразу, без обратного пролёта
    box.classList.toggle("cut", to === 0);
    box.dataset.step = String(to);
    const s = 1600 / cam[2];
    world.style.transform = `translate(${800 - cam[0] * s}px,${450 - cam[1] * s}px) scale(${s})`;
    for (const { e, path } of movers) {
      let k = to;
      while (!path[k]) k--;
      const [x, y, size = 1, turn = 0] = path[k]!;
      e.style.transform = `translate(${x}px,${y}px) rotate(${turn}deg) scale(${size})`;
    }
    count!.textContent = `${to + 1} / ${shots.length}`;
    text!.textContent = line;
    box.style.setProperty("--ms", `${ms}ms`);
    buttons.forEach((b, i) => {
      b.classList.toggle("on", i === to);
      b.classList.toggle("past", i < to);
      b.ariaCurrent = i === to ? "step" : "false";
    });
    step = to;
    done = from = 0;
    play();
  }
  const toggle = () => {
    paused = !paused;
    play();
  };
  run!.onclick = toggle;
  box.querySelector<HTMLElement>(".frame")!.onclick = toggle;
  prev!.onclick = () => show((step + shots.length - 1) % shots.length);
  next!.onclick = () => show((step + 1) % shots.length);
  buttons.forEach((b, i) => (b.onclick = () => show(i)));
  show(0);
  new IntersectionObserver(
    ([e]) => {
      if (seen === e!.isIntersecting) return;
      seen = e!.isIntersecting;
      play();
    },
    { threshold: 0.35 },
  ).observe(box);
  document.addEventListener("visibilitychange", play);
}

/** Рисуем все сценки сразу: иначе страница прыгает под пальцем */
export function toons() {
  for (const box of document.querySelectorAll<HTMLElement>("[data-toon]")) mount(box, TOONS[box.dataset.toon!]!);
}
