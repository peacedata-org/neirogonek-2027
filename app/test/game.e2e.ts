/** Игры в настоящем браузере: битва от первого вопроса до итогов и быстрый проход по викторине. */
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium } from "playwright-core";
import { selectTile } from "./menu.ts";
import { PORT } from "./port.ts";

const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const data = mkdtempSync(`${tmpdir()}/game-`);
const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) await Bun.write(`${data}/${f}.json`, Bun.file(`${REAL}/${f}.json`));
const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: String(PORT) };
const server = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
const base = `http://127.0.0.1:${PORT}`;
for (let i = 0; i < 80 && !(await fetch(base).catch(() => null)); i++) await Bun.sleep(100);

let failed = 0;
function check(what: string, ok: boolean) {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what);
}
const errors: string[] = [];
const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server"] });
try {
  const tv = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  tv.on("pageerror", (e) => errors.push(e.message));
  const sent: string[] = [];
  tv.on("websocket", (ws) => ws.on("framereceived", (f) => sent.push(String(f.payload))));
  await tv.addInitScript(() => {
    const sounds: HTMLAudioElement[] = ((window as unknown as { sounds: HTMLAudioElement[] }).sounds = []);
    const Real = Audio;
    window.Audio = function () {
      const a = new Real();
      sounds.push(a);
      return a;
    } as unknown as typeof Audio;
  });
  await tv.goto(`${base}/tv?new`);
  await tv.waitForTimeout(600);
  const room = readdirSync(`${data}/rooms`)[0]!.replace(".json", "");
  const r = await (await browser.newContext({ viewport: { width: 390, height: 780 } })).newPage();
  await r.addInitScript(() => localStorage.setItem("taught", "1"));
  r.on("pageerror", (e) => errors.push(`пульт: ${e.message}`));
  await r.goto(`${base}/remote#${room}`);
  await tv.keyboard.press("Enter");
  await tv.waitForTimeout(4600);
  type Q = { text: string; answer: string; kind: string; ask?: object; open: { clip: string; at: number } };
  const game = async () =>
    (
      (await Bun.file(`${data}/rooms/${room}.json`).json()) as {
        game: { list: Q[]; i: number; phase: string; score: number[] };
      }
    ).game;
  const video = () =>
    tv.evaluate(() => {
      const v = document.querySelector("video")!;
      const { paused, muted, volume, src, currentTime } = v;
      return { paused, volume: muted ? 0 : volume, src: src.slice(-11), from: src, t: currentTime };
    });
  const song = (await video()).src;
  await tv.keyboard.press("Escape");
  await selectTile(tv, "battle");
  await tv.keyboard.press("Enter");
  await tv.waitForTimeout(900);
  let g = await game();
  check("в битве десять вопросов пяти видов", g.list.length === 10 && new Set(g.list.map((q) => q.kind)).size === 5);
  const back = async (what: string) => {
    await tv.waitForTimeout(900);
    const v = await video();
    const small = (await tv.locator("#clip").boundingBox())!;
    check(
      `${what}: песня тихо идёт на мониторе сзади`,
      !v.paused && v.src === song && small.x > 1200 && v.volume < 0.35,
    );
  };
  await back("правила");
  const dock = r.locator(".dock [data-t=screen]");
  check("на пульте отмечено, что идёт игра", (await dock.getAttribute("class")) === "airing");
  check("сначала правила", g.phase === "rules" && (await tv.locator("#intro").innerText()).includes("Оливье"));
  if (shots) await tv.screenshot({ path: `${shots}/game-rules.png` });
  if (shots) await r.screenshot({ path: `${shots}/game-remote-rules.png` });
  await r.click("#repeat");
  await tv.waitForTimeout(400);
  check("повторяет с неохотой", (await tv.locator("#note").innerText()).startsWith("Повторяю"));
  await r.click("#open");
  await tv.waitForTimeout(900);
  check("заставка рубрики", (await game()).phase === "title" && (await tv.locator("#emblem svg").isVisible()));
  if (shots) await tv.screenshot({ path: `${shots}/game-title.png` });
  // Первую заставку не трогаем: вопрос должен открыться сам, когда Аркадий договорит
  const auto = () => document.querySelector("#game")!.className.startsWith("ask");
  check("вопрос открылся сам", await tv.waitForFunction(auto, null, { timeout: 35_000 }).then(() => true));
  if (shots) await r.screenshot({ path: `${shots}/game-remote.png` });
  /** Громкость отдельных источников, которые сейчас ведут песню */
  const songs = () =>
    tv.evaluate(() => {
      const all = (window as unknown as { sounds: HTMLAudioElement[] }).sounds;
      return all.filter((a) => !a.paused && a.currentTime > 0 && a.src.includes("/tune/")).map((a) => a.volume);
    });
  /** Песню под немой клип просим, когда он уже открылся, поэтому она всегда чуть позже него: ждём, а не смотрим сразу */
  const hums = () =>
    (window as unknown as { sounds: HTMLAudioElement[] }).sounds.some(
      (a) => !a.paused && a.currentTime > 0 && a.volume > 0 && a.src.includes("/tune/"),
    );
  let was = 0;
  for (let i = 0; i < 10; i++) {
    const q = g.list[i]!;
    if ((await game()).phase === "title") {
      if (shots) await tv.waitForTimeout(700).then(() => tv.screenshot({ path: `${shots}/game-title-${i}.png` }));
      await tv.keyboard.press("Enter");
      await tv.waitForTimeout(300);
    }
    const footer = (text: string) =>
      tv.waitForFunction((x) => document.querySelector("#game footer")!.textContent!.startsWith(x), text, {
        timeout: 5000,
      });
    // Отрывок грузится не мгновенно, ждём настоящего воспроизведения
    const rolling = async () => {
      const go = () => {
        const v = document.querySelector("video")!;
        return !v.paused && v.readyState > 2 && !v.seeking;
      };
      await tv.waitForFunction(go, null, { timeout: 5000 }).catch(async () => {
        const state = await tv.evaluate(() => {
          const { paused, ended, readyState, seeking, currentTime, duration, muted, volume, error, src } =
            document.querySelector("video")!;
          const mode = document.querySelector("#tv")!.className;
          return {
            paused,
            ended,
            readyState,
            seeking,
            currentTime,
            duration,
            muted,
            volume,
            error: error?.message,
            src,
            mode,
          };
        });
        console.log("Отрывок не пошёл:", q.answer, state);
      });
    };
    await footer(`Вопрос ${i + 1} `);
    /** Кнопка под сменяемыми стоит на одной высоте на всех шагах */
    const place = async () => Math.round((await r.locator("#stop").boundingBox())!.y);
    const before = await place();
    if (q.ask) await rolling();
    // Ответ открываем не раньше, чем попросят: ищем его в игровой части всех сообщений
    const leak = sent.some((x) => {
      const { game: g } = JSON.parse(x) as { game?: { step: number; phase: string } };
      return g?.step === i && g.phase === "ask" && JSON.stringify(g).includes(JSON.stringify(q.answer).slice(1, -1));
    });
    const v = await video();
    if (q.ask) check(`${i + 1} немой клип идёт без звука`, !v.paused && v.volume < 0.01);
    if (q.ask)
      check(
        `${i + 1} под немым клипом тихо звучит песня эфира`,
        await tv.waitForFunction(hums, null, { timeout: 2000 }).then(
          () => true,
          () => false,
        ),
      );
    else check(`${i + 1} песня звучит только один раз`, !(await songs()).length);
    check(`${i + 1} ${q.kind}: ответ не утёк`, !leak && (await tv.locator("#ans").innerText()) === "");
    if (shots && i < 5) await tv.screenshot({ path: `${shots}/game-${i + 1}a.png` });
    if (i % 2) await r.click("#open", { delay: 650 });
    else await tv.keyboard.press("Enter");
    await footer("Какая команда угадала");
    await rolling();
    await tv.waitForTimeout(300);
    const after = await video();
    // В вопросе бывает та же песня, что сейчас в эфире. Поэтому смотрим, тот ли это отрывок: его клип и его место.
    // Клип из запаса своего номера в адресе не несёт
    const { clip, at } = q.open;
    const right = after.from.startsWith("blob:") || after.from.includes(`/clip/${clip}`);
    const there = right && after.t > at - 1 && after.t < at + 10;
    if (after.paused || !there) console.log(q.answer, q.open, after);
    check(
      `${i + 1} ответ на экране, играет отрывок`,
      (await tv.locator("#ans").innerText()) === q.answer && !after.paused && there,
    );
    const behind = () =>
      tv.evaluate(() => {
        const v = document.querySelector<HTMLVideoElement>("#back video");
        const b = document.querySelector("#back")!.getBoundingClientRect();
        const src = v?.src.slice(-11);
        return {
          src,
          t: v?.currentTime ?? 0,
          ok: !!v && !v.paused && v.muted && v.className === "on" && b.width > 500,
        };
      });
    await tv.waitForFunction(() => document.querySelector("#back video.on"), null, { timeout: 5000 }).catch(() => {});
    const one = await behind();
    await tv.waitForTimeout(500);
    const two = await behind();
    check(`${i + 1} песня без звука идёт на мониторе`, two.ok && two.t > one.t);
    if (i > 0) check(`${i + 1} и не начинается заново`, one.t > was);
    was = two.t;
    if (shots && i < 5) await tv.screenshot({ path: `${shots}/game-${i + 1}b.png` });
    const middle = await place();
    if (i === 1) {
      await r.click("#hold");
      await r.waitForTimeout(300);
      const off = (s: string) => r.locator(s).isDisabled();
      check(
        "на паузе пульт заперт",
        (await off("#stop")) && (await off(".pad .ok")) && (await off('#who [data-x="1"]')),
      );
      check("а продолжить можно", !(await off("#hold")));
      if (shots) await r.screenshot({ path: `${shots}/remote-paused.png` });
      await tv.keyboard.press("ArrowLeft");
      await tv.waitForTimeout(200);
      check("стрелки телевизора тоже ждут", (await game()).phase === "answer");
      await tv.keyboard.press("Enter");
      await r.waitForTimeout(300);
      check("ОК снимает паузу, вопрос на месте", !(await off("#stop")) && (await game()).phase === "answer");
    }
    if (i === 2) {
      await r.click('#who [data-x="0"]');
      check("случайное касание очка не даёт", (await game()).phase === "answer");
    }
    if (i === 2) await r.click('#who [data-x="-1"]', { delay: 650 });
    else if (i === 3) await tv.keyboard.press("Enter");
    else if (i % 2) await r.click('#who [data-x="1"]', { delay: 650 });
    else await tv.keyboard.press("ArrowLeft");
    await tv.waitForTimeout(400);
    const word = await tv.locator("#note").innerText();
    check(`${i + 1} Аркадий высказался об исходе`, (await game()).phase === "react" && word.length > 20);
    const same = before === middle && middle === (await place());
    if (!i || !same) check(`${i + 1} кнопки не прыгают`, same);
    if (shots && i === 2) await tv.screenshot({ path: `${shots}/game-react.png` });
    if (i === 0) {
      await r.click("#open");
      await r.waitForTimeout(250);
      check("касание «Дальше» не прерывает Аркадия", (await game()).phase === "react");
      await r.click("#open", { delay: 650 });
    } else if (i === 2) {
      // Пока на телефоне держат «Дальше», следующий вопрос уже открыл пульт телевизора.
      await r.hover("#open");
      await r.mouse.down();
      await tv.keyboard.press("Enter");
      await r.waitForTimeout(650);
      await r.mouse.up();
    } else if (i % 2) await r.click("#open", { delay: 650 });
    else await tv.keyboard.press("Enter");
    await tv.waitForTimeout(350);
    if (i === 0 || i === 2) {
      const next = await game();
      check(
        i === 0 ? "удержание «Дальше» открывает следующий вопрос" : "удержание не раскрывает ответ следующего вопроса",
        next.i === i + 1 && next.phase === "ask",
      );
    }
  }
  await tv.waitForTimeout(700);
  g = await game();
  check("счёт сошёлся, ничья", g.phase === "end" && g.score.join() === "4,4");
  const verdict = () => {
    const t = document.querySelector("#tv")!;
    return t.classList.contains("talk") && document.querySelector("#sub")!.textContent!.startsWith("Ничья");
  };
  check("Аркадий объявляет итог", await tv.waitForFunction(verdict, null, { timeout: 15_000 }).then(() => true));
  if (shots) await tv.screenshot({ path: `${shots}/game-end.png` });
  await r.click("#stop");
  await tv.waitForTimeout(900);
  check("после игры сразу клип, без меню", (await tv.locator("#tv").getAttribute("data-m")) === "clip");
  const after = await video();
  check("после игры песня эфира вернулась", after.src === song && !after.paused);
  check("отметка игры ушла", !(await dock.getAttribute("class")));

  // «Пять звёзд, но…»
  await tv.keyboard.press("Escape");
  await selectTile(tv, "reviews");
  await tv.keyboard.press("Enter");
  await tv.waitForTimeout(500);
  check("правила второй игры на экране", await tv.locator("#game.rules").isVisible());
  await tv.keyboard.press("Escape");
  await tv.waitForTimeout(300);
  check("ушли с правил в меню: карточки правил нет", !(await tv.locator("#game").isVisible()));
  await tv.keyboard.press("Enter");
  await tv.waitForTimeout(300);
  await tv.keyboard.press("Enter");
  await tv.waitForTimeout(500);
  await tv.waitForFunction(() => document.querySelector("#tv")!.classList.contains("talk"), null, { timeout: 15_000 });
  g = await game();
  check("Аркадий читает отзыв, песня идёт фоном", g.list.length === 8 && !(await video()).paused);
  if (shots) await tv.screenshot({ path: `${shots}/review-a.png` });
  await tv.keyboard.press("Enter");
  await tv.waitForTimeout(700);
  if (shots) await tv.screenshot({ path: `${shots}/review-b.png` });
  check("ответ с шуткой", (await tv.locator("#note").innerText()).length > 5);
  await tv.keyboard.press("Escape");
  await tv.waitForTimeout(300);
  await tv.keyboard.press("Enter");
  await tv.waitForTimeout(300);
  check("из меню возвращаемся в ту же игру", (await game()).phase === "answer");
  if (shots) await r.screenshot({ path: `${shots}/game-remote-answer.png` });
} finally {
  await browser.close();
  server.kill();
  rmSync(data, { recursive: true });
}
check(`ошибок на страницах нет ${errors.join("; ")}`, !errors.length);
process.exit(failed ? 1 : 0);
