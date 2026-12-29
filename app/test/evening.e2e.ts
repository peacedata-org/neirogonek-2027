/** Вечер не начинается заново: дома сам, по коду, по телефону, который его помнит. А новый начинают с пульта, и прошлый
 *  можно вернуть.
 *  Запуск: bun run test evening */
import { chromium, type Page } from "playwright-core";
import type { Entry, FromServer, View } from "../shared.ts";
import { base, shots } from "./site.ts";

let failed = 0;
const check = (what: string, ok: boolean) => {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what);
};
const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server", "--mute-audio"] });
/** Ждёт, пока сбудется. Нет: false. Страница посреди перезагрузки ответить не может, это ещё не «нет» */
async function until(what: () => Promise<boolean>, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(50))
    if (await what().catch(() => false)) return true;
  return false;
}
/** То же, но дальше без этого нельзя */
async function must(name: string, what: () => Promise<boolean>) {
  if (!(await until(what))) throw new Error(`Не дождались: ${name}`);
}
/** Что сервер сказал странице. views: каждое состояние, last: последнее слово о месте песни. at: когда мы его услышали */
type Heard = { views: { at: number; view: View }[]; last: { at: number; n: number; pos: number } };
const heard = new Map<Page, Heard>();
const blank = async (width = 1280, height = 720) => {
  const page = await (await browser.newContext({ viewport: { width, height } })).newPage();
  page.on("pageerror", (e) => check(e.message, false));
  const words: Heard = { views: [], last: { at: 0, n: 0, pos: 0 } };
  heard.set(page, words);
  page.on("websocket", (ws) =>
    ws.on("framereceived", ({ payload }) => {
      const m = JSON.parse(String(payload)) as FromServer;
      if (m.type !== "state" && m.type !== "progress") return;
      const at = Date.now();
      words.last = { at, n: m.n, pos: m.pos };
      if (m.type === "state") words.views.push({ at, view: m });
    }),
  );
  return page;
};
const view = (p: Page) => heard.get(p)!.views.at(-1)?.view;
const room = (p: Page) => p.evaluate(() => localStorage.getItem("room"));
/** Код вечера рисует только ответ сервера: раньше него нажатие пропадёт */
const drawn = async (p: Page) => !!(await room(p)) && (await p.locator("#hello .qr svg").count()) > 0;
/** Экран со своим новым вечером */
const screen = async (url: string) => {
  const page = await blank();
  await page.goto(base + url);
  await must(`код вечера на ${url}`, () => drawn(page));
  return page;
};
/** Вечер на экране идёт. В разметке студия ещё спит, поэтому страница посреди перезагрузки сюда не попадёт */
const goes = async (p: Page) => (await p.locator("#tv:not(.idle)").count()) === 1;
const phoneAt = async (id: string | null) => {
  const page = await blank(390, 780);
  await page.addInitScript(() => void (location.protocol === "http:" && localStorage.setItem("taught", "1")));
  await page.goto(`${base}/remote#${id}`);
  // Первое состояние само открывает вкладку: нажатие раньше него пропало бы. Заслонку пульт убирает вместе с ним
  await must("пульт узнал вечер", async () => !!view(page) && (await page.locator("#off[hidden]").count()) === 1);
  return page;
};

/** Прошлый вечер находят дома, по коду и по телефону */
async function kept() {
  const first = await screen("/tv?new");
  const evening = await room(first);
  await first.keyboard.press("Enter");
  await must("первый вечер начался", () => goes(first));
  const phone = await phoneAt(evening);
  await phone.locator(".dock [data-t=more]").click();
  await phone.locator("#evening summary").click();
  const digits = async () => (await phone.locator("#code").innerText()).replace(/\D/g, "");
  await until(async () => (await digits()).length === 6);
  const code = await digits();
  const pin = await phone.locator("#pin").innerText();
  check("и пароль из четырёх", /^\d{4}$/.test(pin));
  check(`на пульте виден код (${code.length} цифр)`, code.length === 6);
  await phone.locator("#evening").scrollIntoViewIfNeeded();
  await phone.screenshot({ path: `${shots}/evening-code.png` });

  // Страница сама спрашивает, нет ли дома прошлого вечера: ответ должен успеть прийти, и в нём пусто
  let offered: unknown = "не спросила";
  const other = await blank();
  await other.route("**/evening", async (r) => {
    const response = await r.fetch();
    if (r.request().method() === "GET") offered = ((await response.json()) as Entry).room;
    await r.fulfill({ response });
  });
  await other.goto(`${base}/pc`);
  await must("код вечера на /pc", async () => offered !== "не спросила" && (await drawn(other)));
  check("экран занят: второму свой вечер", offered === null && (await room(other)) !== evening);
  for (const d of `${code}${pin === "0000" ? "1111" : "0000"}`) await other.keyboard.press(d);
  let grumble = "";
  await until(async () => !!(grumble = await other.locator("#refusal").innerText()));
  check(`неверный пароль: ${grumble}`, /^(Мимо|Не тот пароль)/.test(grumble));
  await other.screenshot({ path: `${shots}/evening-miss.png` });
  for (const d of code + pin.slice(0, 2)) await other.keyboard.press(d);
  await other.screenshot({ path: `${shots}/evening-type.png` });
  await first.context().close();
  // Последние две цифры стрелками: на пульте телевизора цифр может не быть
  for (const d of pin.slice(2)) {
    const to = "1234567890".indexOf(d);
    const at = () =>
      other.evaluate(() => [...document.querySelectorAll("#keys button")].findIndex((x) => x.className === "on"));
    for (let i = 0; i < 9 && (await at()) !== to; i++) {
      const from = await at();
      const down = Math.floor(to / 6) - Math.floor(from / 6);
      await other.keyboard.press(down ? (down > 0 ? "ArrowDown" : "ArrowUp") : to > from ? "ArrowRight" : "ArrowLeft");
    }
    await other.keyboard.press("Enter");
  }
  /** Номер вечера страница запоминает раньше, чем открывает его: ждём, пока вечер пойдёт */
  const inside = (p: Page) => until(async () => (await room(p)) === evening && (await goes(p)));
  check("по коду открылся прошлый вечер", await inside(other));
  await other.context().close();
  // Телевизор спрашивает о прошлом вечере один раз, при загрузке: сервер уже должен знать, что экран закрыли
  await must("сервер заметил, что экран закрыли", async () => {
    const free = (await (await fetch(`${base}/evening`)).json()) as Entry;
    return free.room === evening;
  });

  const back = await blank();
  await back.goto(`${base}/tv`);
  check("дома новый браузер сам вернулся в вечер", await inside(back));

  const fresh = await screen("/tv?new");
  const link = `${base}/remote#${await room(fresh)}`;
  await phone.goto("about:blank");
  await phone.goto(link);
  await phone.locator("#resume").waitFor({ timeout: 8000 });
  await phone.screenshot({ path: `${shots}/evening-resume.png` });
  await phone.locator("#resume button").first().click();
  check("телефон привёл новый экран в прошлый вечер", await inside(fresh));
  const own = () => phone.evaluate(() => localStorage.getItem("remote"));
  check("и сам вернулся туда же", await until(async () => (await own()) === evening));

  const lost = await (await browser.newContext({ viewport: { width: 390, height: 780 } })).newPage();
  let entered: string | null = null;
  // Ответ читаем по дороге: после него страница перезагрузится
  await lost.route("**/evening", async (r) => {
    const response = await r.fetch();
    if (r.request().method() === "POST" && response.ok()) entered = ((await response.json()) as Entry).room;
    await r.fulfill({ response });
  });
  await lost.goto(`${base}/remote`);
  await lost.locator("#off input").first().fill(code);
  await lost.locator("#off input").last().fill(pin);
  await lost.screenshot({ path: `${shots}/evening-enter.png` });
  await lost.locator("#off form button").click();
  // Посреди перезагрузки #off в документе ещё нет, и это не «вошёл»: hidden пульт ставит, когда открылся
  check(
    "телефон без комнаты вошёл по коду",
    await until(async () => entered === evening && (await lost.locator("#off[hidden]").count()) === 1),
  );
  // Клипы там больше не нужны, а соседнему сценарию мешали бы
  await Promise.all([back, fresh].map((p) => p.context().close()));
}

/** Сюда перематываем песню: «с того же места» не спутать с «с начала», и ждать, пока она сама уйдёт вперёд, незачем */
const FAR = 30;
/** На столько секунд место песни у сервера и на экране расходится и без беды: APART в server/rooms.ts */
const APART = 1.5;
/** Новый вечер на том же месте: страница телевизора та же, иначе браузер не дал бы звук */
async function renewed() {
  const tv = await screen("/tv?new");
  const id = await room(tv);
  const [mum, son] = await Promise.all([phoneAt(id), phoneAt(id)]);
  await tv.keyboard.press("Enter");
  const plays = (from: number) =>
    tv.waitForFunction(
      (from) => {
        const v = document.querySelector("video")!;
        if (document.querySelector("#tv.idle, #tv.opener, #ident.on") || v.paused || v.seeking) return false;
        return v.readyState > 2 && v.currentTime > from;
      },
      from,
      { timeout: 60_000 },
    );
  const now = () =>
    tv.evaluate(() => {
      const v = document.querySelector("video")!;
      return { at: v.currentTime, still: v.paused, same: "stay" in window };
    });
  // Форма «Особого момента» закрыта, заполняем её, не открывая
  const names = (at: Page, to: string) =>
    at.evaluate((to) => {
      for (const e of document.querySelectorAll<HTMLInputElement>("#moment [name=to], #moment [name=from]")) {
        e.value = to;
        e.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }, to);
  const nameAt = (at: Page) => at.locator("#moment [name=to]").inputValue();
  /** Слова сохранились: сервер вернул их телефону */
  const saved = (at: Page, to: string) =>
    must(`сохранилось «${to}»`, async () => {
      const mine = view(at)?.parts?.moment as { draft: { to: string } | null } | undefined;
      return mine?.draft?.to === to;
    });
  await names(son, "Оля");
  await plays(0);
  const bar = son.locator("#bar");
  await must("длина песни пришла", () => bar.evaluate((e) => Number((e as HTMLInputElement).max) > 60));
  await bar.evaluate((e, far) => {
    (e as HTMLInputElement).value = String(far);
    for (const type of ["input", "change"]) e.dispatchEvent(new Event(type, { bubbles: true }));
  }, FAR);
  await must("сервер перемотал", async () => heard.get(mum)!.last.pos >= FAR);
  await plays(FAR);
  await saved(son, "Оля");
  await tv.evaluate(() => void Object.assign(window, { stay: true }));
  await son.locator(".dock [data-t=more]").click();
  await son.locator("#renew").click();
  await son.locator(".sure[open] .no").click();
  check("отменили: песня идёт", !(await now()).still);
  await son.locator("#renew").scrollIntoViewIfNeeded();
  await son.screenshot({ path: `${shots}/evening-renew.png` });
  await son.locator("#renew").click();
  await son.screenshot({ path: `${shots}/evening-sure.png` });
  const where = () => mum.locator("#where").textContent();
  const song = await where();
  // Мама дописывает «Особый момент», а вечер сбрасывают раньше, чем её слова сохранились
  await names(mum, "Маша");
  const before = heard.get(mum)!.last;
  await son.locator(".sure[open] .yes").click();
  await tv.locator("#tv.idle").waitFor({ timeout: 8000 });
  const reset = Date.now();
  const starts = (p: Page) => until(() => p.locator("#start").isVisible());
  check("кто нажал, видит «Поехали»", await starts(son));
  await mum.locator(".dock [data-t=home]").click();
  check("и второй телефон тоже", await starts(mum));
  // Здесь ждём не зря: слова сохраняются через полсекунды после ввода, а песня стихает 0,7 с. За это время
  // не должно случиться лишнего
  await Bun.sleep(Math.max(0, reset + 1200 - Date.now()));
  check("недописанный «Особый момент» в новый вечер не попал", (await nameAt(mum)) + (await nameAt(son)) === "");
  const clean = await now();
  check("песня остановилась, страница телевизора та же", clean.still && clean.same);
  check("комната та же", (await room(tv)) === id);
  await tv.screenshot({ path: `${shots}/evening-clean.png` });

  await mum.locator(".dock [data-t=more]").click();
  const label = () => mum.locator("#renew b").innerText();
  await until(async () => (await label()) === "Вернуть прошлый вечер");
  const offer = await label();
  check(`на втором телефоне: ${offer}`, offer === "Вернуть прошлый вечер");
  await mum.locator("#renew").click();
  // Сын в новом вечере вписал другие имена, открыл вопрос и держит «Начать», а мама тем временем возвращает прошлый
  await names(son, "Катя");
  await saved(son, "Катя");
  await son.locator(".dock [data-t=more]").click();
  await son.locator("#renew").click();
  await son.locator("#moment .hold").dispatchEvent("pointerdown");
  const held = Date.now();
  await mum.locator(".sure[open] .yes").click();
  await tv.locator("#tv:not(.idle)").waitFor({ timeout: 8000 });
  check("вернули: ни кино, ни заставки", !(await tv.locator("#tv.opener, #ident.on").count()));
  // Сверяем со словами сервера. Место перед сбросом он назвал телефону, до самого сброса песня ещё шла
  const told = () => heard.get(tv)!.views.find((x) => x.at >= held && x.view.on);
  await must("сервер назвал место песни", async () => !!told());
  const back = told()!;
  const from = back.view.pos;
  const right = from > before.pos - APART && from < before.pos + (reset - before.at) / 1000 + APART;
  // И экран пошёл оттуда же. Место смотрим, как только клип заиграл: песня с начала дошла бы сюда и сама
  await plays(0);
  const again = await now();
  const went = (Date.now() - back.at) / 1000;
  // Телевизор узнаёт о возврате раньше, чем второй телефон рисует песню: телефон ждём отдельно
  const named = await until(async () => !!song && (await where()) === song);
  check(
    `та же песня с того же места: сервер ${before.pos.toFixed(1)} и ${from.toFixed(1)}, экран ${again.at.toFixed(1)}, на телефоне ${named ? "она же" : "другая"}`,
    right && named && again.at > from - APART && again.at < from + went + APART && again.same,
  );
  check(
    "вопрос о другом вечере на телефоне закрылся сам",
    await until(async () => !(await son.locator(".sure").count())),
  );
  // «Начать» срабатывает через полторы секунды удержания. Ждём дольше: за это время момент не должен начаться
  await Bun.sleep(Math.max(0, held + 2000 - Date.now()));
  check(
    "его слова вернулись, а «Особый момент» сам не начался",
    (await nameAt(son)) === "Оля" && !(await son.locator("body.vowing").count()),
  );
  await mum.locator(".dock [data-t=more]").click();
  check("снова можно начать новый", await until(async () => (await label()) === "Начать новый вечер"));
}

// Вечера разные и друг друга не видят: домой предлагают только тот, чей экран закрыт. Поэтому идут разом
await Promise.all(
  [kept, renewed].map((job) =>
    job().catch((e) => check(e instanceof Error ? e.message.split("\n")[0]! : "сбой", false)),
  ),
);
await browser.close();
process.exit(failed ? 1 : 0);
