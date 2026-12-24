/** Вопрос, ответ, шутка и подсказка не наезжают друг на друга ни в одной загадке и ни в одной реплике об исходе.
 *  Запуск: bun run build && bun test/fit.e2e.ts [папка для снимков]. Порт 2094, клипы не нужны */
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium } from "playwright-core";
import { MOVIES, REVIEWS } from "../server/questions.ts";
import { REACTIONS } from "../server/reactions.ts";

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const data = mkdtempSync(`${tmpdir()}/fit-`);
for (const f of ["clips", "karaoke"]) mkdirSync(`${data}/${f}`);
const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: "2094", VOICE_URL: "http://127.0.0.1:9" };
const server = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
for (let i = 0; i < 100 && !(await fetch("http://127.0.0.1:2094").catch(() => null)); i++) await Bun.sleep(100);
const browser = await chromium.launch({ channel: "chrome", args: ["--no-proxy-server"] });
const cards = [
  ...(["Угадайте фильм", "Угадайте покупку"] as const).flatMap((kind) =>
    (kind === "Угадайте фильм" ? MOVIES : REVIEWS).flatMap(([answer, text, note]) => {
      const re = REACTIONS[`${kind}:${answer}`];
      return [
        { phase: "answer", text, answer, note },
        ...[re?.none, re?.hit].filter(Boolean).map((x) => ({ phase: "react", text, answer, note: x! })),
      ];
    }),
  ),
  // Свои вопросы гостей: самые длинные, какие можно вписать
  { phase: "answer", text: "Кто из нас однажды ".repeat(12).slice(0, 220), answer: "Дядя Валера ".repeat(8), note: "" },
];
let failed = 0;
try {
  const tv = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await tv.goto("http://127.0.0.1:2094/tv?new");
  await tv.waitForTimeout(800);
  const bad = await tv.evaluate((list) => {
    const $ = (id: string) => document.getElementById(id)!;
    $("tv").classList.remove("idle", "film", "art");
    $("tv").dataset.m = "game";
    const game = $("game");
    game.querySelector("header span")!.textContent = "Оливье 1 : 1 Шуба";
    const foot = game.querySelector("footer")!;
    foot.textContent = "Какая команда угадала? Отметьте на телефоне";
    const out: string[] = [];
    list.forEach((c, k) => {
      const size = k === list.length - 1 ? "long" : c.text.length > 100 ? "wordy" : "";
      game.className = `${c.phase} ${size}`;
      $("ask").textContent = c.text;
      $("ans").textContent = c.answer;
      $("note").textContent = c.note;
      const seen = [$("ask"), $("ans"), $("note"), foot].filter((e) => e.offsetHeight);
      const boxes = seen.map((e) => e.getBoundingClientRect());
      if (boxes.some((b, i) => i && b.top < boxes[i - 1]!.bottom - 1)) out.push(`${c.phase}: ${c.answer}`);
    });
    return out;
  }, cards);
  failed = bad.length;
  console.log(
    failed ? `FAIL наехало ${failed}: ${bad.slice(0, 12).join("; ")}` : `  ok ${cards.length} кадров без наездов`,
  );
  if (shots) {
    const c = cards.find((x) => x.text.startsWith("Я дверной замок"))!;
    await tv.evaluate((c) => {
      document.getElementById("game")!.className = `answer ${c.text.length > 100 ? "wordy" : ""}`;
      for (const [id, x] of [
        ["ask", c.text],
        ["ans", c.answer],
        ["note", c.note],
      ] as const)
        document.getElementById(id)!.textContent = x;
    }, c);
    await tv.screenshot({ path: `${shots}/fit.png` });
  }
} finally {
  await browser.close();
  server.kill();
  await server.exited;
  rmSync(data, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
