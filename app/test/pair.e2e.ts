/** Потерянный пульт и передача: телевизор, клавиатура и телефон в настоящем браузере. */
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium } from "playwright-core";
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
const errors: string[] = [];
const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server"] });
try {
  const tv = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  tv.on("pageerror", (e) => errors.push(e.message));
  await tv.goto(`${base}/tv?new`);
  await tv.waitForTimeout(600);
  const room = readdirSync(`${data}/rooms`)[0]!.replace(".json", "");
  const phone = async () => {
    const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await page.addInitScript(() => localStorage.setItem("taught", "1"));
    page.on("pageerror", (e) => errors.push(`пульт: ${e.message}`));
    await page.goto(`${base}/remote#${room}`);
    await page.waitForTimeout(500);
    return page;
  };
  const code = tv.locator("#hello .qr");
  const lost = await phone();
  check("пульт на связи, код спрятан", !(await code.isVisible()));
  await tv.keyboard.press("ArrowRight");
  await tv.screenshot({ path: `${shots}/pair-hello.png` });
  await tv.keyboard.press("Enter");
  await tv.waitForTimeout(300);
  check("стрелка и ОК на старте показывают код, эфир не начался", await code.isVisible());
  await phone();
  check("новый телефон подключился, код спрятался", !(await code.isVisible()));
  await tv.keyboard.press("r");
  await tv.waitForTimeout(300);
  check("клавиша R показывает код", await code.isVisible());
  await tv.keyboard.press("r");
  await tv.waitForTimeout(300);
  await tv.locator("#again").click();
  await tv.waitForTimeout(300);
  check("кнопка работает и мышью", await code.isVisible());
  await tv.keyboard.press("Enter");
  await tv.waitForTimeout(4600);
  await tv.keyboard.press("Escape");
  await tv.keyboard.press("ArrowUp");
  await tv.keyboard.press("ArrowRight");
  await tv.waitForTimeout(300);
  await tv.screenshot({ path: `${shots}/pair-menu.png` });
  await tv.keyboard.press("Enter");
  await tv.waitForTimeout(300);
  check("кнопка под плитками и ОК показывают код", await tv.locator("#code").isVisible());
  await tv.screenshot({ path: `${shots}/pair-code.png` });
  const r = await phone();
  check("подключился новый пульт, код убран", !(await tv.locator("#code").isVisible()));
  // Между подключением и плитками передач есть строка «Вопросы от своих».
  await tv.keyboard.press("ArrowUp");
  await tv.locator("#collect.on").waitFor();
  await tv.keyboard.press("ArrowUp");
  await selectTile(tv, "missions");
  await tv.keyboard.press("Enter");
  await tv.waitForTimeout(2500);
  check("передача открылась", await tv.locator("#story h1").isVisible());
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
  await r.waitForTimeout(400);
  await r.screenshot({ path: `${shots}/tune.png` });
  const taste = async () =>
    ((await Bun.file(`${data}/rooms/${room}.json`).json()) as { taste: Record<string, number> }).taste;
  const now = await taste();
  check(
    "настроения, язык и запрет выбираются",
    now["настр:танцы"] === 1 && now["настр:хором"] === 1 && now["язык:ru"] === 1 && now["настр:рок"] === -1,
  );
  await r.locator("#tuned").click();
  await r.screenshot({ path: `${shots}/tuned.png` });
  await r.locator("#tune").click();
  await r.locator("#wipe").click();
  await r.waitForTimeout(300);
  check("настройка сбрасывается", !Object.keys(await taste()).length);
  await r.locator("#tuned").click();
  await r.locator('[data-t="screen"]').click();
  await r.locator("#stop").click();
  await tv.waitForTimeout(300);
  check("передачу можно закончить с телефона", await tv.locator("#menu").isVisible());
  await tv.keyboard.press("Escape");
  await tv.waitForTimeout(1200);
  await tv.mouse.move(600, 300);
  await tv.mouse.move(640, 320);
  await tv.locator("#again2").click();
  await tv.waitForTimeout(300);
  await tv.screenshot({ path: `${shots}/pair-mouse.png` });
  check("во время клипа код открывается мышью", await tv.locator("#code").isVisible());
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
