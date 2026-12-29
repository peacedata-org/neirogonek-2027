/** «Нейросеть сошла с ума» в настоящем браузере: вся игра с пульта и клавиатуры. Снимки со спойлерами. */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium } from "playwright-core";
import { ART } from "../server/art.ts";
import { TILES } from "../tiles.ts";
import { PORT } from "./port.ts";

const near = `${import.meta.dir}/../../data`;
const REAL = process.env.HOME_DATA ?? (existsSync(near) ? near : `${process.env.HOME}/code/new-2027/data`);
const data = mkdtempSync(`${tmpdir()}/art-e2e-`);
const shots = process.argv[2] ?? "/tmp/shots-art";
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
  const tv = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  tv.on("pageerror", (e) => errors.push(e.message));
  const sent: string[] = [];
  const loaded: string[] = [];
  const listen = (page: typeof tv) =>
    page.on("websocket", (ws) => ws.on("framereceived", (f) => sent.push(String(f.payload))));
  listen(tv);
  tv.on("response", (r) => {
    if (r.url().includes("/art/") && r.ok()) loaded.push(r.url().split("/art/")[1]!);
  });
  await tv.goto(`${base}/tv?new`);
  await tv.waitForTimeout(600);
  const room = readdirSync(`${data}/rooms`)[0]!.replace(".json", "");
  const r = await (await browser.newContext({ viewport: { width: 390, height: 780 } })).newPage();
  await r.addInitScript(() => localStorage.setItem("taught", "1"));
  r.on("pageerror", (e) => errors.push(`пульт: ${e.message}`));
  listen(r);
  await r.goto(`${base}/remote#${room}`);
  await tv.keyboard.press("Enter");
  await tv.waitForTimeout(4600);
  await tv.keyboard.press("Escape");
  const at = TILES.findIndex((t) => t.game === "art");
  for (let i = 0; i < Math.floor(at / 3); i++) await tv.keyboard.press("ArrowDown");
  for (let i = 0; i < at % 3; i++) await tv.keyboard.press("ArrowRight");
  await tv.keyboard.press("Enter");
  await tv.waitForTimeout(500);
  await tv.keyboard.press("Enter"); // правила поняли
  await tv.locator("#pic").waitFor({ state: "visible" });
  await tv.waitForTimeout(700);
  type Q = { answer: string; note: string; picture: string };
  const file = Bun.file(`${data}/rooms/${room}.json`);
  const game = async () => ((await file.json()) as { game: { list: Q[]; phase: string; score: number[] } }).game;
  let g = await game();
  check("восемь картин", g.list.length === 8 && g.list.every((q) => q.picture));
  /** Ничего не вылезает из кадра и не налезает на соседей */
  const fits = () =>
    tv.evaluate(() => {
      const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const seen = ["#pic", "#ask", "#ans", "#note", "#game footer"]
        .map(box)
        .filter((b) => b.height > 0 && b.width > 0);
      const pic = box("#pic");
      return (
        pic.width > innerWidth * 0.5 &&
        seen.every((b) => b.bottom <= innerHeight && b.right <= innerWidth) &&
        seen.every((b, i) => !i || b.top >= seen[i - 1]!.bottom - 2)
      );
    });
  for (let i = 0; i < 8; i++) {
    const q = g.list[i]!;
    const size = i % 2 ? { width: 1280, height: 720 } : { width: 1920, height: 1080 };
    await tv.setViewportSize(size);
    const ready = ([name, step]: [string, string]) => {
      const img = document.querySelector<HTMLImageElement>("#pic")!;
      const foot = document.querySelector("#game footer")!.textContent!;
      return img.src.endsWith(name) && img.complete && img.naturalWidth === 1280 && foot.startsWith(step);
    };
    await tv.waitForFunction(ready, [q.picture, `Вопрос ${i + 1} `] as [string, string], { timeout: 5000 });
    await tv.waitForTimeout(400);
    const leak = sent.find((x) => {
      // Песня в эфире может называться так же, как картина: «Миллион алых роз». Это не подсказка
      const { song: _, next: __, ...view } = JSON.parse(x) as Record<string, unknown>;
      const v = view.game as { step: number; phase: string } | undefined;
      const rest = JSON.stringify(view);
      return v?.step === i && v.phase === "ask" && (rest.includes(q.answer) || rest.includes(q.note));
    });
    const shown = await tv.locator("#ans").innerText();
    const why = [leak && `«${q.answer}» прислал сервер: ${leak.slice(0, 200)}`, shown && `на экране «${shown}»`];
    check([`${i + 1} ответ не утёк`, ...why.filter(Boolean)].join(", "), !leak && !shown);
    const want = g.list.slice(0, i + 2).map((x) => x.picture);
    check(`${i + 1} загружены только эта и следующая`, [...new Set(loaded)].join() === want.join());
    check(`${i + 1} вопрос помещается`, await fits());
    await tv.screenshot({ path: `${shots}/${i + 1}a-${size.width}.png` });
    if (i === 0) await r.screenshot({ path: `${shots}/remote.png` });
    if (i % 2) await r.click("#open", { delay: 650 });
    else await tv.keyboard.press("Enter");
    await tv.waitForFunction((x) => document.querySelector("#ans")!.textContent === x, q.answer, { timeout: 5000 });
    await tv.waitForTimeout(300);
    check(`${i + 1} ответ и шутка помещаются`, (await tv.locator("#note").innerText()) === q.note && (await fits()));
    await tv.screenshot({ path: `${shots}/${i + 1}b-${size.width}.png` });
    if (i < 2) {
      // Все подписи по очереди, а не только выпавшие в этой игре
      const put = (x: { answer: string; note: string }) => {
        document.querySelector("#ans")!.textContent = x.answer;
        document.querySelector("#note")!.textContent = x.note;
      };
      const bad: string[] = [];
      for (const p of ART) {
        await tv.evaluate(put, p);
        if (!(await fits())) bad.push(p.file);
      }
      check(`все ответы помещаются на ${size.width} ${bad.join()}`, !bad.length);
      await tv.evaluate(put, q);
    }
    if (i % 2) await r.click('#who [data-x="1"]', { delay: 650 });
    else await tv.keyboard.press("ArrowLeft");
    await tv.waitForTimeout(300);
    check(`${i + 1} реплика об исходе помещается`, await fits());
    await tv.keyboard.press("Enter");
  }
  await tv.waitForTimeout(600);
  check("каждая картина скачана один раз", loaded.length === 8);
  g = await game();
  check("итоги: ничья, картина убрана", g.phase === "end" && g.score.join() === "4,4");
  check("в итогах картины нет", !(await tv.locator("#pic").isVisible()));
  await tv.screenshot({ path: `${shots}/end.png` });
  const head = await fetch(`${base}/art/p01.webp`);
  check("картины отдаются с кэшем", /max-age=\d{4,}/.test(head.headers.get("cache-control") ?? ""));
} finally {
  await browser.close();
  server.kill();
  await server.exited;
  rmSync(data, { recursive: true, force: true });
}
check(`ошибок на страницах нет ${errors.join("; ")}`, !errors.length);
process.exit(failed ? 1 : 0);
