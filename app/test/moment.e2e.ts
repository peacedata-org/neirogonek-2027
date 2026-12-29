/** «Особый момент»: телевизор, телефон автора и чужой телефон в настоящем браузере. Запуск: bun run test moment.
 *  Три вечера друг от друга не зависят. yes: «Да» с голосом. back: без голоса, «к музыке» с перезагрузками. again: короткое «Да».
 *  Один вечер: bun test/moment.e2e.ts back ПАПКА_ДЛЯ_СНИМКОВ. Без имени вечера идут все три разом */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium, type Page } from "playwright-core";
import { agree } from "./sure.ts";
import { ASK, HOST, JOY } from "../server/parts/moment-slides.ts";
import { PORT } from "./port.ts";

const PARTS = ["yes", "back", "again"] as const;
const PART = PARTS.find((x) => x === process.argv[2]);
if (!PART) {
  const codes = await Promise.all(
    PARTS.map((part, k) => {
      const env = { ...process.env, TEST_PORT: String(PORT + 2 * k) };
      const cmd = ["bun", import.meta.path, part, ...process.argv.slice(2)];
      return Bun.spawn(cmd, { env, stdout: "inherit", stderr: "inherit" }).exited;
    }),
  );
  process.exit(codes.some(Boolean) ? 1 : 0);
}
const near = `${import.meta.dir}/../../data`;
const REAL = process.env.HOME_DATA ?? (existsSync(near) ? near : `${process.env.HOME}/code/new-2027/data`);
const data = mkdtempSync(`${tmpdir()}/moment-`);
const shots = process.argv[3] ?? "/tmp/shots-moment";
mkdirSync(shots, { recursive: true });
for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) await Bun.write(`${data}/${f}.json`, Bun.file(`${REAL}/${f}.json`));
// Голос поддельный: готовая запись с лендинга. Во втором вечере его нет совсем
const spoken: string[] = [];
const voice =
  PART === "yes" &&
  Bun.serve({
    port: PORT + 1,
    hostname: "127.0.0.1",
    async fetch(req) {
      spoken.push(((await req.json()) as { text: string }).text);
      return new Response(Bun.file(`${import.meta.dir}/../web/hello/off1.mp3`));
    },
  });
const env = {
  ...process.env,
  SHOW_DATA: data,
  SHOW_PORT: String(PORT),
  VOICE_URL: `http://127.0.0.1:${PORT + 1}`,
  NO_PROXY: "127.0.0.1",
  no_proxy: "127.0.0.1",
};
const serve = () =>
  Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore", stderr: "inherit" });
let server = serve();
const base = `http://127.0.0.1:${PORT}`;
const awake = async () => {
  for (let i = 0; i < 80 && !(await fetch(base).catch(() => null)); i++) await Bun.sleep(100);
};
await awake();

let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", `[${PART}]`, what, ok ? "" : more);
}
const errors: string[] = [];
const args = ["--no-proxy-server"];
const browser = await chromium.launch({ channel: "chrome", args });
try {
  /** Всё, что сервер прислал странице */
  const listen = (page: Page) => {
    const got: string[] = [];
    page.on("websocket", (ws) => ws.on("framereceived", (f) => got.push(String(f.payload))));
    return got;
  };
  const tv = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  tv.on("pageerror", (e) => errors.push(e.message));
  const tvGot = listen(tv);
  // Звук вне документа не виден: запоминаем каждую созданную запись
  await tv.addInitScript(() => {
    const all: HTMLAudioElement[] = [];
    const Real = Audio;
    Object.assign(window, {
      sounds: all,
      Audio: function (src?: string) {
        const a = new Real(src);
        all.push(a);
        return a;
      },
    });
  });
  const sounds = () =>
    tv.evaluate(() =>
      (window as unknown as { sounds: HTMLAudioElement[] }).sounds
        .filter((a) => !a.paused)
        .map((a) => ({ name: /theme|finale|voice/.exec(a.src)?.[0] ?? a.src, volume: a.volume, at: a.currentTime })),
    );
  const clip = () =>
    tv.evaluate(() => {
      const v = document.querySelector("video")!;
      return { at: v.currentTime, paused: v.paused, volume: v.volume, src: v.src };
    });
  await tv.goto(`${base}/tv?new`);
  await tv.waitForTimeout(600);
  const room = readdirSync(`${data}/rooms`)[0]!.replace(".json", "");
  const phone = async (who: string) => {
    const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true })).newPage();
    await page.addInitScript(() => void (location.protocol === "http:" && localStorage.setItem("taught", "1")));
    page.on("pageerror", (e) => errors.push(`${who}: ${e.message}`));
    page.setDefaultTimeout(6000);
    await agree(page);
    const got = listen(page);
    await page.goto(`${base}/remote#${room}`);
    await page.locator('[data-t="more"]').click();
    await page.locator("#toGuests").click();
    await page.waitForTimeout(300);
    return { page, got };
  };
  /** small: ещё и на экране 720. Нужен там, где текст длинный */
  const shot = async (name: string, small = false) => {
    for (const [width, height] of [...(small ? ([[1280, 720]] as const) : []), [1920, 1080]] as const) {
      await tv.setViewportSize({ width, height });
      await tv.waitForTimeout(120);
      await tv.screenshot({ path: `${shots}/${name}-${height}.png` });
    }
  };
  const kind = () =>
    tv.evaluate(() => document.querySelector<HTMLElement>("#moment-tv.on.in")?.dataset.k ?? "нет момента");
  const until = async (want: string) => {
    for (let i = 0; i < 120; i++) {
      if ((await kind()) === want) return true;
      await tv.waitForTimeout(200);
    }
    return false;
  };
  /** Ждёт само состояние, а не паузу с запасом. Не дождались: строка FAIL, дальше идём, чтобы увидеть остальное */
  const met = async (what: string, test: () => Promise<boolean>, limit = 10_000) => {
    const end = Date.now() + limit;
    while (!(await test())) {
      if (Date.now() > end) return check(`дождались: ${what}`, false, `прошло ${limit / 1000} с`);
      await Bun.sleep(100);
    }
  };
  /** Доводит переходы кадра до конца: вёрстка та же, что после ожидания. Шрифт ждём, с запасным размеры другие.
   *  Только переходы: звёзды мерцают без конца, у них finish() бросает ошибку */
  const settle = (page: Page, box: string) =>
    page.evaluate(async (box) => {
      const vow = document.querySelector(box)!;
      vow.getBoundingClientRect(); // после раскладки шрифт уже запрошен
      const late = new Promise((_, no) => setTimeout(no, 10_000, new Error("шрифт кадра не загрузился за 10 с")));
      await Promise.race([document.fonts.ready, late]);
      for (const a of vow.getAnimations({ subtree: true })) if (a instanceof CSSTransition) a.finish();
      for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
    }, box);
  /** Кадр проявился сам, в своё время */
  const still = () =>
    tv.evaluate(() => {
      const say = document.querySelector("#moment-tv.on.in .say");
      return !!say && document.fonts.status === "loaded" && !say.getAnimations().length;
    });
  /** Слой момента с телевизора убран совсем */
  const gone = async () => !(await tv.locator("#moment-tv").count());
  /** Включает эфир и ждёт, пока после заставки пойдёт клип: во время неё он стоит */
  const begin = async () => {
    await tv.keyboard.press("Enter");
    await met(
      "после заставки пошёл клип",
      () =>
        tv.evaluate(() => {
          const v = document.querySelector("video")!;
          return !v.paused && v.currentTime > 0.5 && v.readyState > 2;
        }),
      20_000,
    );
  };
  /** Текст целиком внутри кадра и строки не шире экрана */
  const fits = () =>
    tv.evaluate(() => {
      const box = document.getElementById("moment-tv")!;
      const area = box.getBoundingClientRect();
      return [...box.querySelectorAll(".say > *")].every((e) => {
        const r = e.getBoundingClientRect();
        if (!r.width) return true;
        return (
          r.top >= area.top && r.bottom <= area.bottom && r.left >= area.left && e.scrollWidth <= e.clientWidth + 2
        );
      });
    });
  const holdFor = async (page: Page, ms: number) => {
    const button = page.locator("#moment .hold");
    await button.evaluate((e) => e.scrollIntoView({ block: "center" })); // иначе кнопка бывает под нижней панелью
    const box = (await button.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(ms);
  };
  const press = async (page: Page, what: "next" | "stop") => {
    await page.locator(`#moment-live .${what}:not([disabled])`).click();
  };
  const wide = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

  const a = await phone("автор");
  const b = await phone("чужой");
  const fill = async (d: { to: string; from: string; words?: string; ask?: string }) => {
    await a.page.locator("#moment .quiet").click();
    for (const [k, v] of Object.entries(d)) await a.page.locator(`#moment [name=${k}]`).fill(v);
    await a.page.waitForTimeout(800);
  };
  const secret = (got: string[], words: string[]) => got.some((x) => words.some((w) => x.includes(w)));
  /** Экран «Гости» целиком, как его увидит тот, кто заглянул в телефон */
  const look = (page: Page) => page.locator("#moment").innerText();

  const yes = async () => {
    const LONG = { to: "Константина-Александрита", from: "Мистер Кассиопеев-Орионс" };
    const WORDS = `${"Рядом с тобой даже обычный вторник похож на праздник. ".repeat(5)}Спасибо тебе.`;
    const untouched = await look(a.page);
    await a.page.locator("#guests").screenshot({ path: `${shots}/phone-guests.png` });
    check(
      "вход ничего не выдаёт",
      untouched.replace(/\s+/g, " ").trim() === "Особый момент Сказать близкому самое важное",
    );
    await a.page.locator("#moment .quiet").click();
    const empty = await look(a.page);
    await a.page.screenshot({ path: `${shots}/phone-empty.png`, fullPage: true });
    await a.page.locator("#moment .quiet").click();

    const before = { b: b.got.length, tv: tvGot.length };
    const real = (x: string) => !x.includes('"ping"') && !x.includes('"progress"');
    await fill({ ...LONG, words: WORDS });
    await a.page.locator("#moment [name=find]").fill("а");
    await a.page.locator("#moment .found button").first().click();
    const song = (await a.page.locator("#moment .chosen span").textContent())!;
    await a.page.waitForTimeout(700);
    await a.page.screenshot({ path: `${shots}/phone-filled.png`, fullPage: true });
    check("на телефоне ничего не вылезает вбок", await wide(a.page));
    check(
      "подготовка: другим не ушло ни одного сообщения",
      ![...b.got.slice(before.b), ...tvGot.slice(before.tv)].some(real),
    );

    await a.page.locator("#moment .hide").click();
    await a.page.waitForTimeout(400);
    check("спрятано: вкладка как нетронутая", (await look(a.page)) === untouched);
    await a.page.reload();
    await a.page.locator('[data-t="more"]').click();
    await a.page.locator("#toGuests").click();
    await a.page.locator("#moment .quiet").click();
    await a.page.waitForTimeout(500);
    const values = () =>
      a.page.locator("#moment [name]").evaluateAll((all) => all.map((e) => (e as HTMLInputElement).value).join(""));
    check("после перезагрузки внутри тоже пусто", (await look(a.page)) === empty && !(await values()));
    await b.page.locator("#moment .quiet").click();
    await b.page.locator("#moment .show").click();
    check(
      "на чужом телефоне то же самое",
      (await look(b.page)).replace("На этом телефоне пока ничего нет", "").replace(/\s+/g, "") ===
        empty.replace(/\s+/g, ""),
    );
    await a.page.locator("#moment .show").click();
    await a.page.waitForTimeout(400);
    check(
      "заготовка вернулась целиком",
      (await a.page.locator("#moment [name=words]").inputValue()) === WORDS && (await look(a.page)).includes(song),
    );

    await a.page.locator("#moment .try").click();
    const trial = ["dark", "host", "name", "words", "ask", "yes"];
    const seen: string[] = [];
    // Пока кадр меняется, data-k ещё прежний, а класса in нет
    const step = () =>
      a.page.evaluate(() => document.querySelector<HTMLElement>("#moment-live .vow.in")?.dataset.k ?? "");
    for (const [k, name] of trial.entries()) {
      await met(`кадр репетиции ${name}`, async () => (await step()) === name);
      seen.push(await step());
      if (name === "yes") await a.page.waitForTimeout(1200); // салют разгорается
      else await settle(a.page, "#moment-live .vow");
      if (k > 1) await a.page.screenshot({ path: `${shots}/phone-trial-${name}.png` });
      await press(a.page, "next");
    }
    check("репетиция показала все кадры по порядку", seen.join() === trial.join(), seen);
    check("репетиция прошла и закрылась", await a.page.locator("#moment-live").isHidden());
    check("репетиция на телевизор не попала", (await kind()) === "нет момента" && !secret(tvGot, [LONG.to, LONG.from]));

    await holdFor(a.page, 1700);
    await a.page.mouse.up();
    await a.page.waitForTimeout(300);
    check(
      "до начала эфира не стартует и объясняет почему",
      /Поехали/.test((await a.page.locator("#moment .note").textContent())!),
    );
    await tv.keyboard.press("Enter");
    // Сначала здоровается, музыка под ним приглушена. Договорил: класс aside снят, громкость возвращается
    const has = (name: string) => tv.evaluate((name) => document.querySelector("#tv")!.classList.contains(name), name);
    await met("Аркадий здоровается", () => has("talk"), 20_000);
    await met("Аркадий договорил, снова клип", async () => !(await has("aside")), 20_000);
    await b.page.evaluate(() => scrollTo(0, 0));
    await holdFor(a.page, 700);
    await a.page.screenshot({ path: `${shots}/phone-hold.png` });
    await a.page.mouse.up();
    await a.page.waitForTimeout(1200);
    check("короткое нажатие не запускает", (await kind()) === "нет момента");
    check(
      "до старта ни слова на телевизор и чужой пульт",
      !secret([...tvGot, ...b.got], [LONG.to, LONG.from, "обычный вторник"]),
    );
    const song0 = await clip();
    check("песня играет", !song0.paused && song0.volume > 0.1, song0);

    await holdFor(a.page, 1700);
    await a.page.mouse.up();
    await tv.waitForTimeout(900);
    const fading = await clip();
    check("музыка стихает плавно", !fading.paused && fading.volume < song0.volume && fading.volume > 0.02, fading);
    check("кадр темноты", await until("dark"));
    await tv.waitForTimeout(3000);
    check("песня замерла, стоит тишина", (await clip()).paused && !(await sounds()).length, [
      await clip(),
      await sounds(),
    ]);
    await shot("tv-1-dark");
    check("Аркадий говорит сам", await until("host"));
    let speech = await sounds();
    // Тема должна уже звучать: с тихой нулевой темой голос громче всегда
    const over = () => {
      const theme = speech.find((x) => x.name === "theme");
      return (
        !!theme && theme.volume > 0 && speech.some((x) => x.name === "voice" && x.at > 0 && x.volume > theme.volume * 3)
      );
    };
    await met("голос звучит поверх темы", async () => {
      speech = await sounds();
      return over();
    });
    check("голос слышен, музыка под ним тише", over(), speech);
    await met("кадр ведущего проявился", still);
    await shot("tv-2-host");
    check("реплика целиком в кадре", await fits());
    await a.page.screenshot({ path: `${shots}/phone-live-host.png` });
    check(
      "голос просили заранее, имён в речи нет",
      spoken.includes(HOST) && spoken.includes(JOY) && !secret(spoken, [LONG.to, LONG.from]),
    );

    for (const k of ["Enter", "Escape", "n", "ArrowRight"]) await tv.keyboard.press(k);
    await b.page.locator('[data-t="screen"]').click();
    for (const x of ["[data-a=ok]", "[data-a=back]", "[data-a=menu]", "[data-go=rest]", "[data-a=mute]"])
      await b.page.locator(`#screen ${x}`).first().click();
    await b.page.waitForTimeout(300);
    await b.page.screenshot({ path: `${shots}/phone-other.png` });
    check(
      "чужие кнопки ничего не меняют",
      (await kind()) === "host" && !(await b.page.locator("#moment-live").isVisible()),
    );

    await press(a.page, "next");
    check("имя", await until("name"));
    await settle(tv, "#moment-tv");
    await shot("tv-3-name-long", true);
    check("длинное имя помещается", await fits());
    await a.page.screenshot({ path: `${shots}/phone-live-name.png` });
    await press(a.page, "next");
    check("слова", await until("words"));
    await settle(tv, "#moment-tv");
    await shot("tv-4-words-long", true);
    check("300 знаков помещаются", await fits());
    await a.page.screenshot({ path: `${shots}/phone-live-words.png` });
    await a.page.locator("#moment-live .next").dblclick();
    check("вопрос", await until("ask"));
    check("оформление сменилось вместе с вопросом", (await tv.locator("html").getAttribute("data-shot")) === "Z5");
    await tv.waitForTimeout(1000); // второе нажатие, если бы сработало, успело бы дойти
    await settle(tv, "#moment-tv");
    await shot("tv-5-ask");
    check("двойное нажатие не ответило «да»", (await kind()) === "ask");
    await a.page.screenshot({ path: `${shots}/phone-live-ask.png` });
    await press(a.page, "next");
    check("«Да»", await until("yes"));
    check("в кадре оформление финала", (await tv.locator("html").getAttribute("data-shot")) === "Z6");
    await tv.waitForTimeout(2300);
    await shot("tv-6-yes-long", true);
    check("оба длинных имени помещаются", await fits());
    check(
      "звучит финал, тема ушла",
      (await sounds())
        .map((x) => x.name)
        .filter((x) => x !== "voice")
        .join() === "finale",
      await sounds(),
    );
    await a.page.screenshot({ path: `${shots}/phone-live-yes.png` });
    await press(a.page, "next");
    const plate = async () => (await tv.locator("#now b").textContent()) ?? "";
    // Плашка меняется позже клипа, а пустая строка есть в любом названии
    await met("слой снят, наша песня в плашке и играет", async () => {
      const title = await plate();
      return (await gone()) && !!title && song.includes(title) && !(await clip()).paused;
    });
    await tv.screenshot({ path: `${shots}/tv-7-song.png` });
    const ours = await clip();
    const title = await plate();
    check("включилась наша песня", !!title && song.includes(title) && !ours.paused, [song, title, ours]);
    check("слой момента и его звук убраны", (await gone()) && !(await sounds()).length);
    check("телефон снова нетронут", (await a.page.locator("#moment .prep").isHidden()) && !(await values()));
  };

  const back = async () => {
    const DRAFT = { to: "Вега", from: "Орион", words: "Ты мой дом.\nОстанемся вместе?" };
    await Promise.all([begin(), fill(DRAFT)]);
    await b.page.locator('[data-t="screen"]').click();
    await b.page.locator("[data-go=tv]").first().click();
    await holdFor(a.page, 1700);
    await a.page.mouse.up();
    await a.page.waitForTimeout(300);
    check(
      "в режиме тишины старт отложен, автор знает почему",
      /обычное ТВ/.test((await a.page.locator("#moment .note").textContent())!),
    );
    await a.page.screenshot({ path: `${shots}/phone-quiet.png` });
    check("остальные не узнали", !secret([...tvGot, ...b.got], ["Вега", "обычное ТВ, наш"]));
    await b.page.locator("[data-go=clip]").first().click();
    await tv.waitForTimeout(1500);
    const song0 = await clip();
    const hold = a.page.locator("#moment .hold");
    await hold.focus();
    await a.page.keyboard.down("Enter");
    await a.page.waitForTimeout(1700);
    await a.page.keyboard.up("Enter");
    check("старт с клавиатуры, без голосового сервера", await until("dark"));
    check("без голоса кадры идут сами", await until("host"));
    check("реплика написана на экране", (await tv.locator("#moment-tv p").first().textContent()) === HOST);
    check("имя пришло само", await until("name"));
    await settle(tv, "#moment-tv");
    await shot("tv-3-name");

    // Телевизор перезагрузили посреди момента
    await tv.reload();
    check("телевизор вернулся в тот же кадр", await until("name"));
    await a.page.reload();
    await a.page.waitForTimeout(700);
    check("телефон автора вернулся к своим кнопкам", await a.page.locator("#moment-live .next").isVisible());
    await b.page.reload();
    await b.page.waitForTimeout(500);
    check("у чужого их нет", await b.page.locator("#moment-live").isHidden());
    server.kill();
    await server.exited;
    server = serve();
    await awake();
    for (let i = 0; i < 40 && !(await a.page.locator("#off").isHidden()); i++) await a.page.waitForTimeout(200);
    await tv.waitForTimeout(1800);
    check("перезапуск сервера пережили", (await kind()) === "name");
    await a.page.locator("#moment-live [data-c=play]").click();
    await a.page.waitForTimeout(300);
    check("пауза есть у автора", (await a.page.locator("#moment-live [data-c=play]").textContent()) === "Продолжить");
    await a.page.locator("#moment-live [data-c=play]").click();
    await press(a.page, "next");
    check("слова", await until("words"));
    await settle(tv, "#moment-tv");
    await shot("tv-4-words");

    // Телефон автора пропал: ведёт пульт телевизора
    const url = a.page.url();
    await a.page.goto("about:blank");
    await tv.waitForTimeout(400);
    await tv.keyboard.press("Enter");
    check("без телефона автора ОК на телевизоре ведёт дальше", await until("ask"));
    check("вопрос по умолчанию", (await tv.locator("#moment-tv h1").first().textContent()) === ASK);
    // Телефон мог просто моргнуть, поэтому подсказка включена, но проявится не сразу
    const keys = () =>
      tv.evaluate(() => {
        const e = document.querySelector("#moment-tv .keys")!;
        const { opacity, transitionDelay } = getComputedStyle(e);
        return { on: e.classList.contains("on"), opacity: Number(opacity), delay: transitionDelay };
      });
    await met("подсказка для пульта телевизора включена", async () => (await keys()).on);
    const early = await keys();
    check("подсказка для пульта телевизора ждёт", early.opacity < 0.1 && early.delay === "8s", early);
    await settle(tv, "#moment-tv");
    const late = await keys();
    check("и потом проявляется", late.on && late.opacity === 1, late);
    await shot("tv-5-ask-help");
    await a.page.goto(url);
    await a.page.waitForTimeout(700);
    const said = tvGot.length;
    await press(a.page, "stop");
    await tv.waitForTimeout(2000); // лишняя реплика вслед успела бы прийти
    await met("слой снят, прежняя песня играет", async () => {
      const { src, paused } = await clip();
      return (await gone()) && src === song0.src && !paused;
    });
    const now = await clip();
    check(
      "та же песня с того же места",
      now.src === song0.src && !now.paused && now.at >= song0.at && now.at < song0.at + 12,
      [song0, now],
    );
    check(
      "ни слова вслед",
      tvGot
        .slice(said)
        .filter((x) => x.includes('"state"'))
        .every((x) => (JSON.parse(x) as { say: unknown }).say === null),
    );
    await tv.screenshot({ path: `${shots}/tv-8-back.png` });
    await a.page.locator('[data-t="more"]').click();
    await a.page.locator("#toGuests").click();
    await a.page.locator("#moment .quiet").click();
    await a.page.locator("#moment .show").click();
    await a.page.waitForTimeout(400);
    check("заготовка на месте", (await a.page.locator("#moment [name=to]").inputValue()) === "Вега");
  };

  const again = async () => {
    await Promise.all([begin(), fill({ to: "Вега", from: "Орион" })]);
    const song0 = await clip();
    await holdFor(a.page, 1700);
    await a.page.mouse.up();
    for (const k of ["host", "name", "ask", "yes"]) {
      await press(a.page, "next");
      await until(k);
    }
    await tv.waitForTimeout(2300);
    await shot("tv-6-yes");
    await tv.emulateMedia({ reducedMotion: "reduce" });
    await tv.waitForTimeout(300);
    await tv.screenshot({ path: `${shots}/tv-6-yes-calm.png` });
    await tv.waitForTimeout(23_500);
    check(
      "после поздравления программа вернулась сама",
      (await kind()) === "нет момента" && !(await clip()).paused && (await clip()).src === song0.src,
    );
  };
  await { yes, back, again }[PART]();
  check("ошибок на страницах нет", !errors.length, errors);
} catch (e) {
  failed++;
  console.log("FAIL", `[${PART}]`, e);
} finally {
  await browser.close();
  server.kill();
  await server.exited;
  if (voice) await voice.stop(true);
  rmSync(data, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
