/** «Что за кадром?»: телевизор и пульт, рекламная пауза с роликом, возврат из эфира, новая комната на том же телевизоре. */
import { strict as assert } from "node:assert";
import { chromium } from "playwright-core";
import { selectTile, tileIndex } from "./menu.ts";
import { base, shots } from "./site.ts";

// В первой комнате до первого звука никто не нажимает: без разрешения Chrome первая стрелка ушла бы на включение звука
const args = ["--no-proxy-server", "--mute-audio", "--autoplay-policy=no-user-gesture-required"];
const browser = await chromium.launch({ channel: "chrome", args });
const tv = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors: string[] = [];
for (const page of [tv, phone]) {
  page.setDefaultTimeout(7000);
  page.on("pageerror", (e) => errors.push(e.message));
}
const seen = new Set<string>();
const enter = () => tv.keyboard.press("Enter");
async function image() {
  await tv.locator("#pic").waitFor();
  await tv.waitForFunction(() => {
    const pic = document.querySelector<HTMLImageElement>("#pic")!;
    return pic.complete && pic.naturalWidth > 0;
  });
  return tv.evaluate(async () => {
    await document.fonts.ready;
    const node = (s: string) => document.querySelector<HTMLElement>(s)!;
    const box = (s: string) => node(s).getBoundingClientRect();
    const board = box("#tv.cinema #game");
    const src = node("#pic").getAttribute("src")!;
    if (board.width < innerWidth * 0.6 || board.height < innerHeight * 0.88 || board.right > innerWidth * 0.66)
      throw Error(`${src}: доска должна занимать левую часть студии и оставлять место ведущему`);
    // getBoundingClientRect учитывает масштаб, но включает и срезанные поля исходного кадра.
    const pic = box("#pic");
    const clip = getComputedStyle(node("#pic")).clipPath;
    const inset = /^inset\(([\d.]+)%(?: ([\d.]+)%)?\)$/.exec(clip);
    if (!inset) throw Error(`${src}: нет полей кадра (${clip})`);
    const x = (Number(inset[2] ?? inset[1]) * pic.width) / 100;
    const y = (Number(inset[1]) * pic.height) / 100;
    const visible = new DOMRect(pic.left + x, pic.top + y, pic.width - 2 * x, pic.height - 2 * y);
    // От портретной «Моны Лизы» до широкого кино: заполняем доску по высоте или по ширине.
    if (
      visible.width < board.width * 0.29 ||
      visible.height < board.height * 0.4 ||
      (visible.width < board.width * 0.92 && visible.height < board.height * 0.54)
    )
      throw Error(`${src}: кадр слишком мал ${visible.width} × ${visible.height}`);
    const fits = (b: DOMRect) =>
      b.width > 0 &&
      b.height > 0 &&
      b.left >= board.left - 1 &&
      b.right <= board.right + 1 &&
      b.top >= board.top - 1 &&
      b.bottom <= board.bottom + 1;
    const header = box("#game header"),
      foot = box("#game footer");
    if (![header, visible, foot].every(fits) || visible.top < header.bottom - 1)
      throw Error(`${src}: шапка, кадр или подсказка за пределами доски либо пересекаются`);
    const asking = node("#game").classList.contains("ask");
    const rows = asking ? ["#ask b", "#ask span"] : ["#ans", "#note"];
    let top = visible.bottom;
    for (const selector of rows) {
      let left = board.left;
      let bottom = top;
      const cells = document.querySelectorAll<HTMLElement>(selector);
      if (!cells.length) throw Error(`${src}: пропущена строка ${selector}`);
      for (const el of cells) {
        const b = el.getBoundingClientRect();
        if (
          !fits(b) ||
          b.top < top - 1 ||
          b.left < left - 1 ||
          b.bottom > foot.top + 1 ||
          el.scrollWidth > el.clientWidth + 1 ||
          el.scrollHeight > el.clientHeight + 1
        )
          throw Error(`${src}: ${selector} не помещается между кадром и подсказкой: ${el.textContent}`);
        left = b.right;
        bottom = Math.max(bottom, b.bottom);
      }
      top = bottom;
    }
    return { src, clip, width: visible.width, height: visible.height };
  });
}

/** После рекламы на месте открытого кадра играет сам ролик, а доиграл, и кадр возвращается */
async function advert(first: boolean) {
  await tv.waitForFunction(() => {
    const v = document.querySelector<HTMLVideoElement>("#v")!;
    const tv = document.querySelector("#tv")!;
    return tv.matches(".film.cinema:not(.dull)") && v.readyState > 2 && v.currentTime > 0.3 && !v.paused;
  });
  const off = await tv.evaluate(() => {
    const [clip, pic] = ["#clip", "#pic"].map((s) => document.querySelector(s)!.getBoundingClientRect());
    return Math.max(...(["left", "top", "right", "bottom"] as const).map((k) => Math.abs(clip![k] - pic![k])));
  });
  assert.ok(off < 3, `Ролик сдвинут от кадра на ${off.toFixed(1)}px`);
  assert.ok(await tv.locator("#ans").isVisible());
  assert.ok(await tv.locator("#note").isVisible());
  if (!first) return;
  await tv.screenshot({ path: shots + "/frame-advert.jpg" });
  await tv.evaluate(() => {
    const v = document.querySelector<HTMLVideoElement>("#v")!;
    v.currentTime = v.duration - 0.4;
  });
  await tv.waitForFunction(() => getComputedStyle(document.querySelector("#clip")!).visibility === "hidden");
  assert.ok(await tv.locator("#pic").isVisible());
  await tv.screenshot({ path: shots + "/frame-advert-end.jpg" });
  console.log("ok ролик играет ровно на месте кадра, потом кадр возвращается");
}

async function resume() {
  const question = await tv.innerText("#ask");
  for (const mode of ["clip", "studio", "rest"]) {
    await phone.click(`[data-go=${mode}]`);
    await tv.locator(`#tv[data-m=${mode}]`).waitFor();
  }
  await phone.click(".dock [data-t=home]");
  await phone.locator("#home .continueGame", { hasText: "2/10" }).click();
  await tv.locator("#tv[data-m=game] #game.ask").waitFor();
  assert.equal(await tv.innerText("#ask"), question);
  assert.equal(await tv.innerText("#game header span"), "Оливье 1 : 1 Шуба");
  console.log("ok после смены эфира вернулись к тому же вопросу с тем же счётом");
}

/** Вечер, который уже идёт и стоит в меню: страница, открытая посреди него, заставку канала не играет.
 *  Начинает его второй экран, а как подключилась страница, уходит */
async function evening() {
  const room = crypto.randomUUID().replaceAll("-", "").slice(0, 16);
  const ws = new WebSocket(`${base.replace("http", "ws")}/live?as=tv&room=${room}&frames&collect&ads`);
  let pressed = false;
  await new Promise<void>((ok, no) => {
    const late = setTimeout(() => no(new Error("Вечер не начался")), 10_000);
    ws.onerror = () => no(new Error("Второй экран не подключился"));
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as { type: string; mode?: string };
      if (m.type !== "state") return;
      if (!pressed) for (const a of ["ok", "menu"]) ws.send(JSON.stringify({ do: { a } }));
      pressed = true;
      if (m.mode !== "menu") return;
      clearTimeout(late);
      ok();
    };
  });
  // Номер кладём один раз: следующая комната этого телевизора запишет свой
  await tv.addInitScript((id) => localStorage.getItem("room") || localStorage.setItem("room", id), room);
  const joined = tv.waitForEvent("websocket", (x) => x.url().includes("/live?as=tv"));
  await tv.goto(base + "/tv");
  const line = await joined;
  await tv.locator("#tv[data-m=menu] #tiles .tile.on").waitFor();
  const alone = line.waitForEvent(
    "framereceived",
    (f) => (JSON.parse(String(f.payload)) as { tvs?: number }).tvs === 1,
  );
  ws.close();
  await alone;
  return room;
}

/** Новая комната на том же телевизоре, с самого начала */
async function anew(previous: string) {
  await tv.goto(base + "/tv?new");
  await tv.locator("#hello.on .codes:not(:empty)").waitFor();
  const room = await tv.evaluate(() => localStorage.getItem("room"));
  assert.ok(room && room !== previous);
  await enter();
  await tv.locator("#tv:not(.idle):not(.opener)").waitFor({ timeout: 25000 });
  await tv.locator("#ident.on").waitFor({ state: "hidden" });
  await tv.keyboard.press("Escape");
  return room;
}

/** Картинки едут медленно, как у гостя со слабой связью: берём их заранее, а чужую под новым вопросом не показываем */
async function slow() {
  await tv.locator("#tv[data-m=game] #game.end").waitFor();
  await tv.keyboard.press("Escape");
  await tv.locator("#tv[data-m=menu]").waitFor();
  const asked: string[] = [];
  let hold: (() => void) | null = null;
  let gate: Promise<void> | null = null;
  let broken = "";
  await tv.route("**/art/{frame,scene}*.webp", async (r) => {
    const name = new URL(r.request().url()).pathname;
    asked.push(name);
    if (broken === "next" && name.includes("/scene")) {
      broken = name;
      return r.abort();
    }
    if (gate && name.includes("/frame")) await gate;
    await r.continue().catch(() => {}); // страница могла передумать
  });
  const until = (what: string, ok: () => boolean) =>
    (async () => {
      for (let i = 0; i < 70 && !ok(); i++) await Bun.sleep(100);
      assert.ok(ok(), `${what}: ${asked.join()}`);
    })();
  const src = () => tv.evaluate(() => document.querySelector("#pic")!.getAttribute("src")!);
  await selectTile(tv, "frame");
  await enter();
  await tv.locator("#game.rules.club").waitFor();
  await until("первый кадр берём ещё на правилах", () => asked.length === 1);
  const [first] = asked;
  await enter();
  await tv.locator("#game.ask").waitFor();
  assert.equal((await image()).src, first);
  await until("потом ответ и следующий кадр", () => new Set(asked).size === 3);
  const [, scene, second] = [...new Set(asked)];
  assert.equal(scene, first!.replace("/frame", "/scene"));
  assert.match(second!, /^\/art\/frame/);
  console.log("ok первый кадр едет уже на правилах, за ним ответ и следующий кадр");

  // Второй вопрос открываем, третий кадр придерживаем, а ответ на второй срываем
  gate = new Promise((ok) => (hold = ok));
  await enter();
  await tv.locator("#game.answer").waitFor();
  broken = "next";
  await enter();
  await tv.locator("#game.react").waitFor();
  await enter();
  await tv.locator("#game.ask").waitFor();
  assert.equal((await image()).src, second);
  await until("ответ ко второму сорвался", () => broken.includes("/scene"));
  await until("третий кадр просим", () => new Set(asked.filter((x) => x.includes("/frame"))).size === 3);
  broken = "next"; // и когда ответ откроют, он тоже придёт не сразу
  await enter();
  await tv.locator("#game.answer").waitFor();
  await tv.waitForFunction(
    (x) => {
      const pic = document.querySelector<HTMLImageElement>("#pic")!;
      return pic.getAttribute("src") === x && pic.complete && pic.naturalWidth > 0;
    },
    second!.replace("/frame", "/scene"),
  );
  console.log("ok ответ сорвался и пришёл со второго раза сам");
  await enter();
  await tv.locator("#game.react").waitFor();
  await enter();
  await tv.locator("#game.ask").waitFor();
  assert.notEqual(await src(), second!.replace("/frame", "/scene"));
  assert.ok(!(await tv.locator("#pic").isVisible()), "под новым вопросом прежняя картинка");
  hold!();
  await image();
  assert.ok(await tv.locator("#pic").isVisible());
  console.log("ok пока кадр едет, место пустое, прежнего кадра под новым вопросом нет");
}

async function play(previous?: string) {
  const room = previous ? await anew(previous) : await evening();
  if (!previous) {
    await phone.addInitScript(() => localStorage.setItem("taught", "1"));
    await phone.goto(base + "/remote#" + room);
    assert.equal(await phone.locator("#plays button").first().getAttribute("data-air"), "frame");
  }
  await tv.locator("#tiles .tile:first-child.on", { hasText: "Что за кадром?" }).waitFor();
  if (!previous) {
    const peek = await tv
      .locator("#tiles .tile")
      .nth(6)
      .evaluate(async (tile) => {
        await document.fonts.ready; // от шрифта зависит высота ряда
        const row = tile.getBoundingClientRect();
        return (document.querySelector("#tileWindow")!.getBoundingClientRect().bottom - row.top) / row.height;
      });
    assert.ok(peek > 0.4 && peek < 0.6, "В начале видна половина третьего ряда: " + peek);
    await tv.screenshot({ path: shots + "/frame-menu.jpg" });
    for (const name of ["awards", "frame"] as const) {
      await selectTile(tv, name);
      await tv.waitForFunction((n) => {
        const rect = document.querySelectorAll(".tile")[n]!.getBoundingClientRect();
        const view = document.querySelector("#tileWindow")!.getBoundingClientRect();
        return rect.top >= view.top - 1 && rect.bottom <= view.bottom + 1;
      }, tileIndex(name));
    }
    console.log("ok в меню видны два с половиной ряда, стрелками доступны последний и первый");
  }
  await enter();
  await tv.locator("#game.rules.club").waitFor();
  if (!previous) await tv.screenshot({ path: shots + "/frame-rules.jpg" });
  for (let i = 0; i < 10; i++) {
    const first = !previous && i === 0;
    if (first) await phone.locator("#open", { hasText: "Мы готовы" }).click();
    else await enter();
    // Рекламная пауза: пятый и шестой вопросы, перед ними заставка
    const pause = i === 4;
    if (pause) {
      await tv.locator("#game.title #emblem", { hasText: "Рекламная пауза" }).waitFor();
      if (!previous) {
        await tv.waitForTimeout(900); // заставка въехала
        await tv.screenshot({ path: shots + "/frame-pause.jpg" });
      }
      await enter();
    }
    await tv.locator("#game.ask").waitFor();
    const picture = await image();
    const frame = picture.src;
    assert.match(frame, /^\/art\/frame\d+\.webp$/);
    assert.ok(!seen.has(frame), "Повтор кадра: " + frame);
    seen.add(frame);
    assert.equal(await tv.innerText("#ans"), "");
    // Номер в отдельном <i>: innerText добавляет между ним и текстом перевод строки.
    const options = await tv.locator("#ask span").allTextContents();
    assert.equal(options.length, 3);
    assert.ok(await tv.locator("#ask b").isVisible());
    assert.deepEqual(await tv.locator("#ask span i").allInnerTexts(), ["1.", "2.", "3."]);
    if (!previous && i === 1) await resume();
    if (first) {
      const source = await tv.innerText("#game header b");
      assert.ok(source && source !== "Что за кадром?");
      await phone.locator("#ptext", { hasText: source }).waitFor();
      await tv.screenshot({ path: shots + "/frame-ask.jpg" });
      await phone.locator("#open", { hasText: "Показать ответ" }).click({ delay: 650 });
    } else await enter();
    await tv.locator("#game.answer").waitFor();
    assert.deepEqual(await image(), { ...picture, src: frame.replace("/frame", "/scene") });
    assert.ok(options.includes(await tv.innerText("#ans")));
    if (i === 4 || i === 5) await advert(!previous && pause);
    else assert.ok(!(await tv.locator("#tv.film").count()), "Ролик бывает только у рекламы");
    const film = await tv.evaluate(() => document.querySelector<HTMLVideoElement>("#v")!.currentSrc);
    if (first) {
      await tv.screenshot({ path: shots + "/frame-answer.jpg" });
      await phone.click('#who [data-x="2"]', { delay: 650 });
    } else await tv.keyboard.press(i === 0 ? "ArrowUp" : "Enter");
    await tv.locator("#game.react").waitFor();
    // Второй ролик ещё шёл: после очка он замолкает и отдаёт место кадру
    if (i === 5) {
      await tv.waitForFunction((src) => {
        const v = document.querySelector<HTMLVideoElement>("#v")!;
        return !document.querySelector("#tv.film") && (v.paused || v.currentSrc !== src);
      }, film);
      assert.ok(await tv.locator("#pic").isVisible());
    }
    if (i === 0) {
      assert.equal(await tv.innerText("#game header span"), "Оливье 1 : 1 Шуба");
      assert.equal(await tv.innerText("#note"), "По очку обеим командам!");
    }
  }
  await enter();
  await tv.locator("#game.end").waitFor();
  return room;
}

try {
  const room = await play();
  console.log("ok первая плитка, правила, десять кадров и ответов, «Все» с телефона");
  await phone.close();
  await play(room);
  assert.equal(seen.size, 20);
  assert.deepEqual(errors, []);
  console.log("ok в новой комнате ещё десять кадров без повторов, «Все» с телевизора");
  await slow();
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
