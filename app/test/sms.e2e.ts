/** СМС-чат целиком: телефон пишет, модератор отвечает, облако выходит на двух экранах, хозяин убирает.
 *  Нейросеть подставная: отвечает по словам из сообщения. Запуск: bun run test sms sms-stars */
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium, type Page } from "playwright-core";
import { agree } from "./sure.ts";
import { methods } from "./old.ts";
import { PORT } from "./port.ts";

const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const KEY = "проверка-ключа-хозяина";
const part = process.argv[2] ?? "talk";
const shots = process.argv[3] ?? "/tmp/shots-sms";
mkdirSync(shots, { recursive: true });
const data = mkdtempSync(`${tmpdir()}/sms-`);
for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) cpSync(`${REAL}/${f}.json`, `${data}/${f}.json`);
writeFileSync(
  `${data}/.env`,
  `LLM_BASE_URL=http://127.0.0.1:${PORT + 1}\nLLM_API_KEY=x\nLLM_MODEL=big\nLLM_MODERATOR=small\n`,
);
/** Подставная модель. Запоминает, что ей прислали */
const asked: { model: string; name: string; text: string }[] = [];
const model = Bun.serve({
  port: PORT + 1,
  async fetch(req) {
    const body = (await req.json()) as { model: string; messages: { content: string }[] };
    const last = body.messages.at(-1)!.content;
    let content = '{"say":"Привет","remember":[]}';
    if (body.model === "small") {
      const letter = JSON.parse(last) as { name: string; text: string };
      asked.push({ model: body.model, ...letter });
      await Bun.sleep(400);
      if (letter.text.includes("молчи")) return new Response("", { status: 500 });
      content = `{"verdict":"${letter.text.includes("бубубу") ? "mean" : "ok"}"}`;
    }
    return Response.json({ choices: [{ message: { content } }] });
  },
});
const env = {
  ...process.env,
  SHOW_DATA: data,
  SHOW_PORT: String(PORT),
  VOICE_URL: "http://127.0.0.1:9",
  ADMIN_KEY: KEY,
};
const server = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
const base = `http://127.0.0.1:${PORT}`;
for (let i = 0; i < 100 && !(await fetch(`${base}/robots.txt`).catch(() => null)); i++) await Bun.sleep(100);

let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : more);
}
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--no-proxy-server", "--mute-audio", "--autoplay-policy=no-user-gesture-required"],
});
const watch = (page: Page) => {
  page.setDefaultTimeout(6000);
  page.on("pageerror", (e) => check(`ошибка на странице: ${e.message}`, false));
  void agree(page);
};
/** Сколько сообщений отправил телефон */
const letters = new WeakMap<Page, number>();
async function open(path: string, width: number, height: number, aged = false) {
  const context = await browser.newContext({ viewport: { width, height } });
  await context.addInitScript(() => localStorage.setItem("taught", "1"));
  if (aged) await context.addInitScript(methods);
  const page = await context.newPage();
  watch(page);
  page.on("websocket", (ws) =>
    ws.on("framesent", ({ payload }) => {
      if ("sms" in (JSON.parse(String(payload)) as object)) letters.set(page, (letters.get(page) ?? 0) + 1);
    }),
  );
  await page.goto(base + path);
  return page;
}
/** aged: телефон без новых методов (test/old.ts) */
async function screen(aged = false) {
  const tv = await open("/tv?new", 1280, 720);
  await tv.waitForTimeout(800);
  const room = await tv.evaluate(() => localStorage.getItem("room"));
  const phone = await open(`/remote#${room}`, 390, 844, aged);
  await phone.locator("#start").click();
  await phone.locator(".dock [data-t=music]").click();
  return { tv, phone, room };
}
/** Открывает на пульте страницу чата */
async function chat(phone: Page) {
  await phone.locator(".dock [data-t=screen]").click();
  await phone.locator("#texts").click();
}
/** Пишет и нажимает «Отправить». Вечер ещё молчит после прошлого сообщения: ждём, пока кнопка откроется */
async function write(phone: Page, words: string) {
  await phone.locator("#sms textarea").fill(words);
  await phone.locator("#sms button").click({ timeout: 15_000 });
}
/** Что написано в облаке, если оно на экране */
const text = (tv: Page) => tv.locator("#sms p").evaluate((e) => (e.className === "on" ? e.textContent! : ""));
const shown = (tv: Page) => tv.locator("#sms").evaluate((e) => e.classList.contains("on"));
const until = async (what: () => Promise<boolean>, ms = 25_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(150)) if (await what()) return true;
  return false;
};
async function enter() {
  const owner = await open("/admin", 1100, 900);
  await owner.locator("#key").fill(KEY);
  await owner.locator("#door button").click();
  return owner;
}
try {
  const [a, b] = await Promise.all([screen(), screen(true)]);
  const { tv, phone } = a;
  await phone.screenshot({ path: `${shots}/music.png` });
  await phone.locator(".dock [data-t=screen]").click();
  await phone.screenshot({ path: `${shots}/remote.png` });
  await phone.locator("#texts").click();
  const send = async (words: string, name?: string) => {
    if (name !== undefined) await phone.locator("#sms [name=name]").fill(name);
    await write(phone, words);
  };
  const sent = () => phone.locator("#sent").innerText();
  const answer = async () => {
    await until(async () => !/читает/.test(await sent()), 8000);
    return sent();
  };

  const other = b.phone;
  await chat(other);

  if (part === "stars") await stars();
  else await talk();

  async function stars() {
    // Своё раньше чужих: в другой комнате написали позже всех, а выходит оно там первым.
    // Чужие из двух разных вечеров: с одного подряд не отправить
    const third = await screen();
    await chat(third.phone);
    const queue = Array.from({ length: 2 }, (_, i) => `очередь номер ${i}`);
    await send(queue[0]!);
    await answer();
    await write(third.phone, queue[1]!);
    await third.phone.locator("#sent.yes").waitFor();
    await Promise.all([third.phone, third.tv].map((page) => page.context().close()));
    await write(other, "своё: ставьте чайник");
    const order: string[] = [];
    await until(async () => {
      const now = await text(b.tv);
      if (/очередь|чайник/.test(now) && order.at(-1) !== now) order.push(now);
      return now.includes("чайник");
    }, 60_000);
    check("своё сообщение выходит раньше чужих из очереди", !!order[0]?.includes("чайник"), order);

    const owner = await enter();
    // Остальное убираем, чтобы не ждать очередь
    for (const words of queue) await owner.locator(".talk.air li", { hasText: words }).locator(".quiet").click();
    // Хозяин пишет сам и отмечает чужое
    await send("я тут главный", "Админ");
    await answer();
    await owner.locator("#word input").fill("Где встречаете Новый год?");
    await owner.locator("#word button").click();
    const mark = owner.locator(".talk.air li", { hasText: "Где встречаете" });
    await mark.waitFor();
    check(
      "сообщение хозяина само в избранное не идёт",
      (await mark.locator(".star").getAttribute("aria-pressed")) === "false",
    );
    await owner.locator(".talk.air li", { hasText: "чайник" }).locator(".star").click();
    check(
      "счётчик избранного",
      await until(async () => /★ 1 из 10/.test(await owner.locator(".talk .count").innerText()), 4000),
    );
    await owner.locator("section", { has: owner.locator("#sms") }).screenshot({ path: `${shots}/stars.png` });
    await owner.setViewportSize({ width: 360, height: 800 });
    await owner.locator("section", { has: owner.locator("#sms") }).screenshot({ path: `${shots}/stars-360.png` });
    await owner.setViewportSize({ width: 1100, height: 900 });
    const plate = () => b.tv.locator("#sms p .boss").count();
    check("самозванец без плашки", await until(async () => (await text(b.tv)).includes("главный"), 40_000));
    check("у гостя с подписью «Админ» плашки нет", (await plate()) === 0);
    check(
      "у хозяина плашка есть",
      (await until(async () => (await text(b.tv)).includes("встречаете"), 40_000)) && (await plate()) === 1,
    );
    await b.tv.waitForTimeout(1100);
    await b.tv.screenshot({ path: `${shots}/boss.png` });
  }

  /** Пишет и отправляет клавишей Enter. Пустое не уходит, а второй Enter подряд ничего не добавляет */
  async function enters(who: string, page: Page, words: string) {
    const [field, before] = [page.locator("#sms textarea"), letters.get(page) ?? 0];
    const sent = () => (letters.get(page) ?? 0) - before;
    await field.fill("  ");
    await field.press("Enter");
    await page.waitForTimeout(200);
    check(`${who}, Enter: пустое не уходит`, !sent() && (await page.locator("#sent").innerText()) === "");
    await field.fill(words);
    await field.press("Enter");
    await field.press("Enter");
    await page.waitForTimeout(150);
    check(`${who}, Enter: сообщение ушло один раз`, sent() === 1, sent());
  }

  async function talk() {
    check("пустое не отправить", await phone.locator("#sms button").isDisabled());
    await phone.locator("#sms textarea").pressSequentially("я".repeat(104), { delay: 0 });
    check("больше ста знаков не вписать", (await phone.locator("#sms output").innerText()) === "100 из 100");

    // Второй пульт того же вечера и пульт соседей: у обоих уже набрано
    const near = await open(`/remote#${a.room}`, 390, 844);
    await chat(near);
    for (const page of [near, other]) await page.locator("#sms textarea").fill("и я напишу");
    const closed = async (page: Page) =>
      (await page.locator("#sms button").isDisabled()) && (await page.locator(".radar").count()) === 1;

    await phone.locator("#sms [name=name]").fill("Лена, Тула");
    await enters("новый телефон", phone, "оливье <b>на балконе</b>, не ищи");
    check("видно, что модератор читает", /Модератор читает/.test(await sent()));
    check("сообщение принято", /принято/.test(await answer()), await sent());
    await phone.screenshot({ path: `${shots}/yes.png` });
    check("нейросеть модератора своя", asked[0]?.model === "small" && asked[0].name === "Лена, Тула", asked[0]);
    check("поле очистилось, подпись осталась", (await phone.locator("#sms textarea").inputValue()) === "");
    check("пауза: кнопка закрыта на обоих пультах вечера", (await closed(phone)) && (await closed(near)));
    await near.locator("#sms textarea").press("Enter");
    check(
      "пауза: Enter не отправляет, текст цел",
      !letters.get(near) && (await near.locator("#sms textarea").inputValue()) === "и я напишу",
    );
    check("пауза: у соседей кнопка открыта", await other.locator("#sms button").isEnabled());

    await enters("старый телефон", other, "молчи, модератор");
    check(
      "нейросеть упала: в эфир не вышло и это не отказ",
      (await until(async () => /мандаринами/.test(await other.locator("#sent").innerText()), 8000)) &&
        !/модерацию/.test(await other.locator("#sent").innerText()),
    );
    check("нейросеть упала: паузы нет, можно повторить", await other.locator("#sms button").isEnabled());

    check("на заставке чата нет", !(await shown(tv)));
    check(
      "вышло на обоих экранах",
      (await until(async () => (await text(tv)).includes("оливье"), 45_000)) &&
        (await until(async () => (await text(b.tv)).includes("оливье"))),
    );
    check(
      "разметка из сообщения не сработала",
      (await tv.locator("#sms p b").count()) === 1 && (await text(tv)).includes("bна балконе"),
    );
    await tv.waitForTimeout(1100);
    await tv.screenshot({ path: `${shots}/tv.png` });

    // Самое длинное, что можно прислать: подпись 20 знаков, сообщение 100
    await other.locator("#sms [name=name]").fill("Тётя Валя из Саратова");
    await write(
      other,
      "второе: верните форму для холодца до полуночи, я знаю, кто взял, и мандарины тоже верните, пожалуйста!!!",
    );
    await until(async () => /принято/.test(await other.locator("#sent").innerText()), 8000);
    const first = await text(tv);
    check(
      "первое не перебивают: оно висит, пока не дочитают",
      first.includes("оливье") && !(await tv.waitForTimeout(1500), await text(tv)).includes("второе"),
      first,
    );
    check("потом выходит второе", await until(async () => (await text(tv)).includes("второе"), 30_000));
    await tv.waitForTimeout(1100);
    await tv.screenshot({ path: `${shots}/two.png` });
    const at = await tv.evaluate(() => {
      const box = (q: string) => document.querySelector(q)!.getBoundingClientRect();
      const [cloud, icon, clock, kar] = [box("#sms p"), box("#sms svg"), box("#clock canvas"), box("#kar")];
      return { cloud, icon, clock, kar: innerHeight - (innerHeight - kar.bottom) - 110 };
    });
    check(
      "значок под часами, облако под значком, правый край общий",
      at.icon.top > at.clock.bottom - 20 &&
        at.cloud.top >= at.icon.bottom &&
        Math.abs(at.cloud.right - at.icon.right) < 2 &&
        at.cloud.right < 1280,
      at,
    );
    check("даже самое длинное не доходит до слов песни", at.cloud.bottom < at.kar && at.cloud.width < 330, at);

    // В студии чат идёт, в игре нет
    await other.locator(".dock [data-t=screen]").click();
    await other.locator("#screen [data-go=studio]").click();
    const mode = () => b.tv.locator("#tv").evaluate((e) => e.dataset.m);
    await until(async () => (await mode()) === "studio", 4000);
    check(
      "в студии облако есть",
      (await until(async () => !!(await text(b.tv)), 30_000)) && (await mode()) === "studio",
      await mode(),
    );
    await b.tv.waitForTimeout(1100);
    await b.tv.screenshot({ path: `${shots}/studio.png` });
    await other.locator(".dock [data-t=home]").click();
    await other.locator("#plays [data-air]").first().click();
    check(
      "началась игра: чата нет",
      (await until(async () => (await mode()) === "game", 4000)) &&
        (await until(async () => !(await shown(b.tv)), 2500)) &&
        !(await b.tv.waitForTimeout(12_000), await shown(b.tv)),
    );
    await b.tv.screenshot({ path: `${shots}/game.png` });
    await other.locator(".dock [data-t=screen]").click();
    await other.locator("#screen [data-go=clip]").click();
    await other.locator("#texts").click();

    // Отказы. Все из одного вечера, поэтому каждый следующий ждёт кнопку
    await send("бубубу, всё плохо");
    const since = Date.now();
    const no = await answer();
    check("отказ с причиной", /не прошло модерацию\s*Причина: .+недобро/.test(no), no);
    check(
      "отклонённый текст можно поправить",
      (await phone.locator("#sms textarea").inputValue()).startsWith("бубубу"),
    );
    check("пауза идёт и после отказа", (await closed(phone)) && (await closed(near)));
    await phone.screenshot({ path: `${shots}/no.png` });
    await near.locator("#sms button:enabled").waitFor({ timeout: 15_000 });
    const past = Date.now() - since;
    check("кнопка открылась через десять секунд", past > 9000 && past < 12_000, past);
    check("и круга на ней больше нет", (await near.locator(".radar").count()) === 0);
    const before = asked.length;
    await write(near, "Соси");
    await near.locator("#sent.no").waitFor();
    check(
      "«Соси»: модератор отвечает сам, без причин и без нейросети",
      (await near.locator("#sent").innerText()) === "Сам соси" && asked.length === before,
      await near.locator("#sent").innerText(),
    );
    check("и текст на месте", (await near.locator("#sms textarea").inputValue()) === "Соси");
    await near.screenshot({ path: `${shots}/retort.png` });
    await send("все на сайт salat.ru");
    check(
      "ссылка: отказ без нейросети",
      /Причина: .*ссылки/.test(await answer()) && asked.length === before,
      await sent(),
    );

    // Хозяин
    const owner = await enter();
    const row = owner.locator("#sms li", { hasText: "второе" });
    if (await row.isVisible({ timeout: 5000 }).catch(() => false)) await owner.locator("#sms").scrollIntoViewIfNeeded();
    await until(async () => (await owner.locator("#sms li").count()) >= 3, 6000);
    const seen = await owner.locator("#sms").innerText();
    check("хозяин видит и принятые, и отказы", /недобро/.test(seen) && seen.includes("ответили „сам соси“"), seen);
    await owner.locator("section", { has: owner.locator("#sms") }).screenshot({ path: `${shots}/admin.png` });
    await owner.locator("#sms li", { hasText: "второе" }).locator(".quiet").click();
    check("убрал: с экранов пропало сразу", await until(async () => !(await text(tv)).includes("второе"), 3000));
    await write(other, "третье: всем мандаринов!");
    const none = await fetch(`${base}/admin/sms`, { method: "POST", body: '{"on":false}', headers: { Origin: base } });
    check("без ключа чат не выключить", none.status === 401);

    // Гость
    await until(async () => !!(await text(tv)), 60_000);
    await tv.waitForTimeout(1200);
    const place = () =>
      tv
        .locator("#sms svg")
        .evaluate((e) => ({ left: e.getBoundingClientRect().left, seen: getComputedStyle(e).visibility }));
    const rest = await place();
    await phone.locator("#texting [data-a=sms]").click();
    for (const i of [1, 2, 3]) {
      await tv.waitForTimeout(120);
      await tv.screenshot({ path: `${shots}/leave-${i}.png` });
    }
    await tv.waitForTimeout(1200);
    const gone = await place();
    check("облако спряталось, значок уехал", gone.left > 1280 && gone.seen === "hidden" && !(await shown(tv)), {
      rest,
      gone,
    });
    check("и ничего не осталось", !(await text(tv)));
    await phone.locator(".dock [data-t=screen]").click();
    await phone.locator("#smsOn").scrollIntoViewIfNeeded();
    check(
      "на «Пульте» выключатель показывает то же",
      (await phone.locator("#smsOn").getAttribute("aria-pressed")) === "false",
    );
    await phone.screenshot({ path: `${shots}/pult.png` });
    await phone.locator("#smsOn").click();
    check("включили: выходит сразу", await until(() => shown(tv), 2500));
    await tv.waitForTimeout(1300);
    check("значок на своём месте", Math.abs((await place()).left - rest.left) < 2);
    await phone.locator("#smsOn").click();
    check("гость выключил чат у себя", await until(async () => !(await shown(tv)), 4000));
    check("у соседей он остался", await until(async () => shown(b.tv), 60_000));
    await owner.locator("#sms .turn button").click();
    check("хозяин выключил у всех", await until(async () => !(await text(b.tv)), 4000));
    await write(other, "а теперь можно?");
    check("и новых не берут", await until(async () => /отдыхает/.test(await other.locator("#sent").innerText()), 5000));
  }
} catch (e) {
  check(`упало: ${e instanceof Error ? e.message : String(e)}`, false);
} finally {
  await browser.close();
  server.kill();
  void model.stop(true);
  rmSync(data, { recursive: true, force: true });
}
console.log(failed ? `Не прошло: ${failed}` : "Всё прошло");
process.exit(failed ? 1 : 0);
