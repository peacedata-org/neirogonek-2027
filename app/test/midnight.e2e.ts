/** Настоящая полночь: сервер верит, что сейчас 31 декабря, телевизоры в разных бедах. Скучное ожидание проматываем, а
 *  сама полночь от студии до опоздавших идёт в настоящем времени.
 *  Запуск: bun run test midnight. Запись-заглушку делает сам, программу ready.ts проверяет ready.spec.ts */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { type BrowserContext, chromium, type Page } from "playwright-core";
import { agree } from "./sure.ts";
import { EVE_LINES, type Rec } from "../server/parts/midnight-plan.ts";
import { Voice } from "../server/voice.ts";
import { refuse, sounded } from "./refuse.ts";
import type { View } from "../shared.ts";
import { PORT } from "./port.ts";

const near = `${import.meta.dir}/../../data`;
const REAL = process.env.HOME_DATA ?? (existsSync(near) ? near : `${process.env.HOME}/code/new-2027/data`);
const shots = process.argv[2] ?? "/tmp/shots-midnight";
mkdirSync(shots, { recursive: true });
const T = Date.UTC(2026, 11, 31, 21);
/** Запись короткая: полночь на 15-й секунде, конец через полминуты после неё. Ближе к началу полночь не ставим: странице
 *  нужно время догнать часы. Раньше не кончаем: во время записи заходят опоздавшие */
const MARK = 15;
const END = MARK + 30;
/** За сколько до полуночи запускается сервер. Про запас телевизор качает, только если до записи больше минуты.
 *  Остальное уходит на подготовку экранов, а лишнее проматываем */
const BEFORE = 100_000;

let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : JSON.stringify(more));
}
const run = async (cmd: string[]) => {
  const p = Bun.spawn(cmd, { stdout: "ignore", stderr: "inherit" });
  if (await p.exited) throw new Error(cmd.join(" "));
};
const made = mkdtempSync(`${tmpdir()}/eve-stub-`);
/** Такой же файл, как после ready.ts: кодеки, ключевые кадры, и кончается ровно там, где кончаем показ */
const film = (async () => {
  const from = "-f lavfi -i testsrc=s=640x360:r=25 -f lavfi -i sine=f=440:r=44100";
  const picture = "-c:v libx264 -preset veryfast -profile:v main -level 3.1 -pix_fmt yuv420p -g 50 -sc_threshold 0";
  const sound = "-c:a aac -b:a 128k -ar 44100 -ac 2 -movflags +faststart";
  await run(["ffmpeg", ...`-v error -y ${from} -t ${END} ${picture} ${sound}`.split(" "), `${made}/stub.mp4`]);
})();
/** Кладёт запись на ходу так же, как ready.ts: сначала файл, потом описание, и оба разом */
function lay(data: string, test: boolean) {
  const id = "mn-eve-stub";
  const { size } = Bun.file(`${made}/stub.mp4`);
  const rec: Rec = { id, year: 2027, size, mark: MARK, end: END, gain: 1, source: "Запись обращения", test };
  const put = (name: string, write: (file: string) => void) => {
    write(`${data}/${name}.tmp`);
    renameSync(`${data}/${name}.tmp`, `${data}/${name}`);
  };
  mkdirSync(`${data}/midnight`, { recursive: true });
  put(`clips/${id}.mp4`, (f) => copyFileSync(`${made}/stub.mp4`, f));
  put(`midnight/${test ? "test" : "current"}.json`, (f) => writeFileSync(f, JSON.stringify(rec)));
}

async function studio(port: number, shifted: boolean) {
  const data = mkdtempSync(`${tmpdir()}/eve-`);
  mkdirSync(`${data}/clips`);
  for (const f of readdirSync(`${REAL}/clips`))
    if (f.endsWith(".mp4")) symlinkSync(`${REAL}/clips/${f}`, `${data}/clips/${f}`);
  symlinkSync(`${REAL}/karaoke`, `${data}/karaoke`);
  for (const f of ["loudness", "still", "keyframes"])
    await Bun.write(`${data}/${f}.json`, Bun.file(`${REAL}/${f}.json`));
  // Голос короткий, чтобы не ждать: ровно секунда на реплику
  const voice = new Voice(`${data}/voice`);
  mkdirSync(`${data}/phrases`);
  const tone = "-v error -f lavfi -i sine=f=220:d=1 -b:a 64k -ar 44100".split(" ");
  await run(["ffmpeg", ...tone, `${data}/one.mp3`]);
  for (const x of EVE_LINES) await Bun.write(`${data}/phrases/${voice.name(x)}.mp3`, Bun.file(`${data}/one.mp3`));
  const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: String(port), VOICE_URL: "http://127.0.0.1:9", NOW_IS: "" };
  env.NOW_IS = String(T - (shifted ? BEFORE : 60 * 60_000));
  const cmd = ["bun", "--preload", "./test/midnight-clock.ts", "server/index.ts"];
  const born = Date.now();
  let moved = () => {};
  const server = Bun.spawn(cmd, { cwd: `${import.meta.dir}/..`, env, stdout: "ignore", ipc: () => moved() });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 80 && !(await fetch(base).catch(() => null)); i++) await Bun.sleep(100);
  // Точное время берём у самого сервера, как телевизор
  const probe = new WebSocket(`ws://127.0.0.1:${port}/live?room=0123456789abcdef`);
  let ahead = await new Promise<number>((ok) => {
    probe.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as { type: string; now?: number };
      if (m.type === "ping") ok(m.now! - Date.now());
    };
  });
  probe.close();
  /** Переводит часы сервера вперёд. Свои двигаем, только когда он ответил: иначе разойдёмся */
  const jump = async (ms: number) => {
    const done = new Promise<boolean>((ok) => (moved = () => ok(true)));
    server.send({ jump: ms });
    if (!(await Promise.race([done, Bun.sleep(10_000).then(() => false)]))) throw new Error("сервер не перевёл часы");
    ahead += ms;
  };
  return { data, base, server, born, jump, now: () => Date.now() + ahead };
}
type Studio = Awaited<ReturnType<typeof studio>>;
const errors: string[] = [];

async function screen(s: Studio, ctx: BrowserContext, id = "", ...init: (() => void)[]) {
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  // Переводим и часы телевизора. Иначе около конца каждого часа trueZone примет разницу с
  // настоящим временем за вручную подведённый пояс. У спешащего экрана ниже добавятся ещё три минуты.
  await page.addInitScript((offset) => {
    const real = Date.now;
    Date.now = () => real() + offset;
  }, s.now() - Date.now());
  for (const f of init) await page.addInitScript(f);
  if (id) await page.addInitScript((x) => localStorage.setItem("room", x), id);
  const views: View[] = [];
  /** Время сервера, которое страница услышала */
  const pings: number[] = [];
  let cut = false;
  const drop: (() => void)[] = [];
  await page.routeWebSocket(/\/live/, (ws) => {
    if (cut) return void ws.close();
    const up = ws.connectToServer();
    drop.push(() => void ws.close().catch(() => {}));
    up.onMessage((m) => {
      const v = JSON.parse(String(m)) as View | { type: "ping"; now?: number };
      if (v.type === "state") views.push(v);
      else if (v.type === "ping" && v.now) pings.push(v.now);
      ws.send(m);
    });
  });
  await page.goto(`${s.base}/tv${id ? "" : "?new"}`);
  await page.waitForFunction(
    () => document.querySelector("#hello .codes")!.textContent || document.querySelector("#tv:not(.idle)"),
  );
  const room = await page.evaluate(() => localStorage.getItem("room")!);
  const phone = new WebSocket(`${s.base.replace("http", "ws")}/live?room=${room}&me=0123456789abcdef`);
  await new Promise((ok) => (phone.onopen = ok));
  return {
    page,
    room,
    views,
    pings,
    act: (a: string, x?: string | number) => phone.send(JSON.stringify({ do: { a, x } })),
    async net(on: boolean) {
      cut = !on;
      await ctx.setOffline(!on);
      if (!on) for (const f of drop.splice(0)) f();
    },
    last: () => views[views.length - 1]!,
  };
}
type Screen = Awaited<ReturnType<typeof screen>>;
const look = (page: Page) =>
  page.evaluate(() => {
    const v = document.querySelector("video")!;
    const text = (q: string) => document.querySelector(q)?.textContent ?? "";
    const tv = document.getElementById("tv")!;
    return {
      eve: tv.dataset.eve ?? "",
      m: tv.dataset.m,
      at: v.currentTime,
      src: v.src,
      paused: v.paused,
      muted: v.muted,
      ready: v.readyState,
      now: Date.now(),
      say: text("#eve .say"),
      sub: text("#sub"),
      talk: tv.classList.contains("talk"),
      notice: document.querySelector("#eve-notice.on")?.textContent ?? "",
      credit: document.querySelector("#eve-credit.on")?.textContent ?? "",
      ask: text("#ask"),
      n: text("#now b"),
      clock: document.querySelector("#cl svg")?.getAttribute("aria-label"),
    };
  });
async function until(ok: () => Promise<boolean> | boolean, ms = 10_000) {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(100)) if (await ok()) return true;
  return false;
}
async function afterSkip(x: Screen, old: string, label: string) {
  check(`${label}: «Дальше» включает поздравление`, await until(async () => (await look(x.page)).eve === "party"));
  check(
    `${label}: после поздравления играет новая песня`,
    await until(async () => {
      const v = await look(x.page);
      return (
        !x.last().midnight!.drill && x.last().song.id !== old && !v.eve && v.m === "clip" && !v.paused && v.ready > 2
      );
    }, 15_000),
  );
}

const free = await chromium.launch({
  channel: "chrome",
  args: ["--no-proxy-server", "--mute-audio", "--autoplay-policy=no-user-gesture-required"],
});
/** Как настоящий телевизор: звук только после нажатия. Playwright сам считается нажатием, поэтому запрет подделываем */
const strict = () => {
  let pressed = false;
  addEventListener("keydown", () => (pressed = true), true);
  const play = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "play")!.value as () => Promise<void>;
  HTMLMediaElement.prototype.play = function () {
    return pressed || this.muted ? play.call(this) : Promise.reject(new DOMException("тихо", "NotAllowedError"));
  };
};
/** Помнит, сколько весит каждый файл, который страница держит в памяти. Отпустила: веса в списке нет */
type Held = { held: Map<string, number> };
const holds = () => {
  const { held } = Object.assign(window, { held: new Map() }) as unknown as Held;
  const [make, free] = [URL.createObjectURL.bind(URL), URL.revokeObjectURL.bind(URL)];
  URL.createObjectURL = (x) => {
    const url = make(x);
    held.set(url, x instanceof Blob ? x.size : 0);
    return url;
  };
  URL.revokeObjectURL = (url) => {
    held.delete(url);
    free(url);
  };
};
const size = { viewport: { width: 1280, height: 720 }, timezoneId: "Europe/Moscow" };
await film; // часы живого сервера идут с его запуска
const [live, calm] = await Promise.all([studio(PORT, true), studio(PORT + 1, false)]);

async function midnight() {
  const s = live;
  const till = (sec: number) => Bun.sleep(Math.max(0, T + sec * 1000 - s.now()));
  const open = async (browser = free, id = "", ...init: (() => void)[]) =>
    screen(s, await browser.newContext(size), id, ...init);
  // Часы этого телевизора спешат на три минуты, а на страницу ещё и обрушится обрыв связи
  const fast = () => {
    const real = Date.now;
    Date.now = () => real() + 180_000;
  };
  const [main, game, tv, pause, broken, lg] = await Promise.all([
    open(free, "", fast, holds),
    open(),
    open(free, "", holds),
    open(),
    open(),
    open(free, "", holds, refuse), // запись и голос возьмёт заранее, а открыть из памяти не сможет
  ]);
  const screens = [main, game, tv, pause, broken, lg];
  /** Время сервера сразу после последнего перевода часов */
  let landed = 0;
  const heard = (x: Screen) => x.pings.filter((at) => at > landed - 500).length;
  /** Проматывает ожидание до этой секунды и ждёт, пока новое время услышат все экраны. Осталось мало: не
   *  мотаем, сервер говорит время раз в четыре секунды, и выигрыша нет. Без связи и вокруг полуночи не зовём: запись прыгнет */
  const skip = async (sec: number) => {
    const to = T + sec * 1000;
    if (to - s.now() < 5000) return;
    await s.jump(to - s.now());
    landed = to;
    if (!(await until(() => screens.every((x) => heard(x) > 0), 15_000)))
      check("экраны услышали новое время", false, screens.map(heard));
  };
  for (const x of screens) x.act("go", "clip");
  game.act("eve", "bells");
  pause.act("play");
  tv.act("eve", "show");
  broken.act("eve", "show");
  lg.act("eve", "show");
  await broken.page.route(/\/clip\/mn/, (r) => r.abort());
  game.act("tile", "reviews");
  await Bun.sleep(500);
  game.act("ok");
  await Bun.sleep(500);
  game.act("ok");
  await Bun.sleep(300);
  const asked = game.last().game!;
  const initial = main.last().midnight!;
  check(
    "без выбора на пульте ждём российское обращение, записи пока нет",
    initial.choice === "show" && initial.country === "ru" && !initial.picked && initial.rec === null,
    initial,
  );
  lay(s.data, false);
  check(
    "без ручного выбора подхватили российскую запись на ходу",
    await until(() => main.last().midnight!.rec?.id === "mn-eve-stub"),
  );
  pause.act("country", "kz");
  check(
    "для Казахстана российская запись не подходит",
    await until(() => {
      const e = pause.last().midnight!;
      return e.choice === "show" && e.country === "kz" && !!e.confirmed && e.rec === null;
    }),
    pause.last().midnight,
  );
  const spare = Math.round((T - s.now()) / 1000) - MARK - 60;
  check(`подготовка успела, в запасе ${spare} с`, spare > 0);
  const rec = main.last().midnight!.rec as Rec;
  // Выбрали обращение, запись приехала, а потом передумали. Остальные экраны этого не ждут
  const kept = (x: Screen) =>
    x.page.evaluate((size) => [...(window as unknown as Held).held.values()].includes(size), rec.size);
  const leaves = (async () => {
    const came = await until(() => kept(tv), 25_000);
    check("запись приехала заранее", came);
    tv.act("eve", "tv");
    check("эфир сам замолчал, если выбрали обычный канал", await until(async () => (await look(tv.page)).m === "tv"));
    check("и запись место отдала", came && (await until(async () => !(await kept(tv)), 3000)));
  })().catch((x) => check(String(x), false));
  // Меньше чем за минуту до записи телевизор её уже не качает, а главному она нужна без связи: сначала ждём, потом мотаем
  const [stocked = false, held = false] = await Promise.all([main, lg].map((x) => until(() => kept(x), 25_000)));
  check("и у того, который из памяти её не откроет, тоже", held);
  check("у экрана, который останется без связи, запись в запасе", stocked);
  await leaves;
  if (stocked) await skip(-61);

  await till(-58);
  const dial = async (x: Screen) => (await look(x.page)).eve === "clock";
  await until(async () => (await dial(game)) && (await dial(pause)));
  let g = await look(game.page);
  check("игру сменили наши часы", g.eve === "clock", g);
  check("часы считают до полуночи", /До Нового года\d:\d\d|До Нового года\d+/.test(g.say), g.say);
  await game.page.screenshot({ path: `${shots}/clock.png` });
  const p = await look(pause.page);
  check("пауза полночь не держит", p.eve === "clock", p);
  // Студия начнётся секунд через десять: до обрыва главный должен услышать время несколько раз, одна весть могла задержаться
  await skip(-39);
  await till(-22);
  let m = await look(main.page);
  check("Аркадий говорит в студии", m.eve === "host" && m.m === "studio", m);
  check("на часах точное время, хотя телевизор спешит", m.clock === "23:59", m.clock);
  await main.page.screenshot({ path: `${shots}/host.png` });
  if (!(await until(() => heard(main) >= 4, 5000))) check("точное время до обрыва набрано", false, heard(main));
  await main.net(false);
  await till(-10);
  m = await look(main.page);
  check("связи нет, а запись идёт из запаса", m.eve === "film" && m.src.startsWith("blob:") && !m.paused, m);
  check("источник подписан", !!m.credit, m);
  const tape = m.src;
  await main.page.screenshot({ path: `${shots}/film.png` });
  const b = await look(broken.page);
  check("запись не открылась: вместо неё часы", b.eve === "clock", b);
  const net = async () => {
    const x = await look(lg.page);
    return x.eve === "film" && !x.paused && x.ready > 2 && x.src.includes(`/clip/${rec.id}`);
  };
  check("из памяти не открылась: запись идёт из сети", await until(net, 3000), await look(lg.page));
  const said = (await lg.page.evaluate(sounded)).filter((x) => x.includes("/voice/"));
  check("и голос Аркадия перед ней прозвучал по адресу", said.length > 0, await lg.page.evaluate(sounded));
  await till(-6);
  await game.page.screenshot({ path: `${shots}/last.png` });
  // Насколько точно попали: спрашиваем раз в четверть секунды вокруг полуночи
  const late: number[] = [];
  await till(-1.5);
  for (let i = 0; i < 12; i++) {
    const from = s.now();
    const x = await look(main.page);
    late.push((s.now() + from) / 2 - T - (x.at - rec.mark) * 1000);
    await Bun.sleep(250);
  }
  const worst = Math.max(...late.map(Math.abs));
  check(`перезвон попал в 00:00:00, наибольшая ошибка ${Math.round(worst)} мс`, worst < 150, late);
  g = await look(game.page);
  check("Новый год на экране", g.say === "С Новым2027 годом!", g.say);
  await game.page.screenshot({ path: `${shots}/year.png` });
  check("экран со временем показывает 00:00", g.clock === "00:00", g.clock);
  // Главному связь больше не мешает: переподключается он не сразу, а к концу записи должен быть на месте
  const seen = main.views.length;
  await main.net(true);
  const back = until(() => main.views.length > seen, 24_000);

  // Сеть снова отдаёт запись. После перезагрузки её можно пропустить, пока главный экран досматривает до конца.
  const skipped = (async () => {
    await broken.page.unroute(/\/clip\/mn/);
    await broken.page.reload();
    const film = await until(async () => !!broken.last().midnight?.canSkip && (await look(broken.page)).eve === "film");
    check("после полуночи запись можно пропустить", film);
    if (!film) return;
    const old = broken.last().song.id;
    broken.act("next");
    await afterSkip(broken, old, "Эфир");
  })().catch((x) => check(String(x), false));

  // Опоздавший открывает телевизор уже во время курантов, а другой перезагружает страницу
  const late1 = await open();
  screens.push(late1);
  late1.act("eve", "show");
  await Bun.sleep(300);
  await late1.page.keyboard.press("Enter");
  await Bun.sleep(3500);
  let l = await look(late1.page);
  check(
    "опоздавший попал сразу на нужное место",
    l.eve === "film" && Math.abs((s.now() - T) / 1000 - (l.at - rec.mark)) < 0.5,
    l,
  );
  check("заставка и приветствие ему не мешают", !(await late1.page.locator("#ident.on").count()));
  await late1.page.reload();
  await Bun.sleep(3500);
  l = await look(late1.page);
  check(
    "после перезагрузки запись идёт с того же места",
    l.eve === "film" && !l.paused && Math.abs((s.now() - T) / 1000 - (l.at - rec.mark)) < 0.6,
    l,
  );
  // Второй телевизор в том же вечере, на нём ещё ничего не нажимали
  const twin = await open(free, late1.room, strict);
  screens.push(twin);
  await Bun.sleep(4000);
  const [x, y] = await Promise.all([look(late1.page), look(twin.page)]);
  const gap = x.at - y.at - (x.now - y.now) / 1000;
  check(`второй экран идёт вровень: ${gap.toFixed(2)} с`, y.eve === "film" && Math.abs(gap) < 0.2, [x, y]);
  check("пока не нажмут, запись идёт без звука, а не стоит", y.muted && !y.paused, y);
  check("и экран просит нажать ОК", await twin.page.locator("#warn.on").isVisible());
  await twin.page.keyboard.press("Enter");
  await Bun.sleep(400);
  l = await look(twin.page);
  check("нажали ОК: звук появился", !l.muted && !l.paused, l);
  // «Назад» выходит только со второго раза
  await late1.page.keyboard.press("Escape");
  await Bun.sleep(300);
  check("одно «Назад» праздник не обрывает", (await look(late1.page)).eve === "film");
  await late1.page.keyboard.press("Escape");
  check(
    "два «Назад» выходят к музыке на обоих экранах",
    await until(async () => !(await look(late1.page)).eve && !(await look(twin.page)).eve),
  );

  check("связь вернулась, пока идёт запись", await back);
  m = await look(main.page);
  const goes = m.eve === "film" && m.src.startsWith("blob:") && !m.paused;
  check("связь вернулась, а запись идёт дальше", goes, [m, s.now() - T]);
  // Конец записи, поздравление и песня снова в настоящем времени
  if (await back) await skip(25);
  await till(29);
  // Долго не ждём: у наших часов поздравление через 36 секунд после полуночи, и сорванная запись сошла бы за доигранную
  check("после записи поздравление", await until(async () => (await look(main.page)).eve === "party", 5000));
  const { n: old } = main.last();
  const beforeSong = main.views.length;
  await Bun.sleep(1500);
  await main.page.screenshot({ path: `${shots}/party.png` });
  await till(37);
  /** Полночь на экране кончилась, и сервер уже сменил песню: прежняя могла мелькнуть, пока он не ответил */
  const sings = async () => {
    m = await look(main.page);
    const { n, song } = main.last();
    const own = m.src !== tape && (m.src.startsWith("blob:") || m.src.includes(song.clip));
    return m.eve === "" && m.m === "clip" && !m.paused && !m.src.includes(rec.id) && m.ready > 2 && n !== old && own;
  };
  check(
    "праздник продолжается песней",
    await until(async () => {
      if (!(await sings())) return false;
      const { src, at } = m;
      await Bun.sleep(1500);
      return (await sings()) && m.src === src && m.at > at;
    }, 30_000),
    m,
  );
  if (existsSync(`${s.data}/clips/ng-vyuga-77.mp4`)) {
    // «Вьюга» могла играть и до обращения. Новый запуск отличаем по номеру, а не по названию песни.
    const first = main.views.slice(beforeSong).find((v) => v.n !== old && v.mode === "clip")?.song;
    check(
      "сразу после полной записи — «Звенит январская вьюга» Нины Бродской",
      first?.id === "Нина Бродская — Звенит январская вьюга" && first.clip === "ng-vyuga-77",
      first,
    );
  }
  await till(42);
  const same = () => g.eve === "" && g.m === "game" && game.last().game?.text === asked.text;
  await until(async () => ((g = await look(game.page)), same()));
  check("игра вернулась на тот же вопрос", same(), [g, asked]);
  let q = await look(pause.page);
  const plays = () => q.eve === "" && !q.paused && q.m === "clip";
  await until(async () => ((q = await look(pause.page)), plays()));
  check("после полуночи музыка идёт, паузы нет", plays(), q);
  check("телевизор на обычном канале так и молчит", (await look(tv.page)).m === "tv");
  await skipped;
}

async function phone(s: Studio, a: Screen) {
  const remote = await (await free.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  remote.on("pageerror", (e) => errors.push(e.message));
  await remote.addInitScript(() => localStorage.setItem("taught", "1"));
  await agree(remote);
  await remote.goto(`${s.base}/remote#${a.room}`);
  await remote.locator("[data-t=more]").click();
  return remote;
}

async function rehearsal() {
  const s = calm;
  lay(s.data, true);
  const ctx = await free.newContext(size);
  const a = await screen(s, ctx);
  a.act("zone", 180);
  a.act("go", "clip");
  const remote = await phone(s, a);
  const country = (code: string) => remote.locator(`#eve-remote [data-country=${code}]`);
  await country("kz").click();
  check(
    "выбор Казахстана на пульте подтверждает страну и включает обращение",
    await until(() => {
      const e = a.last().midnight!;
      return e.country === "kz" && !!e.confirmed && e.choice === "show";
    }),
    a.last().midnight,
  );
  await country("ru").click();
  check(
    "тестовая запись в настоящую полночь не попадёт",
    await until(() => a.last().midnight!.country === "ru" && a.last().midnight!.rec === null),
  );
  await remote.getByText("Репетиция целиком").scrollIntoViewIfNeeded();
  await remote.screenshot({ path: `${shots}/remote.png` });
  await remote.getByText("Репетиция целиком").click();
  check("репетиция: Аркадий", await until(async () => (await look(a.page)).eve === "host"));
  const exit = remote.getByText("Выйти из полуночи к музыке");
  check("пульт предлагает выйти", await until(() => exit.isVisible()));
  a.act("next");
  check("репетиция: запись", await until(async () => (await look(a.page)).eve === "film", 20_000));
  const { n, song } = a.last();
  await exit.click();
  check(
    "вышли к той же песне",
    (await until(async () => !a.last().midnight!.drill && !(await look(a.page)).eve)) &&
      a.last().n === n &&
      a.last().song.id === song.id,
  );
  await remote.getByText("Только куранты").click();
  if (!(await until(() => a.last().midnight!.drill))) throw new Error("репетиция с записью не началась");
  const at = a.last().midnight!.at;
  const jumpTo = async (target: number) => {
    const ms = target - s.now();
    if (ms > 0) await s.jump(ms);
  };
  await jumpTo(at - 12_000);
  check("короткая репетиция с записью", await until(async () => (await look(a.page)).eve === "film"));
  const skip = remote.locator("#eve-remote [data-k=next]");
  check("до полуночи на пульте нельзя пропустить обращение", await skip.isHidden());
  await jumpTo(at + 1000);
  await skip.click();
  await afterSkip(a, song.id, "Репетиция");
  await remote.getByText("Аркадий и куранты", { exact: true }).click();
  await remote.getByText("Только куранты").click();
  check("короткая репетиция: наши часы", await until(async () => (await look(a.page)).eve === "clock"));
  check("предупреждают, что это репетиция", await until(async () => (await look(a.page)).notice === "Репетиция", 3000));
  // Отсчёт проматываем, но не до конца: «С Новым годом» должно смениться на глазах
  const wait = a.last().midnight!.at - s.now() - 10_000;
  if (wait > 5000) await s.jump(wait);
  check(
    "и поздравляют со следующим годом, а не с этим",
    await until(async () => (await look(a.page)).say.includes("2027 годом"), 60_000),
    (await look(a.page)).say,
  );
  await remote.context().close();
  await ctx.close();
}

async function announcement() {
  const s = calm;
  const half = T - 30 * 60_000;
  await s.jump(half - 60_000 - s.now());
  const a = await screen(s, await free.newContext(size));
  a.act("zone", 180);
  a.act("go", "clip");
  a.act("tile", "reviews");
  const remote = await phone(s, a);
  await remote.locator("#eve-remote [data-country=kz]").click();
  const missing = "Обращения президента Казахстана в нашем эфире не будет";
  const details = remote.locator("#eve-remote .eve-unavailable");
  check(
    "пульт сразу предупреждает об отсутствии обращения",
    await until(async () => (await details.innerText()).includes(missing)),
  );
  if (!(await until(() => a.last().game?.phase === "rules"))) throw new Error("нет правил игры");
  a.act("ok");
  if (!(await until(() => a.last().game?.phase !== "rules"))) throw new Error("игра не началась");
  if (a.last().game?.phase === "title") a.act("ok");
  if (!(await until(() => a.last().game?.phase === "ask"))) throw new Error("нет вопроса");
  const question = a.last().game!.text;
  const same = () => a.last().game?.phase === "ask" && a.last().game?.text === question;
  const banner = a.page.locator("#eve-notice.on").filter({ hasText: missing });
  const hint = remote.locator("#eve-reminder").filter({ hasText: missing });
  check("до 23:30 предупреждение не перекрывает игру", (await banner.isHidden()) && (await hint.isHidden()));
  // Пинг приходит раз в четыре секунды: даём экрану узнать точное время до секундной тестовой реплики.
  await s.jump(half - 7000 - s.now());
  check(
    "в 23:30 в игре появляется Аркадий с голосом",
    await until(
      () =>
        a.page.evaluate(() => {
          const audio = window.players!.all.midnight!;
          return (
            document.getElementById("tv")!.dataset.eve === "host" &&
            !audio.paused &&
            !audio.muted &&
            audio.volume > 0 &&
            audio.currentTime > 0
          );
        }),
      15_000,
    ),
  );
  check(
    "в объявлении названа правильная страна",
    a.views.some((v) => v.midnight?.announcement?.said.text.includes("президент Казахстана")),
  );
  check("напоминание на пульте видно в игре", await until(() => hint.isVisible()));
  check(
    "после объявления тот же вопрос",
    await until(async () => same() && (await look(a.page)).m === "game" && !(await look(a.page)).eve),
  );
  const to = async (ms: number) => {
    const target = half + ms;
    await s.jump(target - s.now());
    if (!(await until(() => a.pings.some((at) => at >= target)))) throw new Error("телевизор не услышал время");
  };
  await to(35_000);
  check("между напоминаниями плашки нет", await until(() => banner.isHidden()));
  await to(61_000);
  check("через минуту плашка повторяется поверх игры", (await until(() => banner.isVisible())) && same());
  await hint.locator("[data-k=choose]").click();
  await remote.getByText("Аркадий и куранты", { exact: true }).click();
  check(
    "выбор своих часов убирает предупреждения",
    await until(
      async () =>
        a.last().midnight!.choice === "bells" &&
        (await hint.isHidden()) &&
        (await banner.isHidden()) &&
        (await details.isHidden()),
    ),
  );
  await to(121_000);
  check("предупреждение отключено, игра продолжается", same() && (await banner.isHidden()) && (await hint.isHidden()));
}

try {
  const done = await Promise.allSettled([midnight(), rehearsal().then(announcement)]);
  for (const x of done) if (x.status === "rejected") check(String(x.reason), false);
  check("ошибок на страницах нет", !errors.length, errors);
} finally {
  await free.close();
  for (const s of [live, calm]) {
    s.server.kill();
    rmSync(s.data, { recursive: true });
  }
  rmSync(made, { recursive: true });
}
process.exit(failed ? 1 : 0);
