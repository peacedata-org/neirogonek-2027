/** Потерянный пульт и передача: телевизор, клавиатура и телефон в настоящем браузере. */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium, type Locator } from "playwright-core";
import { selectTile } from "./menu.ts";
import { PORT } from "./port.ts";

const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const data = mkdtempSync(`${tmpdir()}/pair-`);
const shots = process.argv[2] ?? "/tmp/shots";
mkdirSync(shots, { recursive: true });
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
/** Появился или спрятался. Не дождались: false, и проверка падает своей строкой */
const turned = (what: Locator, state: "visible" | "hidden" | "attached", timeout = 10_000) =>
  what.waitFor({ state, timeout }).then(
    () => true,
    () => false,
  );
const seen = (what: Locator) => turned(what, "visible");
const gone = (what: Locator) => turned(what, "hidden");
/** Шаг на пути к проверке: своей строки у него нет, пока он не сорвался */
const step = async (what: string, done: Promise<boolean>) => {
  if (!(await done)) check(`не дождались: ${what}`, false);
};
/** Файл вечера пишется не сразу, а во время записи может и не прочитаться */
async function until(ok: () => boolean | Promise<boolean>, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(50))
    if (
      await Promise.resolve()
        .then(ok)
        .catch(() => false)
    )
      return true;
  return false;
}
const errors: string[] = [];
const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server"] });
try {
  const tv = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  tv.on("pageerror", (e) => errors.push(e.message));
  await tv.goto(`${base}/tv?new`);
  await step("код на стартовом экране", seen(tv.locator("#hello .codes:not(:empty)")));
  const files = () =>
    (existsSync(`${data}/rooms`) ? readdirSync(`${data}/rooms`) : []).filter((f) => f.endsWith(".json"));
  await step(
    "файл вечера",
    until(() => files().length > 0),
  );
  const room = files()[0]!.replace(".json", "");
  const phone = async () => {
    const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await page.addInitScript(() => localStorage.setItem("taught", "1"));
    page.on("pageerror", (e) => errors.push(`пульт: ${e.message}`));
    await page.goto(`${base}/remote#${room}`);
    return page;
  };
  const code = tv.locator("#hello .qr");
  const lost = await phone();
  check("пульт на связи, код спрятан", await gone(code));
  await tv.keyboard.press("ArrowRight");
  await tv.screenshot({ path: `${shots}/pair-hello.png` });
  await tv.keyboard.press("Enter");
  check("стрелка и ОК на старте показывают код, эфир не начался", await seen(code));
  await phone();
  check("новый телефон подключился, код спрятался", await gone(code));
  await tv.keyboard.press("r");
  check("клавиша R показывает код", await seen(code));
  await tv.keyboard.press("r");
  await step("клавиша R прячет код", gone(code)); // иначе щелчок по кнопке его закроет, а не откроет
  await tv.locator("#again").click();
  check("кнопка работает и мышью", await seen(code));
  await tv.keyboard.press("Enter");
  // Заставка включается, только когда ответит сервер. Аркадий здоровается сразу после неё
  await step("заставка", turned(tv.locator("#ident.on"), "attached"));
  await step("конец заставки", gone(tv.locator("#ident.on")));
  await step("приветствие", turned(tv.locator("#tv.talk"), "attached"));
  await tv.keyboard.press("Escape");
  await step("меню", seen(tv.locator("#menu")));
  await tv.keyboard.press("ArrowUp");
  await tv.keyboard.press("ArrowRight");
  await step("выбор на кнопке под плитками", seen(tv.locator("#pair.on")));
  await tv.screenshot({ path: `${shots}/pair-menu.png` });
  await tv.keyboard.press("Enter");
  check("кнопка под плитками и ОК показывают код", await seen(tv.locator("#code")));
  await tv.screenshot({ path: `${shots}/pair-code.png` });
  const r = await phone();
  check("подключился новый пульт, код убран", await gone(tv.locator("#code")));
  // Между подключением и плитками передач есть строка «Вопросы от своих».
  await tv.keyboard.press("ArrowUp");
  await tv.locator("#collect.on").waitFor();
  await tv.keyboard.press("ArrowUp");
  await selectTile(tv, "missions");
  await tv.keyboard.press("Enter");
  check("передача открылась", await seen(tv.locator("#story h1")));
  await tv.screenshot({ path: `${shots}/story.png` });
  await r.screenshot({ path: `${shots}/story-remote.png` });
  await r.locator('[data-t="more"]').click();
  await r.locator("#toGuests").click();
  await r.screenshot({ path: `${shots}/guests.png` });
  await r.locator('[data-t="music"]').click();
  await r.locator("#tune").click();
  await r.locator("#moods button", { hasText: "Танцы" }).click();
  await r.locator("#moods button", { hasText: "Поём хором" }).click();
  await r.locator("#lang button", { hasText: "Русские" }).click();
  await r.locator("[data-no='настр:рок']").click();
  const taste = async () =>
    ((await Bun.file(`${data}/rooms/${room}.json`).json()) as { taste: Record<string, number> }).taste;
  check(
    "настроения, язык и запрет выбираются",
    await until(async () => {
      const now = await taste();
      return now["настр:танцы"] === 1 && now["настр:хором"] === 1 && now["язык:ru"] === 1 && now["настр:рок"] === -1;
    }),
  );
  await r.screenshot({ path: `${shots}/tune.png` });
  await r.locator("#tuned").click();
  await r.screenshot({ path: `${shots}/tuned.png` });
  await r.locator("#tune").click();
  await r.locator("#wipe").click();
  check("настройка сбрасывается", await until(async () => !Object.keys(await taste()).length));
  await r.locator("#tuned").click();
  await r.locator('[data-t="screen"]').click();
  await r.locator("#stop").click();
  check("передачу можно закончить с телефона", await seen(tv.locator("#menu")));
  await tv.keyboard.press("Escape");
  await step("клип после меню", turned(tv.locator('#tv[data-m="clip"]'), "attached"));
  await tv.mouse.move(600, 300);
  await tv.mouse.move(640, 320);
  await tv.locator("#again2").click();
  check("во время клипа код открывается мышью", await seen(tv.locator("#code")));
  await tv.screenshot({ path: `${shots}/pair-mouse.png` });
  await r.locator('[data-t="home"]').click();
  await r.locator('.ava[data-open="host"]').click();
  const said = async () =>
    (await Bun.file(`${data}/rooms/${room}.json`).json()) as { sayn: number; facts: { text: string }[] };
  const before = await said();
  await r.locator("#text").fill("Вега печёт пирог с вишней");
  await r.locator("#whisper").click();
  await r.waitForTimeout(500);
  const after = await said();
  check(
    "прошептали: запомнил",
    after.facts.some((f) => f.text === "Вега печёт пирог с вишней"),
  );
  check("и промолчал", after.sayn === before.sayn && !(await tv.locator("#tv.think").count()));
  await r.screenshot({ path: `${shots}/whisper.png` });
  await lost.close();
  check("ошибок на страницах нет", !errors.length);
  if (errors.length) console.log(errors);
} finally {
  await browser.close();
  server.kill();
  await server.exited;
  rmSync(data, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
