/** Снимает экран настоящего телевизора для показов в справке. Изменился экран эфира, запустите ещё раз.
 *  Запуск: HOME_DATA=папка-с-клипами bun test/helpshots.ts. Клип и песни на снимках придуманные */
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium, type Page } from "playwright-core";
import qrcode from "qrcode-generator";
import { PORT } from "./port.ts";

const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const out = `${import.meta.dir}/../web/help`;
const data = mkdtempSync(`${tmpdir()}/helpshots-`);
for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) await Bun.write(`${data}/${f}.json`, Bun.file(`${REAL}/${f}.json`));
const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: String(PORT), VOICE_URL: "http://127.0.0.1:9" };
const server = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
const base = `http://127.0.0.1:${PORT}`;
for (let i = 0; i < 100 && !(await fetch(base).catch(() => null)); i++) await Bun.sleep(100);

/** Зимняя деревня вместо чужого клипа */
const NIGHT = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540"><rect width="960" height="540" fill="#123a86"/><circle cx="730" cy="120" r="58" fill="#ffeaa6"/><path d="M0 330q160-90 330-20t330-10 300 0v240H0z" fill="#2a62bd"/><path d="M0 420q220-80 470-20t490-30v170H0z" fill="#dcedff"/><path d="M190 400V310l70-60 70 60v90z" fill="#7a3b1d"/><path d="M174 318l86-76 86 76-14 12-72-62-72 62z" fill="#fff"/><path d="M226 330h30v30h-30zM268 330h30v30h-30z" fill="#ffd45c"/><path d="M560 410l60-150 60 150zM580 340l40-120 40 120z" fill="#0c7a4a"/><path d="M700 420l40-100 40 100z" fill="#0c7a4a"/></svg>`;
const q = qrcode(0, "M");
q.addData("https://neirogonek.dorblustudio.ru/help#telefon-pult");
q.make();
const QR = q.createSvgTag({ cellSize: 4, margin: 4, scalable: true });

const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server", "--mute-audio"] });
try {
  const tv = await browser.newPage({ viewport: { width: 960, height: 540 }, reducedMotion: "reduce" });
  await tv.goto(`${base}/tv?new`);
  await tv.locator("#hello .codes").filter({ hasText: "Код" }).waitFor({ state: "attached" });
  const room = await tv.evaluate(() => localStorage.getItem("room"));
  let ws!: WebSocket;
  /** Настоящее состояние меняем настоящими командами */
  const send = (x: unknown) => ws.send(JSON.stringify(x));
  const act = (a: string, x?: string | number) => send({ do: { a, x } });
  const dress = (page: Page, plate: [string, string, string], line: string) =>
    page.evaluate(
      ([svg, qr, [label, title, artist], words]) => {
        const $ = (s: string) => document.querySelector<HTMLElement>(s)!;
        const clip = $("#clip");
        clip.style.background = `url('data:image/svg+xml,${encodeURIComponent(svg)}') 50%/cover`;
        $("#v").style.opacity = "0";
        document.head.insertAdjacentHTML(
          "beforeend",
          "<style>#clip::after{display:none!important}#till{display:none}#now,#now *{transition:none!important}</style>",
        );
        for (const e of document.querySelectorAll(".qr")) e.innerHTML = qr;
        for (const e of document.querySelectorAll(".codes")) e.textContent = "Код 204 815, пароль 3172";
        const now = $("#now").firstElementChild!.children;
        [now[0]!.textContent, now[1]!.textContent, now[2]!.textContent] = [label, title, artist];
        $("#now").classList.toggle("show", !!title);
        // Ответ и так на экране, без голоса субтитр его повторяет
        if (!$("#tv").classList.contains("talk") || $("#tv").dataset.m === "game") $("#sub span").textContent = "";
        const small = $("#hello small");
        // На своём компьютере там адрес домашней сети, на сайте ему не место
        if (/\d+\.\d+\.\d+\.\d+/.test(small.textContent!))
          small.textContent = "Наведите камеру или откройте на телефоне\nneirogonek.\u200bdorblustudio.ru\u200b/remote";
        $("#kar").innerHTML = "";
        if (words) {
          const e = document.createElement("div");
          e.className = "cur";
          e.textContent = words;
          $("#kar").append(e);
          $("#tv").classList.add("sung");
        }
      },
      [NIGHT, QR, plate, line] as const,
    );
  const SONG: [string, string, string] = ["Сейчас играет", "Тает салат", "Группа «Майонез»"];
  const shoot = async (name: string, plate = SONG, line = "") => {
    await tv.waitForTimeout(1300);
    await dress(tv, plate, line);
    await tv.waitForTimeout(150);
    const png = `${data}/${name}.png`;
    await tv.screenshot({ path: png });
    await Bun.$`magick ${png} -quality 70 ${out}/tv-${name}.webp`;
    console.log(name, Bun.file(`${out}/tv-${name}.webp`).size);
  };

  // Полночь снимаем в соседней комнате: до неё сорок секунд, за это время успеем остальное
  const eve = await browser.newPage({ viewport: { width: 960, height: 540 } });
  await eve.goto(`${base}/tv?new`);
  await eve.locator("#hello .codes").filter({ hasText: "Код" }).waitFor({ state: "attached" });
  const other = new WebSocket(
    `ws://127.0.0.1:${PORT}/live?room=${await eve.evaluate(() => localStorage.getItem("room"))}`,
  );
  await new Promise((ok) => (other.onopen = ok));
  other.send(JSON.stringify({ do: { a: "ok" } }));
  await eve.waitForTimeout(5000);
  other.send(JSON.stringify({ do: { a: "drill", x: "short" } }));
  const midnight = Date.now() + 40_000;

  await shoot("hello");
  await tv.keyboard.press("ArrowDown");
  for (const k of "204815") await tv.keyboard.press(k);
  await shoot("pad");
  await tv.keyboard.press("Escape");
  ws = new WebSocket(`ws://127.0.0.1:${PORT}/live?room=${room}`);
  await new Promise((ok) => (ws.onopen = ok));
  await shoot("ready");
  act("ok");
  await tv.waitForTimeout(6500);
  act("hush");
  act("vol", 60);
  await tv.waitForTimeout(1800);
  await shoot("clip");
  await shoot("words", SONG, "Тает, тает, тает салат");
  act("qr");
  await shoot("code");
  act("qr");
  act("right");
  await tv.waitForTimeout(200);
  await dress(tv, ["Дальше в эфире", "Мандарины", "ВИА «Долька»"], "");
  await shoot("again", ["Дальше в эфире", "Мандарины", "ВИА «Долька»"]);
  await tv.waitForTimeout(2600);
  await shoot("next", ["Сейчас играет", "Мандарины", "ВИА «Долька»"]);
  act("play");
  await shoot("pause", ["", "", ""]);
  act("play");
  act("go", "rest");
  await shoot("rest");
  act("go", "tv");
  await tv.waitForTimeout(1500);
  await shoot("quiet");
  act("go", "clip");
  act("menu");
  await shoot("menu");
  send({ own: { text: "Кто в детстве боялся пылесоса?", answer: "Дядя Гена" } });
  send({ own: { text: "Кто испёк пирог?", answer: "Оля" } });
  send({ own: { text: "Кто наряжал ёлку?", answer: "Игорь" } });
  act("own");
  await shoot("rules");
  act("ok");
  await shoot("ask");
  act("ok");
  await shoot("answer");
  act("score", 0);
  await shoot("score");
  act("stop");
  act("go", "studio");
  await tv.waitForTimeout(900);
  /** Аркадий говорит: слова наши, вид настоящий */
  const say = async (name: string, text: string) => {
    await tv.evaluate((t) => {
      document.querySelector("#sub span")!.textContent = t;
      document.querySelector("#tv")!.classList.add("talk", "open");
    }, text);
    await shoot(name);
  };
  await say("said", "За вас! Пусть салат не кончается, а я не устаю быть великолепным.");
  await say("news", "Кот научился открывать холодильник. Я до сих пор прошу маму.");
  await tv.waitForTimeout(Math.max(0, midnight - 9000 - Date.now()));
  await eve.addStyleTag({ content: "#eve-notice{display:none!important}" });
  await eve.screenshot({ path: `${data}/bells.png` });
  await Bun.$`magick ${data}/bells.png -quality 70 ${out}/tv-bells.webp`;
} finally {
  await browser.close();
  server.kill();
  rmSync(data, { recursive: true });
}
