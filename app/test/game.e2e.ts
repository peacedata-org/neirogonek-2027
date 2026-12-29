/** Игры в настоящем браузере: битва от первого вопроса до итогов и быстрый проход по викторине.
 *  Снимки для глаз: SHEETS=1 bun run test game. Сами снимаются только после поломки */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium, type Page } from "playwright-core";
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
/** Ждёт состояния на странице. Не дождались: false, об этом скажет строка проверки */
const soon = (page: Page, state: (x: string) => unknown, x = "", timeout = 5000) =>
  page.waitForFunction(state, x, { timeout }).then(
    () => true,
    () => false,
  );
/** Без этого состояния дальше нажимать рано. Не дождались и в третий раз: игра стоит, остальное смотреть незачем */
let missed = 0;
async function need(what: string, ready: Promise<boolean>) {
  if (await ready) return;
  check(`не дождались: ${what}`, false);
  if (++missed > 2) throw new Error("Игра стоит на месте");
}
/** Кадр для глаз: по просьбе или когда что-то уже сломалось */
async function snap(page: Page, name: string) {
  if (shots && (process.env.SHEETS || failed)) await page.screenshot({ path: `${shots}/${name}.png` });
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
  await tv.locator("#hello.on .codes:not(:empty)").waitFor();
  const room = (await tv.evaluate(() => localStorage.getItem("room")))!;
  const r = await (await browser.newContext({ viewport: { width: 390, height: 780 } })).newPage();
  await r.addInitScript(() => localStorage.setItem("taught", "1"));
  r.on("pageerror", (e) => errors.push(`пульт: ${e.message}`));
  await r.goto(`${base}/remote#${room}`);
  await tv.keyboard.press("Enter");
  await tv.locator("#tv:not(.idle)").waitFor({ timeout: 10_000 });
  await tv.locator("#ident.on").waitFor({ state: "hidden", timeout: 10_000 });
  type Q = { text: string; answer: string; kind: string; ask?: object; open: { clip: string; at: number } };
  type Game = { list: Q[]; i: number; phase: string; score: number[] };
  /** Игра из файла комнаты. Он пишется чуть позже, чем меняется экран: ждём в нём нужной фазы */
  const game = async (phase: string) => {
    for (let i = 0; ; i++) {
      const file = Bun.file(`${data}/rooms/${room}.json`);
      const { game: g } = (await file.json().catch(() => ({}))) as { game?: Game | null };
      if (g?.phase === phase) return g;
      if (i > 50) throw new Error(`В файле комнаты нет фазы ${phase}, там ${g?.phase}`);
      await Bun.sleep(100);
    }
  };
  /** Что на экране: фаза игры и номер вопроса в подписи внизу */
  const phase = (name: string) => soon(tv, (x) => document.querySelector("#game")!.classList.contains(x), name);
  const now = () => tv.evaluate(() => document.querySelector("#game")!.className.split(" ")[0]);
  const footer = (text: string) =>
    soon(tv, (x) => document.querySelector("#game footer")!.textContent!.startsWith(x), text);
  const mode = (name: string) => soon(tv, (x) => document.querySelector<HTMLElement>("#tv")!.dataset.m === x, name);
  /** Пульт тоже показал новую фазу: иначе меряем и нажимаем прежние кнопки */
  const pult = (text: string) => soon(r, (x) => document.querySelector("#ptext")!.textContent!.includes(x), text);
  const video = () =>
    tv.evaluate(() => {
      const v = document.querySelector("video")!;
      const { paused, muted, volume, src, currentTime } = v;
      return { paused, volume: muted ? 0 : volume, src: src.slice(-11), from: src, t: currentTime };
    });
  const plays = () => {
    const v = document.querySelector("video")!;
    return !v.paused && v.readyState > 2 && v.currentTime > 0;
  };
  await need("песня эфира пошла", soon(tv, plays, "", 10_000));
  const song = (await video()).src;
  await tv.keyboard.press("Escape");
  await need("меню", mode("menu"));
  await selectTile(tv, "battle");
  await tv.keyboard.press("Enter");
  await need("правила", phase("rules"));
  let g = await game("rules");
  check("в битве десять вопросов пяти видов", g.list.length === 10 && new Set(g.list.map((q) => q.kind)).size === 5);
  const back = async (what: string) => {
    // Время песни идёт: она звучит и после того, как открылись правила
    const from = (await video()).t;
    const behind = ([song, from]: [string, number]) => {
      const v = document.querySelector("video")!;
      const quiet = v.muted || v.volume < 0.35;
      const small = document.querySelector("#clip")!.getBoundingClientRect().x > 1200;
      return !v.paused && v.src.endsWith(song) && v.currentTime > from + 0.3 && quiet && small;
    };
    const ok = await tv.waitForFunction(behind, [song, from] as [string, number], { timeout: 5000 }).then(
      () => true,
      () => false,
    );
    if (!ok) console.log(song, await video(), await tv.locator("#clip").boundingBox());
    check(`${what}: песня тихо идёт на мониторе сзади`, ok);
  };
  await back("правила");
  /** Огонёк у «Пульта» внизу телефона */
  const dock = (x: string) => (document.querySelector(".dock [data-t=screen]")!.getAttribute("class") ?? "") === x;
  check("на пульте отмечено, что идёт игра", await soon(r, dock, "airing"));
  check("сначала правила", g.phase === "rules" && (await tv.locator("#intro").innerText()).includes("Оливье"));
  await snap(tv, "game-rules");
  await snap(r, "game-remote-rules");
  await r.click("#repeat");
  const again = () => document.querySelector<HTMLElement>("#note")!.innerText.startsWith("Повторяю");
  check("повторяет с неохотой", await soon(tv, again));
  await r.click("#open");
  await need("заставка", phase("title"));
  const emblem = tv.locator("#emblem svg").waitFor({ timeout: 5000 });
  check(
    "заставка рубрики",
    await emblem.then(
      () => true,
      () => false,
    ),
  );
  await snap(tv, "game-title");
  // Первую заставку не трогаем: вопрос должен открыться сам, когда Аркадий договорит
  const auto = () => document.querySelector("#game")!.className.startsWith("ask");
  check("вопрос открылся сам", await soon(tv, auto, "", 35_000));
  await snap(r, "game-remote");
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
  // Удержание кнопок пульта смотрим на первых трёх вопросах, дальше отвечаем с телевизора
  for (let i = 0; i < 10; i++) {
    const q = g.list[i]!;
    const here = `Вопрос ${i + 1} `;
    // Новая рубрика начинается с заставки, второй вопрос той же рубрики сразу
    const opened = (x: string) => {
      const { classList } = document.querySelector("#game")!;
      const foot = document.querySelector("#game footer")!.textContent!;
      return classList.contains("title") || (classList.contains("ask") && foot.startsWith(x));
    };
    await need(`${i + 1} вопрос или заставка`, soon(tv, opened, here));
    if ((await now()) === "title") await tv.keyboard.press("Enter");
    // Отрывок грузится не мгновенно, ждём настоящего воспроизведения. from: ещё и нужный клип с нужного места
    const rolling = async (from?: Q["open"]) => {
      const go = (from: Q["open"] | null) => {
        const v = document.querySelector("video")!;
        if (v.paused || v.readyState < 3 || v.seeking) return false;
        // В вопросе бывает та же песня, что сейчас в эфире. Поэтому смотрим, тот ли это отрывок: его клип и его место.
        // Клип из запаса своего номера в адресе не несёт
        if (!from) return true;
        const right = v.src.startsWith("blob:") || v.src.includes(`/clip/${from.clip}`);
        return right && v.currentTime > from.at - 1 && v.currentTime < from.at + 10;
      };
      const ok = await tv.waitForFunction(go, from ?? null, { timeout: 5000 }).then(
        () => true,
        () => false,
      );
      if (ok) return true;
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
      console.log("Отрывок не пошёл:", q.answer, from, state);
      return false;
    };
    await need(`${i + 1} вопрос`, footer(here));
    /** Кнопка под сменяемыми стоит на одной высоте на всех шагах */
    const place = async () => Math.round((await r.locator("#stop").boundingBox())!.y);
    await need(`${i + 1} вопрос на пульте`, pult(`${here}из 10.\nДайте всем подумать`));
    const before = await place();
    if (q.ask) await rolling();
    // Ответ открываем не раньше, чем попросят: ищем его в игровой части всех сообщений
    const leak = sent.some((x) => {
      const { game: g } = JSON.parse(x) as { game?: { step: number; phase: string } };
      return g?.step === i && g.phase === "ask" && JSON.stringify(g).includes(JSON.stringify(q.answer).slice(1, -1));
    });
    const v = await video();
    if (q.ask) check(`${i + 1} немой клип идёт без звука`, !v.paused && v.volume < 0.01);
    if (q.ask) check(`${i + 1} под немым клипом тихо звучит песня эфира`, await soon(tv, hums));
    else check(`${i + 1} песня звучит только один раз`, !(await songs()).length);
    check(`${i + 1} ${q.kind}: ответ не утёк`, !leak && (await tv.locator("#ans").innerText()) === "");
    if (i < 5) await snap(tv, `game-${i + 1}a`);
    if (i === 1) await r.click("#open", { delay: 650 });
    else await tv.keyboard.press("Enter");
    await need(`${i + 1} ответ`, footer("Какая команда угадала"));
    const told = async () => (await tv.locator("#ans").innerText()) === q.answer;
    const reacted = () => {
      const react = document.querySelector("#game")!.classList.contains("react");
      return react && document.querySelector<HTMLElement>("#note")!.innerText.length > 20;
    };
    check(`${i + 1} ответ на экране, играет отрывок`, (await rolling(q.open)) && (await told()));
    const behind = () =>
      tv.evaluate(() => {
        const v = document.querySelector<HTMLVideoElement>("#back video");
        const b = document.querySelector("#back")!.getBoundingClientRect();
        return { t: v?.currentTime ?? 0, ok: !!v && !v.paused && v.muted && v.className === "on" && b.width > 500 };
      });
    await soon(tv, () => document.querySelector("#back video.on"));
    const one = await behind();
    const goes = (t: string) => document.querySelector<HTMLVideoElement>("#back video")!.currentTime > Number(t) + 0.2;
    await soon(tv, goes, String(one.t));
    const two = await behind();
    check(`${i + 1} песня без звука идёт на мониторе`, two.ok && two.t > one.t);
    // Звук песни под немым клипом начинается с целой секунды, и монитор вслед за ним отступает почти на секунду
    if (i > 0) check(`${i + 1} и не начинается заново`, one.t > was - 1.2);
    was = two.t;
    if (i < 5) await snap(tv, `game-${i + 1}b`);
    await need(`${i + 1} ответ на пульте`, pult("Кто угадал"));
    const middle = await place();
    if (i === 1) {
      await r.click("#hold");
      const closed = (x: string) => String(document.querySelector<HTMLButtonElement>("#stop")!.disabled) === x;
      await need("пауза на пульте", soon(r, closed, "true"));
      await need(
        "пауза на телевизоре",
        soon(tv, () => document.querySelector("#tv.off")),
      );
      const off = (s: string) => r.locator(s).isDisabled();
      check(
        "на паузе пульт заперт",
        (await off("#stop")) && (await off(".pad .ok")) && (await off('#who [data-x="1"]')),
      );
      check("а продолжить можно", !(await off("#hold")));
      await snap(r, "remote-paused");
      await tv.keyboard.press("ArrowLeft");
      await tv.waitForTimeout(200);
      check("стрелки телевизора тоже ждут", (await now()) === "answer");
      await tv.keyboard.press("Enter");
      const released = await soon(r, closed, "false");
      check("ОК снимает паузу, вопрос на месте", released && (await now()) === "answer");
    }
    if (i === 2) {
      await r.click('#who [data-x="0"]');
      await tv.waitForTimeout(250); // очко успело бы дойти
      check("случайное касание очка не даёт", (await now()) === "answer");
    }
    if (i === 2) await r.click('#who [data-x="-1"]', { delay: 650 });
    else if (i === 1) await r.click('#who [data-x="1"]', { delay: 650 });
    else if (i === 3) await tv.keyboard.press("Enter");
    else if (i % 2) await tv.keyboard.press("ArrowRight");
    else await tv.keyboard.press("ArrowLeft");
    check(`${i + 1} Аркадий высказался об исходе`, await soon(tv, reacted));
    await need(`${i + 1} реплика на пульте`, pult("Слово ведущему"));
    const same = before === middle && middle === (await place());
    if (!i || !same) check(`${i + 1} кнопки не прыгают`, same);
    if (i === 2) await snap(tv, "game-react");
    if (i === 0) {
      await r.click("#open");
      await r.waitForTimeout(250);
      check("касание «Дальше» не прерывает Аркадия", (await now()) === "react");
      await r.click("#open", { delay: 650 });
      check("удержание «Дальше» открывает следующий вопрос", (await footer("Вопрос 2 ")) && (await now()) === "ask");
    } else if (i === 2) {
      // Пока на телефоне держат «Дальше», следующий вопрос уже открыл пульт телевизора.
      await r.hover("#open");
      await r.mouse.down();
      await tv.keyboard.press("Enter");
      await r.waitForTimeout(650);
      await r.mouse.up();
      await tv.waitForTimeout(350);
      check("удержание не раскрывает ответ следующего вопроса", (await footer("Вопрос 4 ")) && (await now()) === "ask");
    } else if (i === 1) await r.click("#open", { delay: 650 });
    else await tv.keyboard.press("Enter");
  }
  await need("конец игры", phase("end"));
  g = await game("end");
  check("счёт сошёлся, ничья", g.score.join() === "4,4");
  const verdict = () => {
    const t = document.querySelector("#tv")!;
    return t.classList.contains("talk") && document.querySelector("#sub")!.textContent!.startsWith("Ничья");
  };
  check("Аркадий объявляет итог", await soon(tv, verdict, "", 15_000));
  await snap(tv, "game-end");
  await r.click("#stop");
  await need(
    "игра закрылась",
    soon(tv, () => document.querySelector<HTMLElement>("#tv")!.dataset.m !== "game"),
  );
  check("после игры сразу клип, без меню", (await tv.locator("#tv").getAttribute("data-m")) === "clip");
  const home = (song: string) => {
    const v = document.querySelector("video")!;
    return v.src.endsWith(song) && !v.paused;
  };
  check("после игры песня эфира вернулась", await soon(tv, home, song));
  check("отметка игры ушла", await soon(r, dock, ""));

  // «Пять звёзд, но…»
  await tv.keyboard.press("Escape");
  await need("меню после игры", mode("menu"));
  await selectTile(tv, "reviews");
  await tv.keyboard.press("Enter");
  const shown = (what: string, state: "visible" | "hidden" = "visible") =>
    tv
      .locator(what)
      .waitFor({ state, timeout: 5000 })
      .then(
        () => true,
        () => false,
      );
  check("правила второй игры на экране", await shown("#game.rules"));
  await tv.keyboard.press("Escape");
  await need("меню вместо правил", mode("menu"));
  check("ушли с правил в меню: карточки правил нет", await shown("#game", "hidden"));
  await tv.keyboard.press("Enter");
  await need("снова правила второй игры", shown("#game.rules"));
  await tv.keyboard.press("Enter");
  await need("первый отзыв", shown("#game.ask"));
  const talks = () => document.querySelector("#tv")!.classList.contains("talk");
  await need("Аркадий читает отзыв", soon(tv, talks, "", 15_000));
  g = await game("ask");
  check("Аркадий читает отзыв, песня идёт фоном", g.list.length === 8 && !(await video()).paused);
  await snap(tv, "review-a");
  await tv.keyboard.press("Enter");
  await need("ответ на отзыв", shown("#game.answer"));
  check("ответ с шуткой", (await tv.locator("#note").innerText()).length > 5);
  await snap(tv, "review-b");
  await tv.keyboard.press("Escape");
  await need("меню посреди игры", mode("menu"));
  await need("игра спряталась", shown("#game", "hidden"));
  await tv.keyboard.press("Enter");
  check("из меню возвращаемся в ту же игру", await shown("#game.answer"));
  await snap(r, "game-remote-answer");
} finally {
  await browser.close();
  server.kill();
  rmSync(data, { recursive: true });
}
check(`ошибок на страницах нет ${errors.join("; ")}`, !errors.length);
process.exit(failed ? 1 : 0);
