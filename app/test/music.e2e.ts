/** «Музыка» на пульте: поиск и ссылки в одном поле, чей заказ, «Сейчас», «Вернуть», место в списке.
 *  Запуск: bun run test music */
import { chromium, type Locator, type Page } from "playwright-core";
import type { Asked, FromServer, Listed, View } from "../shared.ts";
import { firefox, found } from "./firefox.ts";
import { methods, old } from "./old.ts";
import { base, shots } from "./site.ts";

let failed = 0;
const check = (what: string, ok: boolean, more: unknown = "") => {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : more);
};
const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server", "--mute-audio"] });
const songs = (await (await fetch(`${base}/songs`)).json()) as Listed[];

/** Команды, которые телефон отправил */
const sent = new WeakMap<Page, string[]>();

/** Комнат много, а адрес у всех один: упёрлись в предел запросов, и дальше проверки ломались бы непонятно почему.
 *  У отчётов страницы (/beat) предел свой, на экран он не влияет */
const strict = (p: Page) =>
  p.on("response", (r) => {
    if (r.status() === 429 && !r.url().endsWith("/beat"))
      check("сервер отказал: слишком много запросов", false, r.url());
  });

/** Телевизор и телефоны к нему. Новых методов нет ни у одного телефона, aged: он не знает и новых стилей.
 *  fake: что дописать к ответу сервера, чтобы не качать ролики из сети */
async function evening() {
  const tv = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
  strict(tv);
  await tv.goto(`${base}/tv?new`);
  await tv.locator("#tiles .tile").first().waitFor({ state: "attached" });
  const room = await tv.evaluate(() => localStorage.getItem("room"));
  const open = async (size = { width: 390, height: 844 }, fake?: (v: View) => void, aged = false) => {
    const more = { viewport: size, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
    const c = await browser.newContext(more);
    await c.addInitScript(() => localStorage.setItem("taught", "1"));
    await (aged ? old(c) : c.addInitScript(methods));
    const p = await c.newPage();
    const did: string[] = [];
    sent.set(p, did);
    p.on("websocket", (ws) =>
      ws.on("framesent", ({ payload }) => {
        const { do: x } = JSON.parse(String(payload)) as { do?: { a: string } };
        if (x) did.push(x.a);
      }),
    );
    p.setDefaultTimeout(6000);
    p.on("pageerror", (e) => check(e.message, false));
    strict(p);
    if (fake)
      await p.routeWebSocket(/\/live/, (ws) => {
        ws.connectToServer().onMessage((m) => {
          const x = JSON.parse(String(m)) as FromServer;
          // Длину и место песни сервер шлёт и отдельно, в progress: без подмены там он тут же вернул бы настоящие
          if (x.type === "state" || x.type === "progress") fake(x as View);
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
  return { open, link, room };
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

/** Скрытую песню сами не показываем, а по поиску она находится и заказывается */
async function quiet() {
  const near = (s: Listed) => songs.find((x) => !x.hidden && x.artist === s.artist);
  const song = songs.find((s) => s.hidden && near(s));
  check("в прогоне есть скрытая песня", !!song);
  if (!song) return;
  const { open } = await evening();
  const p = await open();
  await p.locator(".dock [data-t=home]").tap();
  await p.locator("#start").tap();
  await p.locator(".dock [data-t=music]").tap();
  await nap(p, 900);
  await p.locator("#lists [data-l=all]").tap();
  // Строки появляются, когда до буквы долистали. Весь список не листаем: рядом другие проверки держат палец на кнопках
  await p.locator("#list h3", { hasText: new RegExp(`^${song.artist[0]!}$`) }).scrollIntoViewIfNeeded();
  await row(p, near(song)!).waitFor();
  check("скрытой песни во «Всех песнях» нет", !(await row(p, song).count()));
  await order(p, song);
  check("а поиск находит, и она заказывается", (await row(p, song).getAttribute("class"))!.split(" ").includes("q"));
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
  await find(p, "а");
  await p.locator("#list .row:not(.on) .side").first().tap();
  await p.evaluate(() => scrollTo(0, 3000));
  await nap(p, 300);
  await p.locator("#clear").tap();
  await nap(p, 200);
  check(
    "крестик после прокрутки: список с начала, полоски нет",
    (await p.evaluate(() => scrollY)) === 0 && !(await strip(p)),
    [await p.evaluate(() => scrollY), await strip(p)],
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
  await p.locator("#find").press("Enter");
  check(
    "Ввод прячет клавиатуру, а причина видна",
    (await p.evaluate(() => document.activeElement?.id)) !== "find" && (await p.locator("#link").isVisible()),
  );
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
      document.body.offsetHeight;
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
  await nap(a, 200);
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
  await nap(b, 700);
  check("крестик снимает и чужой заказ", (await up(b)).join() === all.slice(1).join());
  const mine = a.locator(`#list .row.q[data-id=${JSON.stringify(one.id)}]`);
  for (const end = Date.now() + 5000; Date.now() < end && (await mine.count());) await nap(a, 50);
  check("и у автора он пропал", !(await mine.count()) && (await up(a)).length === 3, await up(a));
  await b.locator("#strip button").tap();
  await nap(b, 800);
  check("«Вернуть» ставит на прежнее место", (await up(b)).join() === all.join(), await up(b));
  check("и прежнему хозяину", (await row(a, one).getAttribute("class"))!.includes("mine"));

  await row(b, three).locator("button").first().tap();
  await nap(b, 700);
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

  await find(guest, "а");
  check("печатают новый запрос: полоска ушла", !(await strip(guest)));
  await guest.locator("#out").tap();

  // Клип ещё открывается: длину песни телевизор не сказал
  const early = await open(undefined, (v) =>
    Object.assign(v, { on: true, paused: false, dur: 0, pos: 0, intro: null }),
  );
  const trip = [await early.locator("#song").innerText(), await early.locator("#eta").innerText()];
  check(
    "длина неизвестна: «Тронулись», а не «Почти приехали»",
    trip[0]!.endsWith("Тронулись") && trip[1] === "Поехали",
    trip,
  );

  // Узкий телефон
  await guest.setViewportSize({ width: 320, height: 640 });
  // Новогодние стоят в списке первыми, и одна из них как раз могла заиграть
  const air = await guest.locator("#where").innerText();
  const pair = songs.filter((s) => s.title !== title && s.title !== air).slice(0, 2);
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
/** Три заказа в «Очереди» старого телефона a и рука, которая их двигает. b: второй телефон, он видит то же */
async function lift() {
  const { open } = await evening();
  const a = await open(undefined, undefined, true);
  const wide = await a.evaluate(() => document.documentElement.scrollWidth);
  await a.locator(".dock [data-t=home]").tap();
  await a.locator("#start").tap();
  await a.locator(".dock [data-t=music]").tap();
  const b = await open();
  const ids = (p: Page, only = "") =>
    p.locator(`#list .row${only}`).evaluateAll((all) => all.map((e) => (e as HTMLElement).dataset.id!));
  const orders = (p: Page) => ids(p, ".q");
  const three = (await ids(a)).slice(4, 7);
  for (const id of three) {
    await a.locator(`#list [data-id=${JSON.stringify(id)}] .side`).tap();
    await nap(a, 700);
  }
  await a.locator("#lists [data-l=up]").tap();
  await nap(a, 900);

  const hand = await a.context().newCDPSession(a);
  const line = (id: string, p = a) => p.locator(`#list [data-id=${JSON.stringify(id)}]`);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) =>
    hand.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  /** Берёт строку и ведёт на by точек вниз. wait: сколько держать до этого. up: отпустить в конце */
  async function drag(id: string, by: number, { grip = true, wait = 0, up = true } = {}) {
    const box = (await line(id).boundingBox())!;
    const [x, y] = [box.x + (grip ? 20 : 180), box.y + box.height / 2];
    await send("touchStart", x, y);
    await nap(a, wait);
    for (let k = 1; k <= 12; k++) {
      await send("touchMove", x, y + (by * k) / 12);
      await nap(a, 16);
    }
    await nap(a, 250);
    if (up) await send("touchEnd");
    if (up) await nap(a, 900);
  }
  const still = () => a.evaluate(() => scrollY);
  return { a, b, wide, ids, orders, three: three as [string, string, string], line, send, drag, still };
}

/** Порядок в «Очереди» пальцем: за ручку и после долгого нажатия, среди заказов и из автоподбора */
async function hands() {
  const { a, b, wide, ids, orders, three, line, send, drag, still } = await lift();
  check("старый телефон: страница не шире экрана", wide <= 390, wide);
  check("три заказа, у каждого ручка вместо сердечка", (await orders(a)).join() === three.join());
  check(
    "у остальных сердечко",
    (await a.locator("#list .q .grip").count()) === 3 && !(await a.locator("#list .q .heart").count()),
  );
  const at = await still();
  const [x, y, z] = three;

  // Пока держат, заказал сосед: у нас ничего не прыгает
  await drag(z, -130, { up: false });
  check("подняли: строка едет за пальцем", (await a.locator("#list > .held").count()) === 1);
  await a.screenshot({ path: `${shots}/music-lift.png` });
  const before = await ids(a);
  const guest = (await ids(b, ":not(.on):not(.q)"))[2]!;
  await line(guest, b).locator(".side").tap();
  await nap(b, 800);
  check("сосед заказал: под пальцем список прежний", (await ids(a)).join() === before.join());
  await send("touchEnd");
  await nap(a, 900);
  check("ручкой: третий заказ стал первым", (await orders(a)).join() === [z, x, y, guest].join(), await orders(a));
  check("второй телефон видит то же", (await orders(b)).join() === [z, x, y, guest].join(), await orders(b));
  check("страница при этом не листалась", (await still()) === at);
  check("заказ соседа остался его", (await line(guest, b).getAttribute("class"))!.includes("mine"));
  await line(guest, b).locator(".side").tap();
  await nap(b, 800);

  // Из автоподбора в заказы и обратно
  const own = (await ids(a, ":not(.on):not(.q)"))[1]!;
  await drag(own, -330, { grip: false, wait: 400 });
  check("долгое нажатие: песня из автоподбора обогнала заказы и стала заказом", (await orders(a))[0] === own);
  check("и он мой", (await line(own).getAttribute("class"))!.includes("mine"));
  check("полоска говорит, какая она", (await strip(a)).endsWith("следующая"), await strip(a));
  await drag(own, 420);
  check("увели вниз: больше не заказ", (await orders(a)).join() === [z, x, y].join(), await orders(a));
  check("и говорим об этом", (await strip(a)).endsWith("больше не заказ"), await strip(a));
  check("ручка снова сердечко", (await line(own).locator(".heart").count()) === 1);
  const rest = await ids(a, ":not(.on):not(.q)");
  await drag(rest[0]!, 130, { grip: false, wait: 400 });
  const swap = await ids(a, ":not(.on):not(.q)");
  check("внутри автоподбора: осталась в нём на новом месте", swap[2] === rest[0] && swap[0] === rest[1], swap);
  check("заказов столько же", (await orders(a)).length === 3);
}

/** Там же: просто нажали, пролистали, довели до края, смахнули. Потом клавиши и мышь */
async function edges() {
  const { a, b, ids, orders, three, line, send, drag, still } = await lift();
  const [x, y, z] = three;
  const swap = await ids(a, ":not(.on):not(.q)");
  await line(x).locator(".grip").tap();
  await nap(a, 300);
  check("ручку просто нажали: подсказываем, что тянуть", (await strip(a)).startsWith("Потяните"), await strip(a));
  await drag(x, 0, { grip: false, wait: 400 });
  check("долго подержали и отпустили: всё на месте", (await orders(a)).join() === three.join());
  const top = await still();
  await drag(swap[3]!, -200, { grip: false });
  check("без долгого нажатия страница листается", (await still()) > top + 80 && !(await a.locator(".held").count()));
  check("и порядок прежний", (await ids(a, ":not(.on):not(.q)")).join() === swap.join());
  await a.evaluate((y) => scrollTo(0, y), top);

  // У края список подкручивается сам
  const view = (await a.locator(".dock").boundingBox())!.y;
  const from = (await line(z).boundingBox())!.y;
  await drag(z, view - from - 40, { up: false });
  await nap(a, 1200);
  const rolled = (await still()) - top;
  check(`у края список едет сам (${rolled})`, rolled > 200);
  await send("touchEnd");
  await nap(a, 900);
  check("песня уехала далеко вниз", (await orders(a)).join() === [x, y].join());
  await a.evaluate((y) => scrollTo(0, y), top);
  await nap(a, 300);

  // Смахнули: песня уходит в конец очереди, а строка не остаётся за краем
  const away = (await ids(a, ":not(.on):not(.q)"))[1]!;
  const { x: left, y: high } = (await line(away).boundingBox())!;
  await send("touchStart", left + 300, high + 30);
  for (let k = 1; k <= 12; k++) {
    await send("touchMove", left + 300 - 20 * k, high + 30);
    await nap(a, 16);
  }
  await send("touchEnd");
  await nap(a, 900);
  const lost = await a
    .locator("#list .row")
    .evaluateAll((all) => all.filter((e) => Math.abs(e.getBoundingClientRect().left) > 20).length);
  check("смахнули: песня ушла из ближайших", !(await ids(a)).slice(0, 8).includes(away) && !lost, lost);
  check("и её можно вернуть", (await a.locator("#strip button").innerText()) === "Вернуть", await strip(a));
  await a.locator("#strip button").tap();
  await nap(a, 900);
  const again = await line(away).boundingBox();
  check(
    "вернули: строка на прежнем месте, а не за краем",
    (await ids(a, ":not(.on):not(.q)"))[1] === away && Math.abs(again!.x - left) < 2,
    again,
  );

  // Клавиши и мышь
  await line(y).locator(".grip").focus();
  await a.keyboard.press("ArrowUp");
  await nap(a, 700);
  check("стрелка вверх на ручке", (await orders(a)).join() === [y, x].join(), await orders(a));
  await a.keyboard.press("ArrowDown");
  await nap(a, 700);
  check("стрелка вниз, фокус остался на ручке", (await orders(a)).join() === [x, y].join(), await orders(a));
  // Второй телефон ещё не листали: вкладка поднимает список, иначе строка ниже экрана и мышь до неё не достанет
  await b.locator("#lists [data-l=up]").tap();
  await nap(b, 900);
  const box = (await line(y, b).locator(".grip").boundingBox())!;
  await b.mouse.move(box.x + 20, box.y + 30);
  await b.mouse.down();
  await b.mouse.move(box.x + 24, box.y - 45, { steps: 10 });
  await b.mouse.up();
  await nap(b, 900);
  check("мышью", (await orders(b)).join() === [y, x].join(), await orders(b));
  check("и на первом телефоне", (await orders(a)).join() === [y, x].join(), await orders(a));
}
/** Два телефона в «Очереди», эфир идёт. Пальцем a управляем сами, did: какие команды он отправил */
async function duet(fake?: (v: View) => void) {
  const { open } = await evening();
  const a = await open(undefined, fake);
  const b = await open();
  await b.locator(".dock [data-t=home]").tap();
  await b.locator("#start").tap();
  await b.locator(".dock [data-t=music]").tap();
  for (const p of [a, b]) await p.locator("#lists [data-l=up]").tap();
  await nap(b, 900);
  const did = sent.get(a)!;
  const cdp = await a.context().newCDPSession(a);
  const touch = (...touchPoints: { x: number; y: number }[]) =>
    cdp.send("Input.dispatchTouchEvent", { type: touchPoints.length ? "touchStart" : "touchEnd", touchPoints });
  const line = (id: string, p = a) => p.locator(`#list [data-id=${JSON.stringify(id)}]`);
  const side = (id: string, p = a) => line(id, p).locator(".side");
  const button = (p: Page) => p.locator("#strip button");
  const playing = () => b.locator("#where").textContent();
  const orders = () => b.locator("#list .row.q").evaluateAll((all) => all.map((e) => (e as HTMLElement).dataset.id!));
  const rest = async (k: number) => (await b.locator("#list .row:not(.on):not(.q)").nth(k).getAttribute("data-id"))!;
  /** Дальше считаем только новые команды */
  const anew = async () => {
    await nap(a, 700);
    did.length = 0;
  };
  /** Палец лёг, что-то случилось, палец поднялся */
  async function hold(part: Locator, meanwhile: () => Promise<unknown>, high = 0.5) {
    await anew();
    const r = (await part.boundingBox())!;
    await touch({ x: r.x + r.width / 2, y: r.y + r.height * high });
    await meanwhile();
    await nap(a, 100);
    await touch();
    await nap(a);
  }
  return { a, b, did, touch, line, side, button, playing, orders, rest, anew, hold };
}

/** Нажать сразу. Обычный tap ждёт, пока строка встанет на место: под нагрузкой палец соседа лежал бы дольше полсекунды,
 *  а это уже долгое нажатие, и click после него не приходит */
const quick = (part: Locator) => part.evaluate((e: HTMLElement) => e.click());
/** Палец на кнопке, а её смысл тем временем меняет сосед: делаем только то, на что нажали */
async function fingers() {
  const { a, b, did, line, side, button, playing, orders, rest, hold } = await duet();
  // Плюс, крестик и сердечко, пока на них палец, меняет сосед
  const first = await rest(0);
  await hold(side(first), () => quick(side(first, b)));
  check("палец на плюсе, а песню заказал сосед: заказ цел", !did.length && (await orders()).join() === first, did);
  check("и говорим, какая она", (await strip(a)).endsWith("следующая"), await strip(a));
  await hold(side(first), () => quick(side(first, b)));
  check("палец на крестике, а сосед убрал сам: другую не трогаем", !did.length && !(await orders()).length, did);
  const liked = await rest(0);
  await hold(line(liked).locator(".heart"), () => quick(line(liked, b).locator(".heart")));
  check("палец на сердечке, а его поставил сосед: не снимаем", !did.length, did);
  const [low, late] = [await rest(2), await rest(5)];
  await hold(line(low).locator("button").first(), () => quick(line(late, b).locator(".heart")), 0.1);
  check("под палец приехала другая песня: не заказываем", !did.length && !(await orders()).length, did);

  // В поиске строка стоит на месте, меняется только её смысл
  const word = songs.find((s) => s.id === low)!;
  await find(a, `${word.artist} ${word.title}`);
  await nap(a);
  await side(low).tap();
  await nap(b);
  await hold(side(low), () => quick(side(low, b)));
  check("палец на своей галочке, а сосед отменил: заново не заказываем", !did.length && !(await orders()).length, did);
  await hold(side(low), () => button(b).tap());
  check("палец на плюсе, а сосед вернул мой заказ: не отменяем", !did.length && (await orders()).join() === low, did);
  await line(low, b).locator("button").first().tap();
  await hold(side(low), () => button(b).tap());
  check("палец на галочке, а песня заиграла: ничего", !did.length && (await playing()) === word.title, did);
}

/** Тот же дуэт, a на вкладке «Все песни» */
async function long(fake?: (v: View) => void) {
  const kit = await duet(fake);
  const { a } = kit;
  await a.locator("#lists [data-l=all]").tap();
  await nap(a, 900);
  /** Подводит строку под то место, где у полоски кнопка. Без имени: любую, которую никто не заказал */
  const under = async (id = "") => {
    const got = await a.evaluate((id) => {
      document.querySelector<HTMLElement>("#strip")!.hidden = true;
      const free = [...document.querySelectorAll<HTMLElement>("#list .row:not(.on):not(.q)")];
      const row = free.find((e) => (id ? e.dataset.id === id : e.getBoundingClientRect().top > 300));
      const it = row ?? document.querySelector<HTMLElement>(`#list [data-id=${JSON.stringify(id)}]`)!;
      const { top, height } = it.getBoundingClientRect();
      scrollBy(0, top + height / 2 - 730);
      return it.dataset.id!;
    }, id);
    await nap(a, 300);
    return got;
  };
  return { ...kit, under };
}

/** Полоска встаёт прямо под палец: песню у всех она случайно не обрывает */
async function taps() {
  const { a, b, did, touch, line, button, playing, anew, under } = await long();
  /** Два касания в одну точку через 110 мс */
  async function twice(x: number, y: number) {
    await anew();
    for (const wait of [110, 700]) {
      await touch({ x, y });
      await nap(a, 30);
      await touch();
      await nap(a, wait);
    }
  }

  const song = await playing();
  const id = await under();
  await twice(350, 730);
  check("два касания по плюсу: только заказ", did.join() === "add" && (await playing()) === song, did);
  check("полоска на месте", (await button(a).innerText()) === "Сейчас");
  await under(id);
  await twice(350, 730);
  check("по своему заказу: отмена, и он не возвращается", did.join() === "drop", did);
  await twice(350, 730);
  check("по «Вернуть»: в строку под полоской не попадаем", did.join() === "recall", did);
  await line(id).locator("button").first().tap();
  await nap(a, 700);
  await line(id).locator("button").first().tap();
  await twice(350, 730);
  check("по «Сейчас»: тоже", did.join() === "playNow", did);
  const theirs = await under();
  const his = songs.find((s) => s.id === theirs)!;
  await order(b, his);
  await b.locator("#out").tap();
  await twice(350, 730);
  check("по чужому заказу: только его место", !did.length && (await strip(a)).endsWith("следующая"), did);
  await under(theirs);
  await twice(40, 730);
  check("по сердечку: одно сердечко", did.join() === "love", did);
}

/** Полоска меняется, пока на ней палец или фокус */
async function changes() {
  let mine: Asked[] = [];
  const kit = await long((v) => (v.asked = [...(v.asked ?? []), ...mine]));
  const { a, b, did, side, button, playing, anew, hold, under } = kit;
  /** Своя песня отменена, на полоске «Вернуть», а клип вот-вот будет готов */
  const nearly = async (n: number) => {
    const clip = { id: `link:${n}`, artist: "", title: "Наш выпускной", note: "Скачиваю", mine: true } as const;
    mine = [{ ...clip, state: "wait" }];
    const id = await under();
    await side(id).tap();
    await nap(a, 700);
    await side(id).tap();
    await nap(a, 700);
    mine = [{ ...clip, state: "ready" }];
  };
  /** Повод серверу прислать новое состояние */
  const poke = () => b.locator("#list .row:not(.on):not(.q) .heart").nth(3).tap();
  const now = await playing();
  await nearly(1);
  await hold(button(a), async () => {
    await poke();
    await nap(a, 200);
    check("палец на «Вернуть», а клип готов: полоска ждёт", (await button(a).innerText()) === "Вернуть");
  });
  check("сделали то, на что нажали", did.join() === "recall", did);
  check("потом сказали о клипе", (await strip(a)).startsWith("«Наш выпускной»"), await strip(a));
  await nearly(2);
  await anew();
  await button(a).focus();
  await poke();
  await a.waitForFunction(() => document.querySelector("#strip button")!.textContent === "Сейчас");
  await a.keyboard.press("Enter");
  await a.keyboard.press("Enter");
  check("«Вернуть» только что стала «Сейчас»: Ввод дважды не обрывает песню", !did.length, did);
  await a.keyboard.down("Enter");
  await nap(a, 600);
  await a.keyboard.down("Enter");
  await a.keyboard.up("Enter");
  check("Ввод держат: тоже", !did.length && (await playing()) === now, did);
  await nearly(3);
  await anew();
  await button(a).focus();
  await a.keyboard.press("Enter");
  await nap(a, 300);
  check("«Вернуть» с клавиатуры работает", did.join() === "recall", did);
}

/** То же в настоящем Firefox: липкие вкладки, поле, ползунок и рука в «Очереди» */
async function fox() {
  if (!found) return console.log("  ?? Firefox не установлен");
  const { open, room } = await evening();
  const near = await open();
  await near.locator(".dock [data-t=home]").tap();
  await near.locator("#start").tap();
  const other = await firefox(Number(new URL(base).port) + 5);
  try {
    const page = await other.page(390, 844);
    await page.go(`${base}/robots.txt`);
    await page.run(`localStorage.setItem("taught", "1")`);
    await page.go(`${base}/remote#${room}`);
    const says = (what: string, ok: boolean, more: unknown = "") => check(`Firefox: ${what}`, ok, more);
    const ids = (only = "") =>
      page.run<string[]>(`[...document.querySelectorAll('#list .row${only}')].map((e) => e.dataset.id)`);
    const rest = () => ids(":not(.on):not(.q)");
    const top = (at: string) =>
      page.run<number>(`document.querySelector(${JSON.stringify(at)}).getBoundingClientRect().top`);
    const row = (id: string, part = "") => `#list [data-id=${JSON.stringify(id)}] ${part}`;
    /** Середина того, что нашлось */
    const mid = (at: string) =>
      page.run<[number, number]>(
        `((r) => [r.x + r.width / 2, r.y + r.height / 2])(document.querySelector(${JSON.stringify(at)}).getBoundingClientRect())`,
      );
    const pause = (ms = 700) => new Promise((ok) => setTimeout(ok, ms));
    says("пульт связался с эфиром", await page.until("document.querySelector('#code').textContent"));
    await page.tap(".dock [data-t=music]");
    says("«Музыка» открылась", await page.until("document.querySelector('#list .row.on')"));
    const first = await top("#list .row");
    says(`первая песня на первом экране (${first.toFixed(0)} из 772)`, first <= 772);

    // Ползунок
    says("длина песни пришла", await page.until("Number(document.querySelector('#bar').max) > 60"));
    const bar = await page.run<number[]>(
      "((r) => [r.x, r.y + r.height / 2, r.width])(document.querySelector('#bar').getBoundingClientRect())",
    );
    const part = () => page.run<number>("((e) => e.value / e.max)(document.querySelector('#bar'))");
    await page.drag("mouse", [bar[0]! + bar[2]! * 0.1, bar[1]!], [bar[0]! + bar[2]! * 0.6, bar[1]!]);
    await pause(900);
    says("ползунок мотает мышью", Math.abs((await part()) - 0.6) < 0.08, await part());

    // Поиск
    await page.tap("#find");
    says("поле встало наверх", await page.until("document.body.classList.contains('finding')"));
    says("и не ниже 16 точек", (await top("#find")) < 16, await top("#find"));
    const type = (text: string) =>
      page.run(
        `((e) => { e.value = ${JSON.stringify(text)}; e.dispatchEvent(new Event("input")); return 0; })(document.querySelector("#find"))`,
      );
    await type("абба");
    await pause();
    const got = await page.run<string>("document.querySelector('#list .row').innerText");
    says("поиск находит", got.includes("ABBA"), got);
    await page.shot(`${shots}/music-firefox-find.png`);
    await page.tap("#out");
    says("стрелка закрывает", !(await page.run("document.body.classList.contains('finding')")));

    // Липкие вкладки и буквы, колесо
    await page.tap("#lists [data-l=all]");
    await pause(900);
    await page.wheel(195, 500, 4000);
    await pause();
    says("вкладки прилипли", (await top("#lists")) < 2, await top("#lists"));
    const letters = await page.run<string[]>(
      "[...document.querySelectorAll('#list h3')].filter((e) => Math.abs(e.getBoundingClientRect().top - 60) < 2).map((e) => e.textContent)",
    );
    says("под ними одна буква", letters.length === 1, letters);
    says("строки под ней готовы", (await page.run<number>("document.querySelectorAll('#list .row').length")) > 10);
    says("вбок страница не едет", await page.run("document.documentElement.scrollWidth <= innerWidth"));
    await page.shot(`${shots}/music-firefox-all.png`);

    // Рука
    await page.tap("#lists [data-l=up]");
    await pause(900);
    const [, x, y, z] = (await rest()) as [string, string, string, string];
    for (const id of [x, y, z]) {
      await page.tap(row(id, ".side"));
      await pause();
    }
    const orders = () => ids(".q");
    says("три заказа", (await orders()).join() === [x, y, z].join(), await orders());
    let [px, py] = await mid(row(z, ".grip"));
    await page.drag("mouse", [px, py], [px, py - 130], { up: false });
    says("мышью подняли за ручку", await page.run("!!document.querySelector('#list > .held')"));
    await pause(300);
    await page.shot(`${shots}/music-firefox-lift.png`);
    await page.drag("mouse", null, [px, py - 125]);
    await pause();
    says("и поставили первой", (await orders()).join() === [z, x, y].join(), await orders());
    [px, py] = await mid(row(y, ".grip"));
    await page.drag("touch", [px, py], [px, py - 130]);
    await pause();
    says("пальцем за ручку", (await orders()).join() === [y, z, x].join(), await orders());
    const own = (await rest())[0]!;
    [px, py] = await mid(row(own));
    await page.drag("touch", [px, py], [px, py - 110], { wait: 450 });
    await pause();
    says("долгое нажатие", (await orders()).join() === [y, z, own, x].join(), await orders());
    const gone = (await rest())[0]!;
    [px, py] = await mid(row(gone));
    await page.drag("touch", [px, py], [px - 170, py]);
    await pause(900);
    says("смахнули вбок", !(await ids()).includes(gone));
    says("меню и выделения нет", await page.run("!String(getSelection())"));
  } finally {
    await other.close();
  }
}
const all = [quiet(), search(), orders(), clips(), hands(), edges(), fingers(), taps(), changes(), fox()];
const done = await Promise.allSettled(all);
for (const x of done) if (x.status === "rejected") check(String(x.reason).split("\n").slice(0, 4).join(" "), false);
await browser.close();
process.exit(failed ? 1 : 0);
