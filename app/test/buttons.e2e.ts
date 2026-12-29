/** Два телефона и телевизор: кнопки игры сами приходят к тому, кто её начал, а занятых не дёргают.
 *  Запуск: bun run test buttons */
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium, type Page } from "playwright-core";
import { DIST, edit, studio } from "./release.ts";
import { agree } from "./sure.ts";
import { PORT } from "./port.ts";

const shots = process.argv[2] ?? "/tmp/shots-buttons";
mkdirSync(shots, { recursive: true });
const dir = mkdtempSync(`${tmpdir()}/buttons-`);
const server = await studio(`${dir}/data`, PORT);
const { base } = server;
// Вечеру на одном телефоне свой сервер: этот посередине перезапускаем
const other = await studio(`${dir}/solo`, PORT + 5);

let failed = 0;
function check(what: string, ok: boolean) {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what);
}
const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server", "--mute-audio"] });
const watch = (page: Page) => {
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => check(`ошибка на странице: ${e.message}`, false));
  void agree(page);
};
async function phone(path: string, taught = true, at = base) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  if (taught) await context.addInitScript(() => localStorage.setItem("taught", "1"));
  const page = await context.newPage();
  watch(page);
  await page.goto(at + path);
  return page;
}
const tab = (page: Page, name: string) => page.locator(`.dock [data-t=${name}]`).click();
const guests = async (page: Page) => (await tab(page, "more"), page.locator("#toGuests").click());
const open = (page: Page, name: string) => page.locator(`#${name}`).isVisible();
const tile = (page: Page, name: string) => page.locator("#home button", { hasText: name }).first().click();
const called = (page: Page) => page.locator("#call").isVisible();

/** Телевизор, хозяин и гости */
async function party() {
  const tv = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
  watch(tv);
  await tv.goto(`${base}/tv?new`);
  await tv.locator("#hello .codes:not(:empty)").waitFor();
  const room = await tv.evaluate(() => localStorage.getItem("room"));
  const host = await phone(`/remote#${room}`);
  await host.locator("#start").click();
  const guest = await phone(`/remote#${room}`);
  await guest.locator("#screen").waitFor();

  await tab(guest, "music");
  await guest.locator("#lists [data-l=all]").click();
  await guest.locator("#find").fill("аб");
  await tab(host, "home");
  await tile(host, "Музыкальная битва");
  await host.waitForTimeout(500);
  check("начал игру с «Игр»: кнопки перед глазами", await host.locator("#open").isVisible());
  check(
    "второй ищет песню: вкладка и поле на месте",
    (await open(guest, "music")) && (await guest.evaluate(() => document.activeElement?.id)) === "find",
  );
  check("но его зовут к кнопкам", await called(guest));
  await guest.screenshot({ path: `${shots}/called.png` });
  await guest.locator("#call").click();
  check("нажал на полоску: кнопки игры", await guest.locator("#open").isVisible());
  check("полоска ушла", !(await called(guest)));

  // Новая игра поверх идущей
  await tab(host, "home");
  await tab(guest, "home");
  await tile(host, "Пять звёзд");
  await host.waitForTimeout(500);
  check("новая игра поверх идущей: кнопки перед глазами", await host.locator("#open").isVisible());
  check("второй выбирал на «Играх»: тоже видит кнопки", await guest.locator("#open").isVisible());

  // Общий телефон: сбор из «Игр», старые вопросы не подсказывают следующему гостю.
  await host.locator("#stop").click();
  await tab(host, "home");
  await host.locator("#mine").click();
  await tv.locator("#card.on", { hasText: "Передайте телефон по кругу" }).waitFor();
  await tv.locator("#ident").waitFor({ state: "hidden" });
  await tv.screenshot({ path: `${shots}/own-collect.png` });
  const [text, answer] = [host.locator("#own input").first(), host.locator("#own input").last()];
  async function add(q: string, a: string, n: number) {
    await text.fill(q);
    await answer.fill(a);
    await answer.press("Enter");
    await host.locator("#ownNote", { hasText: `Вопрос принят под № ${n}.` }).waitFor();
    await tv.locator("#card b", { hasText: String(n) }).waitFor();
    check(
      "можно передать телефон",
      !(await text.inputValue()) &&
        !(await answer.inputValue()) &&
        !(await host.locator("#guests").innerText()).includes(q),
    );
  }
  await add("Кто проспал бой курантов?", "Дядя Витя", 1);
  const reply = tv.locator("#tv.talk #sub", { hasText: "Первый вопрос" });
  await reply.waitFor({ timeout: 5000 });
  check("даже без голоса ТВ подтверждает вопрос без подсказки", !/курант|проспал|Витя/i.test(await reply.innerText()));
  await add("Кто принёс салат?", "Маша", 2);
  await host.screenshot({ path: `${shots}/own-pass.png` });
  // Пульт со старой меткой обновится, когда следующий гость достанет телефон.
  await host.locator("#ownTip", { hasText: "2 из 3" }).waitFor();
  await server.deploy(edit(DIST, `${dir}/next`, "p", "next"));
  await host.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await host.locator("html[data-release=next] #ownTip", { hasText: "2 из 3" }).waitFor({ timeout: 12_000 });
  check("после обновления общий телефон не показывает чужие вопросы", await host.locator("#ownManage").isHidden());
  await tv.keyboard.press("Enter");
  check(
    "двух вопросов мало и на пульте, и на ТВ",
    (await host.locator("#ownGo").isDisabled()) && (await tv.locator("#card.on").isVisible()),
  );
  await add("Кто спрятал подарки?", "Соня", 3);
  check(
    "можно начинать или продолжать сбор",
    (await host.locator("#ownGo").isEnabled()) && (await tv.locator("#card.on").isVisible()),
  );
  // Тот же набор из «Гостей»
  await tab(guest, "home");
  await guest.locator("#home [data-open=host]").first().click();
  await guest.locator("#text").fill("Аркадий, а");
  await guests(host);
  await add("Кто загадывает вопросы?", "Гости", 4);
  await host.locator("#ownGo").click();
  await host.waitForTimeout(500);
  check("«Начать игру» в «Гостях»: кнопки перед глазами", await host.locator("#open").isVisible());
  check("подсказка про имена остаётся в «Гостях»", !(await host.locator("#lesson").isVisible()));
  check("второй говорит с Аркадием: не дёргаем", (await open(guest, "host")) && (await called(guest)));
  await host.locator("#open").click();
  await host.locator("#open", { hasText: "Показать ответ" }).click({ delay: 650 });
  await tv.locator("#game.answer #ans").waitFor();
  await tv.locator("#tv.talk #sub", { hasText: "Дядя Витя" }).waitFor({ state: "attached" });
  check("субтитры не перекрывают ответ", !(await tv.locator("#sub").isVisible()));
  await host.locator("#who [data-x='0'] svg").waitFor();
  check("на кнопках обеих команд есть рисунки блюд", await host.locator("#who [data-x='1'] svg").isVisible());
  await host.screenshot({ path: `${shots}/own-score.png` });
  await host.locator("#stop").click();
  await guest.waitForTimeout(400);
  check("игру закончили: полоска ушла", !(await called(guest)));

  // Игру начали с пульта телевизора, а новый гость проходит туториал
  await host.locator("#screen [data-go=clip]").click();
  const novice = await phone(`/remote#${room}`, false);
  await novice.locator("#lesson").waitFor();
  await tab(novice, "home");
  await tab(host, "music");
  await tv.keyboard.press("Escape");
  // Меню помнит «Вопросы от своих». Первое ОК открывает сбор, второе начинает игру.
  await tv.locator("#collect.on.ready").waitFor();
  await tv.keyboard.press("Enter");
  await tv.locator("#card.on #ownHint", { hasText: "нажмите ОК" }).waitFor();
  await tv.keyboard.press("Enter");
  await tv.locator("#game.rules").waitFor();
  await host.locator("#call", { hasText: "Вопросы от своих" }).waitFor();
  check("игру начал телевизор: телефон на «Музыке» зовут", (await open(host, "music")) && (await called(host)));
  check("в туториале вкладку не меняем", (await open(novice, "home")) && !(await called(novice)));
}

/** Весь вечер на одном телефоне */
async function alone() {
  const solo = await phone("/m", true, other.base);
  await solo.locator("#begin:enabled").click();
  await solo.waitForTimeout(1500);
  await guests(solo);
  const evening = await solo.evaluate(() => localStorage.getItem("solo"));
  const second = await phone(`/remote#${evening}`, true, other.base);
  await second.locator("#screen").waitFor();
  await tab(second, "home");
  await tile(second, "Кино наоборот");
  await solo.waitForTimeout(600);
  check("/m: игру начал второй телефон, хозяина зовём", (await open(solo, "guests")) && (await called(solo)));
  await solo.screenshot({ path: `${shots}/called-solo.png` });
  await tab(solo, "home");
  await tile(solo, "Пять звёзд");
  await solo.waitForTimeout(600);
  check("/m: сам сменил игру: правила и кнопки", await solo.locator("#read h2").isVisible());
  await solo.locator("#stop").click();
  await solo.locator("#mine").click();
  const field = solo.locator("#own input").first();
  await field.fill("Чья очередь?");
  await solo.setViewportSize({ width: 844, height: 390 });
  await solo.locator("#own button").waitFor();
  const frame = solo.frameLocator("#air iframe");
  await frame.locator("#card.on").waitFor();
  await frame.locator("#ident").waitFor({ state: "hidden" });
  await solo.screenshot({ path: `${shots}/own-wide.png` });
  await solo.setViewportSize({ width: 390, height: 844 });
  await field.waitFor();
  check("поворот телефона не сбросил вопрос", (await field.inputValue()) === "Чья очередь?");
  const addMore = solo.locator("#own button");
  async function submit(q: string, a: string, n: number) {
    await field.fill(q);
    await solo.locator("#own input").last().fill(a);
    await addMore.click();
    await solo.locator("#ownNote", { hasText: `Вопрос принят под № ${n}.` }).waitFor();
  }
  await solo.setViewportSize({ width: 320, height: 568 });
  await submit("Чья очередь?", "Моя", 1);
  const caption = frame.locator("#cap.on", { hasText: "Первый вопрос" });
  await caption.waitFor();
  check(
    "на узком телефоне реплика читается и не перекрывает карточку",
    await caption.evaluate((el) => {
      const box = el.querySelector("span")!.getBoundingClientRect();
      const board = document.getElementById("board")!.getBoundingClientRect();
      return parseFloat(getComputedStyle(el).fontSize) >= 14.5 && box.top >= board.bottom && box.bottom <= innerHeight;
    }),
  );
  check(
    "после отправки подтверждение и кнопки видны над вкладками",
    await solo.evaluate(() => {
      const top = document.getElementById("air")!.getBoundingClientRect().bottom;
      const bottom = document.querySelector(".dock")!.getBoundingClientRect().top;
      return ["#own button", "#ownNote", "#ownGo"].every((sel) => {
        const b = document.querySelector(sel)!.getBoundingClientRect();
        return b.height > 0 && b.top >= top && b.bottom <= bottom;
      });
    }),
  );
  await solo.screenshot({ path: `${shots}/own-narrow.png` });
  await solo.setViewportSize({ width: 780, height: 360 });
  await submit("Кто ведущий?", "Аркадий", 2);
  await submit("Что на столе?", "Салат", 3);
  check(
    "лёжа после третьего вопроса можно начать игру или добавить ещё один",
    (await solo.locator("#ownGo").isEnabled()) &&
      (await addMore.isEnabled()) &&
      (await addMore.evaluate((b) => getComputedStyle(b).color !== getComputedStyle(b).backgroundColor)),
  );
  await solo.locator("#own button:not(.down):not(.fade)").waitFor();
  check(
    "обе кнопки целиком видны без прокрутки после подтверждения",
    await solo.locator("#guests").evaluate((panel) => {
      const { top, bottom } = panel.getBoundingClientRect();
      return ["#own button", "#ownGo"].every((sel) => {
        const b = panel.querySelector(sel)!.getBoundingClientRect();
        return b.top >= Math.max(0, top) && b.bottom <= Math.min(innerHeight, bottom) && b.height >= 44;
      });
    }),
  );
  await solo.screenshot({ path: `${shots}/own-wide-ready.png` });
  await solo.locator("#ownGo").click();
  await frame.locator("#game.rules").waitFor();
  check("старт прямо из сбора открывает кнопки игры", await solo.locator("#open").isVisible());
}

try {
  // Упала одна часть: вторая договорит до конца
  for (const x of await Promise.allSettled([party(), alone()]))
    if (x.status === "rejected") check(x.reason instanceof Error ? x.reason.message : String(x.reason), false);
} finally {
  await browser.close();
  await Promise.all([server.stop(), other.stop()]);
  rmSync(dir, { recursive: true });
}
process.exit(failed ? 1 : 0);
