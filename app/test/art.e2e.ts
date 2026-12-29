/** «Нейросеть сошла с ума» в настоящем браузере: вся игра с пульта и клавиатуры.
 *  Снимки со спойлерами: SHEETS=1 bun run test art. Сами снимаются только после поломки */
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium, type Page } from "playwright-core";
import { ART } from "../server/art.ts";
import { makeQuiz, type Question, reaction, viewGame } from "../server/game.ts";
import { selectTile } from "./menu.ts";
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
/** Кадр для глаз: по просьбе или когда что-то уже сломалось */
async function snap(page: Page, name: string) {
  if (process.env.SHEETS || failed) await page.screenshot({ path: `${shots}/${name}.png` });
}
/** Реплики об исходе ко всем картинам: никто, «Оливье» и обе команды */
const remarks = () => {
  const quiz = makeQuiz([], new Map());
  const all = new Map<string, Question>();
  while (all.size < ART.length) for (const q of quiz("art", [...all.keys()], Math.random)) all.set(q.id, q);
  return [...all.values()].flatMap((q) =>
    ([-1, 0, 2] as const).map((team) => {
      const g = { name: "art" as const, list: [q], i: 0, score: [1, 1] as [number, number] };
      const react = reaction({ ...g, phase: "answer" }, team);
      return { file: `${q.picture} ${team}`, answer: q.answer, note: viewGame({ ...g, phase: "react", react }).note! };
    }),
  );
};
/** Настоящая беда экрана, а не проверки: «Угадали все!» и длинная реплика дают четвёртую строку, она заходит
 *  на низ картины на 1,4rem. Больше SLACK (в rem) не прощаем: пятая строка уже поломка.
 *  Реплику укоротили или поправили вёрстку: строку отсюда убираем */
const KNOWN = ["p02.webp 2", "p05.webp 2", "p15.webp 2"];
const SLACK = 1.6;
/** Вечер, который уже идёт и стоит в меню: страница, открытая посреди него, заставку канала не играет.
 *  Начинает его второй экран. Закрыть его надо, когда страница подключится */
async function evening(room: string) {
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
  return ws;
}
const errors: string[] = [];
// Нажатия до первого звука здесь нет: без разрешения Chrome первая стрелка ушла бы на включение звука
const args = ["--no-proxy-server", "--autoplay-policy=no-user-gesture-required"];
const browser = await chromium.launch({ channel: "chrome", args });
try {
  const tv = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  tv.on("pageerror", (e) => errors.push(e.message));
  const sent: string[] = [];
  const loaded: string[] = [];
  const asked: string[] = [];
  const listen = (page: typeof tv) =>
    page.on("websocket", (ws) => ws.on("framereceived", (f) => sent.push(String(f.payload))));
  listen(tv);
  tv.on("request", (r) => {
    if (r.url().includes("/art/")) asked.push(r.url().split("/art/")[1]!);
  });
  tv.on("response", (r) => {
    if (r.url().includes("/art/") && r.ok()) loaded.push(r.url().split("/art/")[1]!);
  });
  const room = crypto.randomUUID().replaceAll("-", "").slice(0, 16);
  const starter = await evening(room);
  await tv.addInitScript((id) => localStorage.setItem("room", id), room);
  const joined = tv.waitForEvent("websocket", (ws) => ws.url().includes("/live?as=tv"));
  await tv.goto(`${base}/tv`);
  const line = await joined;
  await tv.locator("#tv[data-m=menu] #tiles .tile.on").waitFor();
  const alone = line.waitForEvent(
    "framereceived",
    (f) => (JSON.parse(String(f.payload)) as { tvs?: number }).tvs === 1,
  );
  starter.close();
  await alone;
  const r = await (await browser.newContext({ viewport: { width: 390, height: 780 } })).newPage();
  await r.addInitScript(() => localStorage.setItem("taught", "1"));
  r.on("pageerror", (e) => errors.push(`пульт: ${e.message}`));
  listen(r);
  await r.goto(`${base}/remote#${room}`);
  await selectTile(tv, "art");
  await tv.keyboard.press("Enter");
  await tv.locator("#game.rules").waitFor();
  await tv.keyboard.press("Enter"); // правила поняли
  await tv.locator("#pic").waitFor({ state: "visible" });
  type Q = { answer: string; note: string; picture: string };
  type Game = { list: Q[]; phase: string; score: number[] };
  /** Игра из файла комнаты. Он пишется чуть позже, чем меняется экран: ждём в нём нужной фазы */
  const game = async (phase: string) => {
    for (let i = 0; ; i++) {
      const file = Bun.file(`${data}/rooms/${room}.json`);
      const { game: g } = (await file.json().catch(() => ({}))) as { game?: Game | null };
      if (g?.phase === phase) return g;
      if (i > 50) throw new Error(`В файле комнаты нет фазы ${phase}, там ${g?.phase}`);
      await Bun.sleep(100);
    }
  };
  let g = await game("ask");
  check("восемь картин", g.list.length === 8 && g.list.every((q) => q.picture));
  /** Подписи, с которыми что-то вылезает из кадра или налезает на соседей. Ставит их по очереди, null: как есть.
   *  slack: сколько rem наложения прощаем */
  const tight = (list: ({ file: string; answer: string; note: string } | null)[], slack = 0) =>
    tv.evaluate(
      async ([list, slack]) => {
        const node = (s: string) => document.querySelector(s)!;
        const box = (s: string) => node(s).getBoundingClientRect();
        const bad: string[] = [];
        await document.fonts.ready; // запасной шрифт переносит строки иначе
        for (const x of list) {
          if (x) {
            node("#ans").textContent = x.answer;
            node("#note").textContent = x.note;
            // Так же, как drawGame в web/tv.ts
            node("#game").classList.toggle("dense", x.answer.length > 90 || x.note.length > 215);
            await Promise.resolve(); // часть оформления выбирает MutationObserver
          }
          const seen = ["#pic", "#ask", "#ans", "#note", "#game footer"]
            .map(box)
            .filter((b) => b.height > 0 && b.width > 0);
          const ok =
            box("#pic").width > innerWidth * 0.5 &&
            seen.every((b) => b.bottom <= innerHeight && b.right <= innerWidth) &&
            seen.every((b, i) => !i || b.top >= seen[i - 1]!.bottom - 2 - (slack * innerWidth) / 100);
          if (!ok) {
            const edges = seen.map((b) => [b.top, b.bottom].map(Math.round).join("–"));
            bad.push(`${x ? x.file : "кадр"} (по вертикали: ${edges.join(", ")})`);
          }
        }
        return bad;
      },
      [list, slack] as const,
    );
  const fits = async () => !(await tight([null])).length;
  const answers = ART.map(({ file, answer, note }) => ({ file, answer, note }));
  const lines = remarks();
  for (let i = 0; i < 8; i++) {
    const q = g.list[i]!;
    // Паузы и снимки только на первых картинах. Вёрстка меряется на всех: у подписей нет анимации, ждать нечего
    const deep = i < 3;
    const size = i % 2 ? { width: 1280, height: 720 } : { width: 1920, height: 1080 };
    await tv.setViewportSize(size);
    const ready = ([name, step]: [string, string]) => {
      const img = document.querySelector<HTMLImageElement>("#pic")!;
      const foot = document.querySelector("#game footer")!.textContent!;
      return img.src.endsWith(name) && img.complete && img.naturalWidth === 1280 && foot.startsWith(step);
    };
    await tv.waitForFunction(ready, [q.picture, `Вопрос ${i + 1} `] as [string, string], { timeout: 5000 });
    const want = g.list.slice(0, i + 2).map((x) => x.picture);
    for (let k = 0; k < 50 && loaded.length < want.length; k++) await tv.waitForTimeout(100);
    if (deep) await tv.waitForTimeout(400); // лишняя картина успела бы приехать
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
    check(`${i + 1} вопрос помещается`, await fits());
    if (deep) await snap(tv, `${i + 1}a-${size.width}`);
    if (i === 0) await snap(r, "remote");
    if (i === 1) await r.click("#open", { delay: 650 });
    else await tv.keyboard.press("Enter");
    await tv.waitForFunction((x) => document.querySelector("#ans")!.textContent === x, q.answer, { timeout: 5000 });
    check(`${i + 1} ответ и шутка помещаются`, (await tv.locator("#note").innerText()) === q.note && (await fits()));
    if (deep) await snap(tv, `${i + 1}b-${size.width}`);
    if (i < 2) {
      // Все подписи по очереди, а не только выпавшие в этой игре
      const bad = await tight(answers);
      check(`все ответы помещаются на ${size.width} ${bad.join()}`, !bad.length);
      await tight([{ file: q.picture, answer: q.answer, note: q.note }]);
    }
    if (i === 1) await r.click('#who [data-x="1"]', { delay: 650 });
    else await tv.keyboard.press(i % 2 ? "ArrowRight" : "ArrowLeft");
    await tv.locator("#game.react").waitFor({ timeout: 5000 });
    check(`${i + 1} реплика об исходе помещается`, await fits());
    if (i < 2) {
      const all = await tight(lines);
      const known = (x: string) => KNOWN.some((k) => x.startsWith(`${k} `));
      const worse = await tight(
        lines.filter((x) => KNOWN.includes(x.file)),
        SLACK,
      );
      const bad = [...all.filter((x) => !known(x)), ...worse];
      if (all.some(known)) console.log(`      известное наложение на ${size.width}: ${all.filter(known).join()}`);
      const cured = KNOWN.filter((k) => !all.some((x) => x.startsWith(`${k} `)));
      if (cured.length) console.log(`      наложения на ${size.width} больше нет, убрать из KNOWN: ${cured.join()}`);
      check(`все реплики об исходе помещаются на ${size.width} ${bad.join()}`, !bad.length);
      if (bad.length) {
        const first = lines.find((x) => bad[0]!.startsWith(x.file))!;
        await tight([first]);
        await snap(tv, `react-${size.width}`);
      }
    }
    // В конце шага, а не в начале: лишняя картина попалась бы, даже если её запросили с опозданием
    const only = [loaded, asked].every((x) => [...new Set(x)].join() === want.join());
    check(`${i + 1} загружены только эта и следующая`, only);
    await tv.keyboard.press("Enter");
  }
  await tv.locator("#game.end").waitFor({ timeout: 5000 });
  await tv.waitForTimeout(600);
  check("каждая картина скачана один раз", loaded.length === 8);
  g = await game("end");
  check("итоги: ничья, картина убрана", g.score.join() === "4,4");
  check("в итогах картины нет", !(await tv.locator("#pic").isVisible()));
  await snap(tv, "end");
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
