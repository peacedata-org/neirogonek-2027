/** Пульт на лендинге тот же самый, что на телефоне: те же кнопки на тех же местах, и все работают.
 *  Нейросеть подставная. Запуск: bun run test same */
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium, type Frame, type Page } from "playwright-core";
import { loadSongs } from "../server/songs.ts";
import { PORT } from "./port.ts";
import { skippable, soon } from "./skip.ts";

const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const shots = process.argv[2] ?? "/tmp/shots-same";
mkdirSync(shots, { recursive: true });
const data = mkdtempSync(`${tmpdir()}/same-`);
for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) cpSync(`${REAL}/${f}.json`, `${data}/${f}.json`);
writeFileSync(
  `${data}/.env`,
  `LLM_BASE_URL=http://127.0.0.1:${PORT + 1}\nLLM_API_KEY=x\nLLM_MODEL=big\nLLM_MODERATOR=small\n`,
);
/** Что дошло до модератора */
const moderated: string[] = [];
const model = Bun.serve({
  port: PORT + 1,
  async fetch(req) {
    const body = (await req.json()) as { model: string; messages: { content: string }[] };
    const small = body.model === "small";
    if (small) moderated.push((JSON.parse(body.messages.at(-1)!.content) as { text: string }).text);
    const content = small ? '{"verdict":"ok"}' : '{"say":"Слышу вас с лендинга","remember":[]}';
    return Response.json({ choices: [{ message: { content } }] });
  },
});
const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: String(PORT), VOICE_URL: "http://127.0.0.1:9" };
const server = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
const base = `http://127.0.0.1:${PORT}`;
for (let i = 0; i < 100 && !(await fetch(`${base}/robots.txt`).catch(() => null)); i++) await Bun.sleep(100);

let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : more);
}
const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server", "--mute-audio"] });
const until = async (what: () => Promise<boolean>, ms = 9000) => {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(150)) if (await what()) return true;
  return false;
};
async function open(path: string, width: number, height: number) {
  const context = await browser.newContext({ viewport: { width, height } });
  // Туториал уже прошли, подсказки вкладок видели: сравниваем сам пульт
  const mine = { taught: "1", "tip-screen": "1", "tip-guests": "1", "tip-more": "1", remote: "мой", solo: "свой" };
  await context.addInitScript((x) => sessionStorage.length || Object.assign(localStorage, x), mine);
  await context.addInitScript(skippable);
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => check(`ошибка на странице: ${e.message}`, false));
  await page.goto(path.startsWith("http") ? path : base + path);
  return page;
}
type Pult = Page | Frame;
/** Всё, что можно нажать или заполнить, по порядку: что это, где стоит и какого размера. Сами песни у вечеров разные */
const list = (at: Pult) =>
  at.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("button, a, input, textarea, summary")]
      .filter((e) => e.offsetParent && !e.closest("#list, #off"))
      .map((e) => {
        const r = e.getBoundingClientRect();
        const { a = "", x = "", go = "", open: to = "", t = "", l = "" } = e.dataset;
        // На «Поделиться песней» название песни, а она у вечеров разная
        const words = e.id === "share-song" ? "" : (e.ariaLabel ?? e.textContent!.trim());
        const name = [e.tagName, e.id, a, x, go, to, t, l, words].join(" ");
        return `${name.replace(/ +/g, " ")} ${[r.x, r.y + scrollY, r.width, r.height].map(Math.round).join()}`;
      }),
  );
/** Вкладки и страницы без своей вкладки: чем их открыть */
const PLACES = {
  Пульт: ".dock [data-t=screen]",
  "СМС-чат": "#screen [data-open=texting]",
  Музыка: ".dock [data-t=music]",
  Ещё: ".dock [data-t=more]",
  Гости: "#toGuests",
  "Как это работает": "#teach",
  Игры: ".dock [data-t=home]",
  Аркадий: "#home .w[data-open=host]",
};
async function walk(at: Pult, page: Page, snap: string) {
  const out: Record<string, string[]> = {};
  // Песня и реплика у вечеров разные, занимают то одну строку, то две. Нового вечера у пробы нет: стирать там
  // нечего. Саму кнопку проверяем отдельно, после обхода
  const even = await at.addStyleTag({ content: "#reply, #where, #song, #renew { display: none !important }" });
  for (const [name, button] of Object.entries(PLACES)) {
    if (name === "СМС-чат") await at.locator(PLACES["Пульт"]).click();
    if (name === "Как это работает") await at.locator(PLACES["Ещё"]).click();
    await at.locator(button).click();
    if (name === "Ещё") {
      await at.locator("#evening").evaluate((e: HTMLDetailsElement) => (e.open = true));
      // Длинное название заняло бы две строки и сдвинуло всё, что ниже
      await at.locator("#share-song small").evaluate((e: HTMLElement) => (e.style.display = "none"));
    }
    await page.waitForTimeout(250);
    // Нажатая кнопка ещё сжата: меряем, когда отпустит
    await at.waitForFunction(() => !document.querySelector(".down, .fade"));
    out[name] = await list(at);
    const spot = snap === "лендинг" ? page.locator("#phone") : page;
    await spot.screenshot({ path: `${shots}/${snap}-${name}.png` });
  }
  await even.evaluate((e) => (e as Element).remove());
  await at.locator(PLACES["Пульт"]).click();
  return out;
}
try {
  const land = await open("/", 1440, 900);
  await land.mouse.move(300, 300);
  await land.locator("body.live").waitFor();
  await land.locator("#start").click();
  await land.locator("body.on").waitFor();
  const pult = land.frames().find((f) => f.url().endsWith("/remote"))!;
  const tv = land.frames().find((f) => f.url().includes("/tv#demo-"))!;
  await pult.locator(".pad .ok[data-face*=Пауза]").waitFor();
  const offer = (await (await fetch(`${base}/evening`)).json()) as { room: string | null; seen: boolean };
  check("новому телевизору эфир лендинга не предлагаем", offer.room === null && !offer.seen, offer);

  const size = await pult.evaluate(() => [innerWidth, innerHeight] as const);
  const screen = await open("/tv?new", 1280, 720);
  await screen.locator("#tiles .tile").first().waitFor({ state: "attached" });
  const phone = await open(`/remote#${await screen.evaluate(() => localStorage.getItem("room"))}`, ...size);
  await phone.locator("#start").click();
  await phone.locator(".pad .ok[data-face*=Пауза]").waitFor();
  const guest = await open(
    `/remote#demo-${(await land.evaluate(() => localStorage.getItem("demo")))!.split(" ")[0]}`,
    ...size,
  );
  await guest.locator("#screen").waitFor();
  await land.waitForTimeout(500);
  const [real, site, lent] = await Promise.all([
    walk(phone, phone, "телефон"),
    walk(pult, land, "лендинг"),
    walk(guest, guest, "по коду"),
  ]);
  const renew = await Promise.all(
    [phone, pult, guest].map((x) => x.locator("#renew").evaluate((e: HTMLElement) => e.hidden)),
  );
  check("новый вечер начинают только у настоящего телевизора", renew.join() === "false,true,true", renew);
  for (const name of Object.keys(PLACES)) {
    for (const [who, mine] of [
      ["пульт на лендинге", site[name]!],
      ["телефон по коду с лендинга", lent[name]!],
    ] as const) {
      const odd = [
        ...real[name]!.filter((x) => !mine.includes(x)),
        ...mine.filter((x) => !real[name]!.includes(x)).map((x) => `лишнее: ${x}`),
      ];
      check(
        `«${name}»: ${who} как настоящий (${mine.length})`,
        real[name]!.length > 5 && real[name]!.join() === mine.join(),
        odd,
      );
    }
  }

  // И всё это работает
  await pult.locator("#screen [data-open=texting]").click();
  await pult.locator("#sms [name=name]").fill("Лена, Тула");
  await pult.locator("#sms [name=text]").fill("Привет с лендинга");
  await pult.locator("#sms button").click();
  check(
    "СМС ушло модератору и прошло",
    await until(async () => (await pult.locator("#sent").innerText()).includes("принято")),
  );
  // Облако висит секунды и повторится нескоро: караулим сразу. Часы телевизора двигаем, только когда всё остальное
  // проверили: раньше это оборвало бы то, что он показывает
  let late = false;
  const flash = soon(
    tv,
    async () => (await tv.locator("#sms p.on").allInnerTexts()).join().includes("Привет с лендинга"),
    60_000,
    () => late,
  ).catch((e: Error) => (console.log(`караульный: ${e.message}`), false));
  check("модератор видел именно его", moderated.join() === "Привет с лендинга", moderated);
  const [code, pin] = await Promise.all(["#code", "#pin"].map((at) => pult.locator(at).textContent()));
  const body = JSON.stringify({ code: code!.replace(/\D/g, ""), pin, me: "" });
  const entry = (await (await fetch(`${base}/evening`, { method: "POST", body })).json()) as { room: string | null };
  check(
    "код и пароль с пульта настоящие",
    (await land.evaluate(() => localStorage.getItem("demo")))!.startsWith(entry.room ?? "нет"),
  );

  await pult.locator(PLACES["Игры"]).click();
  await pult.locator(PLACES["Аркадий"]).click();
  await pult.locator("#text").fill("Вы меня слышите?");
  await pult.locator("#ask button").first().click();
  check(
    "Аркадий отвечает",
    await until(async () => (await pult.locator("#reply").innerText()).includes("Слышу вас с лендинга")),
  );

  await pult.locator(PLACES["Музыка"]).click();
  const queue = () => pult.locator("#list .row.q").count();
  await pult.locator("#lists [data-l=all]").click();
  const row = pult.locator("#list .row:not(.on):not(.q)");
  await row.nth(1).locator("button").first().click();
  check("песня из списка встала в очередь", await until(async () => (await queue()) === 1));
  // Уже загруженное видео играет с blob: без кода клипа. Берём другую песню из
  // того же каталога: она точно есть на диске и ещё не играет и не стоит в очереди.
  const id = await row.first().getAttribute("data-id");
  const { clip } = (await loadSongs(data)).find((song) => song.id === id)!;
  await pult.locator("#find").fill(`https://youtu.be/${clip}`);
  await pult.locator("#link button").click();
  check("и песня по ссылке", await until(async () => (await queue()) === 2), clip);

  await pult.locator("#find").click();
  // После ссылки пульт прокручен к списку, и поле стоит выше края: это ещё не «у верха»
  const top = () => pult.locator("#find").evaluate((e) => e.getBoundingClientRect().top);
  check("поле встаёт к верху пульта", await until(async () => (await top()) >= 0 && (await top()) < 16), await top());
  await land.screenshot({ path: `${shots}/лендинг-поиск.png` });
  await pult.locator("#out").click();
  await land.waitForTimeout(700);
  check("пульт листает себя, а не лендинг", (await land.evaluate(() => scrollY)) === 0);
  await pult.locator(PLACES["Пульт"]).click();
  await pult.locator("#screen [data-a=mute]").click();
  check(
    "«Без звука» молчит и вся страница",
    await until(async () => (await land.locator("#sound").getAttribute("aria-pressed")) === "false"),
  );
  await pult.locator("#screen [data-a=mute]").click();
  const whole = () => land.evaluate(() => document.fullscreenElement?.id ?? "");
  await pult.locator("#size").click();
  check("«Весь экран» разворачивает телевизор лендинга", await until(async () => (await whole()) === "screen"));
  await guest.locator("#size", { hasText: "Свернуть" }).click();
  check("а телефон его сворачивает", await until(async () => (await whole()) === ""));
  await pult.locator("#screen [data-a=qr]").click();
  await tv.locator("#code.on").waitFor();
  check(
    "«Код пульта» показывает код на экране лендинга",
    !(await tv.locator("#code").innerText()).includes("другой вечер"),
  );
  await land.screenshot({ path: `${shots}/лендинг-код.png` });
  await pult.locator("#screen [data-a=qr]").click();

  late = true;
  check("сообщение видно на экране лендинга", await flash);
  await land.screenshot({ path: `${shots}/лендинг-смс.png` });
  await land.waitForTimeout(5500); // браузер помнит прошлое нажатие 5 секунд, а запросы проверки считает нажатиями
  await guest.locator("#size", { hasText: "Весь экран" }).click();
  await land.waitForTimeout(500); // начни мы смотреть раньше команды, браузер счёл бы нажатием и это
  await tv.locator("#hud", { hasText: "нажмите на телевизор" }).waitFor();
  await land.locator("#screen").click();
  check(
    "с телефона: телевизор просит нажать, и разворачивается",
    await until(async () => (await whole()) === "screen"),
  );
  await land.evaluate(() => document.fullscreenElement && document.exitFullscreen());
  const kept = await land.evaluate(() => ["remote", "solo", "room"].map((k) => localStorage.getItem(k)).join());
  check("домашний вечер гостя цел", kept === "мой,свой,", kept);
  await pult.locator(PLACES["Ещё"]).click();
  const form = pult.locator("#evening form input");
  await form.nth(0).fill((await phone.locator("#code").textContent())!);
  await form.nth(1).fill((await phone.locator("#pin").textContent())!);
  await pult.locator("#evening form button").click();
  await land.waitForURL("**/remote");
  await land.locator("#screen").waitFor();
  const song = (at: Page) => at.locator("#now b").innerText();
  check("«Войти» в другой вечер открывает его пульт", (await song(land)) === (await song(phone)));
} catch (e) {
  check((e as Error).message.split("\n").slice(0, 3).join(" "), false);
} finally {
  await browser.close();
  server.kill();
  void model.stop(true);
  rmSync(data, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
