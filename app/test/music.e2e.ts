/** «Музыка» на пульте: поиск и ссылки в одном поле, чей заказ, «Сейчас», «Вернуть», место в списке.
 *  Запуск: bun run test music */
import { chromium, type Page } from "playwright-core";
import type { Asked, Listed, View } from "../shared.ts";
import { base, shots } from "./site.ts";

let failed = 0;
const check = (what: string, ok: boolean, more: unknown = "") => {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : more);
};
const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server", "--mute-audio"] });
const songs = (await (await fetch(`${base}/songs`)).json()) as Listed[];

/** Телевизор и телефоны к нему. fake: что дописать к ответу сервера, чтобы не качать ролики из сети */
async function evening() {
  const tv = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
  await tv.goto(`${base}/tv?new`);
  await tv.locator("#tiles .tile").first().waitFor({ state: "attached" });
  const room = await tv.evaluate(() => localStorage.getItem("room"));
  const open = async (size = { width: 390, height: 844 }, fake?: (v: View) => void) => {
    const more = { viewport: size, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
    const c = await browser.newContext(more);
    await c.addInitScript(() => localStorage.setItem("taught", "1"));
    const p = await c.newPage();
    p.setDefaultTimeout(6000);
    p.on("pageerror", (e) => check(e.message, false));
    if (fake)
      await p.routeWebSocket(/\/live/, (ws) => {
        ws.connectToServer().onMessage((m) => {
          const x = JSON.parse(String(m)) as View;
          if (x.type === "state") fake(x);
          ws.send(JSON.stringify(x));
        });
      });
    await p.goto(`${base}/remote#${room}`);
    await p.locator(".dock [data-t=music]").tap();
    await p.locator("#list .row").first().waitFor();
    if (await p.evaluate(() => scrollY)) check("открыли «Музыку» первый раз: страница с начала", false);
    return p;
  };
  /** Ссылка на ролик, который сейчас на экране: он у нас есть, качать из сети нечего */
  const link = async () => {
    const src = (await tv.locator("video").first().getAttribute("src"))!;
    return `https://youtu.be/${src.split("/").pop()!.split("?")[0]}`;
  };
  return { open, link };
}
const nap = (p: Page, ms = 500) => p.waitForTimeout(ms);
const top = (p: Page, at: string) =>
  p
    .locator(at)
    .first()
    .evaluate((e) => e.getBoundingClientRect().top);
const strip = async (p: Page) => ((await p.locator("#strip").isVisible()) ? p.locator("#strip span").innerText() : "");
const finding = (p: Page) => p.evaluate(() => document.body.classList.contains("finding"));
async function find(p: Page, text: string) {
  if (!(await finding(p))) await p.locator("#find").tap();
  await p.locator("#find").fill(text);
  await nap(p, 200);
}
/** Обрезаны ли надписи: не влезли или заняли больше трёх строк */
const cut = (p: Page, at: string) =>
  p.locator(at).evaluateAll((all) => all.map((e) => e.scrollWidth > e.clientWidth || e.clientHeight > 60));
/** Ищет песню по полному названию и нажимает на неё */
const row = (p: Page, s: Listed) => p.locator(`#list [data-id=${JSON.stringify(s.id)}]`);
async function order(p: Page, s: Listed) {
  await find(p, `${s.artist} ${s.title}`);
  await nap(p, 500); // касания сразу после открытия поля не считаются
  await row(p, s).locator("button").first().tap();
  await nap(p);
}

/** Поле, список под ним, фильтры, ссылки и место на странице. Окно низкое: остальное заняла клавиатура */
async function search() {
  const { open, link } = await evening();
  const p = await open();
  await p.locator(".dock [data-t=home]").tap();
  await p.locator("#start").tap();
  await p.locator(".dock [data-t=music]").tap();
  await nap(p, 900);
  const first = await top(p, "#list .row");
  check(`первая песня на первом экране (${first.toFixed(0)} из 772)`, first <= 772);
  await p.screenshot({ path: `${shots}/music.png` });
  const small = await p.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("#music button, #music input")]
      .filter((e) => e.offsetParent && e.id !== "bar" && !e.closest("#words:not([open]) :not(summary)"))
      .filter((e) => Math.min(e.offsetWidth, e.offsetHeight) < 44)
      .map((e) => `${e.id || e.textContent} ${e.offsetWidth}×${e.offsetHeight}`),
  );
  check("кнопки не меньше 44 точек", !small.length, small);

  await p.evaluate(() => scrollTo(0, 90));
  await p.locator("#find").tap();
  await p.setViewportSize({ width: 390, height: 508 });
  await nap(p);
  const under = async () => {
    const boxes = await p.locator("#list .row").evaluateAll((all) =>
      all.map((e) => {
        const { top, bottom } = e.getBoundingClientRect();
        return [top, bottom] as const;
      }),
    );
    return boxes.filter(([a, b]) => a >= 64 && b <= 508).length;
  };
  check("поиск: поле у верхнего края", (await top(p, "#find")) < 16, await top(p, "#find"));
  const shown = await Promise.all(
    [".sheet", ".dock", "#lists", "#tune", "#words"].map((x) => p.locator(x).isVisible()),
  );
  check("поиск: плеер, вкладки, настроение и слова спрятаны", !shown.includes(true), shown);
  const free = await under();
  check(`поиск: над клавиатурой видно строк: ${free}`, free >= 5);
  await p.screenshot({ path: `${shots}/music-find.png` });
  const chip = p.locator("#sift button", { hasText: "Новогоднее" });
  await chip.tap();
  await nap(p);
  const mood = songs.filter((s) => s.moods.includes("настр:новогоднее")).map((s) => s.id);
  const seen = await p.locator("#list .row").evaluateAll((all) => all.map((e) => (e as HTMLElement).dataset.id!));
  check("фильтр оставляет только своё настроение", seen.length > 4 && seen.every((id) => mood.includes(id)));
  check(
    "автоподбор он не трогает",
    (await p.locator("#tune small").textContent()) === "Подбираем сами: всего понемногу",
  );
  await chip.tap();
  const some = songs.find((s) => /^[а-яё]{5,}$/i.test(s.artist))!;
  await find(p, some.artist.slice(0, 4));
  const names = await p.locator("#list .row").allInnerTexts();
  check("буквы оставляют нужные песни", names.length > 0 && names.length < 60 && names.join().includes(some.artist));
  check("поле не уехало", (await top(p, "#find")) < 16 && (await under()) >= Math.min(5, names.length));
  for (const [text, artist] of [
    ["абба", "ABBA"],
    ["ruki vverh", "Руки Вверх"],
    ["fuf", "Ага"],
  ] as const) {
    if (!songs.some((s) => s.artist.toLowerCase().startsWith(artist.toLowerCase()))) continue;
    await find(p, text);
    const got = await p.locator("#list .row").first().innerText();
    check(`«${text}» находит ${artist}`, got.toLowerCase().includes(artist.toLowerCase()), got);
  }
  await p.locator("#clear").tap();
  check(
    "свой крестик стирает, а поиск открыт",
    (await p.locator("#find").inputValue()) === "" && (await finding(p)) && !(await p.locator("#clear").isVisible()),
  );
  await find(p, "зщшуцкен зщшг");
  check("ничего нет: зовём вставить ссылку", (await p.locator("#tip").innerText()).startsWith("Такой песни пока нет"));
  await p.locator("#find").press("Enter");
  check(
    "Ввод прячет клавиатуру",
    (await finding(p)) && (await p.evaluate(() => document.activeElement?.id)) !== "find",
  );
  await p.setViewportSize({ width: 390, height: 844 });
  await p.locator("#out").tap();
  await nap(p, 300);
  check("вышли: страница на прежнем месте", !(await finding(p)) && (await p.evaluate(() => scrollY)) === 90);
  check("и поле пустое", (await p.locator("#find").inputValue()) === "");

  // Ссылки
  await find(p, "https://example.com/video");
  check(
    "чужой адрес: сразу говорим, какие площадки подходят",
    (await p.locator("#link").innerText()).includes("Rutube") && !(await p.locator("#link button").isVisible()),
  );
  check("списка под карточкой нет", !(await p.locator("#list .row").count()));
  await find(p, `Послушай ${await link()}`);
  check("ссылка: вместо списка карточка", (await p.locator("#link b").innerText()) === "Клип с YouTube");
  await p.screenshot({ path: `${shots}/music-link.png` });
  await p.locator("#find").press("Enter");
  await nap(p, 700);
  check(
    "Ввод добавляет, и открывается очередь",
    !(await finding(p)) && (await p.locator("#lists [data-l=up][aria-selected=true]").count()) === 1,
  );
  check("а этот ролик и так играет", (await strip(p)).endsWith("уже играет"), await strip(p));

  // Место в списке
  await p.locator("#lists [data-l=all]").tap();
  await nap(p, 900);
  check("открыли «Все песни»: список сразу перед глазами", (await top(p, "#lists")) < 2);
  await p.evaluate(() => scrollTo(0, 7000));
  await nap(p, 300);
  check("вкладки списка закреплены сверху", (await top(p, "#lists")) < 2);
  const letters = await p
    .locator("#list h3")
    .evaluateAll((all) => all.filter((e) => Math.abs(e.getBoundingClientRect().top - 60) < 2).length);
  check("буква прилипла под ними", letters === 1, letters);
  await p.screenshot({ path: `${shots}/music-all.png` });
  await p.locator(".dock [data-t=screen]").tap();
  await nap(p, 700); // там плавно едет страница к подсказке
  await p.locator(".dock [data-t=music]").tap();
  const place = () => p.evaluate(() => scrollY);
  check("ушли на «Пульт» и вернулись: список там же", (await place()) === 7000, await place());
  await p.locator("#lists [data-l=up]").tap();
  await p.locator("#lists [data-l=all]").tap();
  check("заглянули в «Очередь»: тоже там же", (await place()) === 7000, await place());

  // Слабый телефон: список уже весь, все строки созданы
  await p.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += 1200) {
      scrollTo(0, y);
      await new Promise((ok) => setTimeout(ok, 30));
    }
  });
  const slow = await p.context().newCDPSession(p);
  await slow.send("Emulation.setCPUThrottlingRate", { rate: 6 });
  await p.evaluate(() => document.querySelector<HTMLElement>("#find")!.focus());
  const took = await p.evaluate(async () => {
    const field = document.querySelector<HTMLInputElement>("#find")!;
    const got: number[] = [];
    for (const text of ["а", "", "а", "", "о", "", "e"]) {
      await new Promise((ok) => setTimeout(ok, 80));
      const from = performance.now();
      field.value = text;
      field.dispatchEvent(new Event("input"));
      void document.body.offsetHeight;
      got.push(Math.round(performance.now() - from));
    }
    return got;
  });
  await slow.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  const middle = took.toSorted((a, b) => a - b)[3]!;
  check(`буква в поиске при шестикратном замедлении, мс: ${took.join(", ")}`, middle < 100);
  await p.locator("#out").tap();
  // Слова
  await p.evaluate(() => scrollTo(0, 0));
  await p.locator("#words summary").tap();
  const shift = p.locator("#moved");
  if (await shift.isVisible()) {
    await p.locator("#moved button", { hasText: "спешат" }).tap();
    await nap(p, 300);
    check("«Слова спешат»: показываем их позже", (await shift.locator("p").innerText()) === "0,2\u00a0с позже");
    await p.locator("#moved button", { hasText: "отстают" }).tap();
    await p.locator("#moved button", { hasText: "отстают" }).tap();
    await nap(p, 300);
    check("«Слова отстают»: раньше", (await shift.locator("p").innerText()) === "0,2\u00a0с раньше");
  } else
    check(
      "у первой песни слов нет, и сдвига нет",
      (await p.locator("#words small").first().innerText()).includes("нет"),
    );
  await p.locator("#words [data-a=kar]").tap();
  await nap(p, 300);
  check("слова выключены: двигать нечего", !(await shift.isVisible()));
}

/** Одна песня на двух телефонах: чей заказ, кто может отменить, «Сейчас» и «Вернуть» */
async function orders() {
  const { open } = await evening();
  const [a, b] = [await open(), await open()];
  await a.locator(".dock [data-t=home]").tap();
  await a.locator("#start").tap();
  await a.locator(".dock [data-t=music]").tap();
  await nap(a, 900);
  const up = (p: Page) => p.locator("#list .row.q").evaluateAll((all) => all.map((e) => (e as HTMLElement).dataset.id));
  const near = await a.locator("#list .row").evaluateAll((all) => all.map((e) => (e as HTMLElement).dataset.id));
  const [one, two, three, four] = songs.filter((s) => s.artist && !near.includes(s.id)) as [
    Listed,
    Listed,
    Listed,
    Listed,
  ];
  await order(a, one);
  await order(b, two);
  await order(a, three);
  const note = (p: Page, s: Listed) => row(p, s).locator("small").innerText();
  check(
    "свой заказ: через сколько сыграет",
    (await note(a, three)) === "Вы заказали, сыграет через 2 песни",
    await note(a, three),
  );
  check("полоска говорит, какая по счёту", (await strip(a)) === `«${three.title}» третья в очереди`, await strip(a));
  check("«Сейчас» только в полоске", (await a.locator("#strip button").innerText()) === "Сейчас");
  await a.screenshot({ path: `${shots}/music-order.png` });
  await order(b, three);
  check("чужой заказ виден", (await note(b, three)) === "Уже в очереди, через 2 песни", await note(b, three));
  check("нажатие его не отменяет, а показывает место", (await strip(b)).endsWith("третья в очереди"), await strip(b));
  await b.screenshot({ path: `${shots}/music-theirs.png` });
  await nap(a, 300);
  await row(a, three).locator("button").first().tap();
  await nap(a);
  check("второе нажатие отменяет свой заказ", !(await row(a, three).evaluate((e) => e.classList.contains("q"))));
  check("и предлагает вернуть", (await a.locator("#strip button").innerText()) === "Вернуть");
  await a.locator("#strip button").tap();
  await nap(a);
  check("вернули: заказ снова мой", (await note(a, three)).startsWith("Вы заказали"), await note(a, three));
  const twice = a.locator("#list .row").first().locator("button").first();
  await find(a, `${four.artist} ${four.title}`);
  await nap(a, 500);
  await twice.tap();
  await nap(a, 200);
  await twice.tap();
  await nap(a);
  check("быстрое двойное нажатие это один заказ", (await note(a, four)).startsWith("Вы заказали"), await note(a, four));

  for (const p of [a, b]) await p.locator("#out").tap();
  await b.locator("#lists [data-l=up]").tap();
  await nap(b, 900);
  const all = [one, two, three, four].map((s) => s.id);
  check("на вкладке число заказов", (await b.locator("#lists [data-l=up]").innerText()) === "Очередь · 4");
  check("заказы по порядку", (await up(b)).join() === all.join(), await up(b));
  check(
    "заголовки: «Заказали» и «Дальше сами»",
    (await b.locator("#list h3").allInnerTexts()).join() === "Заказали,Дальше сами",
  );
  await b.screenshot({ path: `${shots}/music-queue.png` });
  await row(b, one).locator(".side").tap();
  await nap(b);
  check("крестик снимает и чужой заказ", (await up(b)).join() === all.slice(1).join());
  await b.locator("#strip button").tap();
  await nap(b, 800);
  check("«Вернуть» ставит на прежнее место", (await up(b)).join() === all.join(), await up(b));
  check("и прежнему хозяину", (await row(a, one).getAttribute("class"))!.includes("mine"));

  await row(b, three).locator("button").first().tap();
  await nap(b, 200);
  check("нажатие на название в очереди ничего не отменяет", (await strip(b)).endsWith("третья в очереди"));
  await b.locator("#strip button").tap();
  await nap(b, 900);
  check("«Сейчас» включает её сразу", (await b.locator("#where").textContent()) === three.title);
  check("остальные заказы на месте", (await up(b)).join() === [one, two, four].map((s) => s.id).join(), await up(b));

  // «Назад»: прерванная песня первая, заказы целы
  await b.locator("#music [data-a=prev]").tap();
  await nap(b, 900);
  const kept = [three, one, two, four].map((s) => s.id).join();
  check("«Назад» не сбрасывает заказы", (await up(b)).join() === kept, await up(b));
  check("и свои остаются своими", (await row(a, one).getAttribute("class"))!.includes("mine"));
  await b.locator("#music [data-a=next]").tap();
  await nap(b, 900);
  check("«Дальше» возвращает прерванную", (await b.locator("#where").textContent()) === three.title);

  // Сердечко
  const like = b.locator("#list .row:not(.on):not(.q)").nth(3);
  const id = (await like.getAttribute("data-id"))!;
  await like.locator(".heart").tap();
  await nap(b, 800);
  check("сердечко: «сыграет пораньше»", (await strip(b)).endsWith("сыграет пораньше"), await strip(b));
  check(
    "и песня первая за заказами",
    (await b.locator("#list .row:not(.on):not(.q)").first().getAttribute("data-id")) === id,
  );

  // Палец на песне, а в этот миг заказал другой телефон
  const press = a.locator("#list .row:not(.on):not(.q)").nth(2);
  const mine = (await press.getAttribute("data-id"))!;
  await press.evaluate((e) => e.scrollIntoView({ block: "center" }));
  await nap(a, 200);
  const box = (await press.boundingBox())!;
  const hand = await a.context().newCDPSession(a);
  const at = [{ x: box.x + 120, y: box.y + 28 }];
  await hand.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at });
  await b.locator("#list .row:not(.on):not(.q) .heart").nth(5).tap();
  await nap(a, 200);
  await hand.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await nap(a);
  check("нажатие при чужом нажатии не теряется", (await up(a)).includes(mine));
}

/** Клип по ссылке глазами того, кто его добавил, и соседа. Качать из сети нечего: ответ сервера дописываем сами */
async function clips() {
  const { open, link } = await evening();
  const wait: Asked = { id: "link:1", artist: "", title: "Клип с YouTube", state: "wait", note: "Скачиваю" };
  let mine: Asked[] = [{ ...wait, mine: true }];
  const own = await open(undefined, (v) => (v.asked = [...(v.asked ?? []), ...mine]));
  const other = await open(undefined, (v) => (v.asked = [...(v.asked ?? []), wait]));
  const clip = (p: Page) => p.locator("#list .clip");
  check(
    "клип качается: название и шаг",
    (await clip(own).innerText()) === "Клип с YouTube\nСкачиваю",
    await clip(own).innerText(),
  );
  check("крестик у того, кто добавил", (await clip(own).locator(".side").count()) === 1);
  check("у соседа крестика нет", !(await clip(other).locator(".side").count()));
  await own.screenshot({ path: `${shots}/music-clip.png` });
  mine = [{ ...wait, mine: true, state: "fail", note: "Ролик закрыт" }];
  await other.locator("#list .heart").nth(4).tap(); // повод серверу прислать новое состояние
  await nap(own);
  check("не вышло: говорим автору", (await strip(own)) === "Клип не добавился. Ролик закрыт", await strip(own));
  mine = [{ ...wait, mine: true, title: "Наш выпускной", state: "ready" }];
  await other.locator("#list .heart").nth(5).tap();
  await nap(own);
  check("готов: говорим автору", (await strip(own)).startsWith("«Наш выпускной» готов"), await strip(own));
  check("соседу ничего", (await strip(other)).endsWith("пораньше"), await strip(other));

  // То же с настоящим сервером, без подмены ответа
  const [guest, near] = [await open(), await open()];
  const send = async (link: string) => {
    await find(guest, link);
    await guest.locator("#find").press("Enter");
    await nap(guest, 700);
  };
  await send("https://www.youtube.com/@abba");
  check("канал: причина на полоске", (await strip(guest)).includes("Это канал или плейлист"), await strip(guest));
  check("и строкой в очереди, целиком", (await cut(guest, "#list .clip.fail small")).join() === "false");
  check("сосед отказа не видит", !(await near.locator("#list .clip.fail").count()) && !(await strip(near)));
  await guest.screenshot({ path: `${shots}/music-refused.png` });
  await guest.locator("#list .clip.fail .side").tap();
  await nap(guest);
  check("прочитали и убрали", !(await guest.locator("#list .clip.fail").count()) && !(await strip(guest)));

  // Ролик, который у нас уже есть. Включаем эфир, запоминаем клип и уходим с него
  await guest.locator(".dock [data-t=home]").tap();
  await guest.locator("#start").tap();
  await guest.locator(".dock [data-t=music]").tap();
  await nap(guest, 900);
  const title = await guest.locator("#where").innerText();
  const ours = await link();
  await guest.locator("[data-a=next]").first().tap();
  await nap(guest, 900);
  await send(ours);
  check("наш ролик: сразу следующий", (await strip(guest)) === `«${title}» следующая`, await strip(guest));
  const first = guest.locator("#list .row.q").first();
  check("и это свой заказ", (await first.innerText()).includes("Ваш заказ"), await first.innerText());
  await first.locator(".side").tap();
  await nap(guest);
  await send(ours);
  check(
    "убрали и прислали снова: опять в очереди",
    (await strip(guest)) === `«${title}» следующая`,
    await strip(guest),
  );

  // Узкий телефон
  await guest.setViewportSize({ width: 320, height: 640 });
  const pair = songs.filter((s) => s.title !== title).slice(0, 2);
  for (const s of pair) await order(guest, s);
  const told = await row(guest, pair[1]!).locator("small").innerText();
  check(
    "320: видно, через сколько сыграет",
    told.endsWith("через 2 песни") && !(await cut(guest, "#list .q small")).includes(true),
    told,
  );
  await guest.screenshot({ path: `${shots}/music-narrow.png` });
  await guest.locator("#out").tap();
  const lines = await guest
    .locator("#lists button")
    .evaluateAll((all) => all.map((e) => [e.textContent, e.clientHeight, e.scrollWidth - e.clientWidth]));
  check("320: вкладки в одну строку", !lines.some(([, h, over]) => Number(h) > 48 || Number(over) > 0), lines);
}
const done = await Promise.allSettled([search(), orders(), clips()]);
for (const x of done) if (x.status === "rejected") check(String(x.reason).split("\n").slice(0, 4).join(" "), false);
await browser.close();
process.exit(failed ? 1 : 0);
