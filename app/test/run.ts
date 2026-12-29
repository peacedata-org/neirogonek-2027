/** Все проверки одной командой: `bun run test`, `bun run test stall opener`, `bun run test:light`, `bun run test:full`, список: `bun run test list`.
 *  Каждой проверке своя временная папка, свои порты и свой сервер, поэтому соседние копии друг другу не мешают. */
import { closeSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync } from "node:fs";
import { readdirSync, readFileSync, renameSync, rmSync, symlinkSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { hold, holder, ports } from "./hold.ts";

/** Сколько Chrome работает одновременно. Замер 26 декабря 2026, 16 ядер: на 4 и 6 всё ровно, на 10 проверки начинают
 *  падать, а раньше на 6–8 у Chrome отказывал звук. Берём с запасом: рядом живой эфир и другие агенты */
const BROWSERS = 5;
/** Кто открывает не один браузер, а несколько */
const MANY: Record<string, number> = {
  moment: 3,
  e2e: 2,
  lag: 4,
  mirrors: 3,
  mobile: 2,
  music: 2,
  "opener-start": 2,
  "opener-film": 2,
  "opener-song": 2,
  party: 2,
  slow: 2,
  stock: 2,
  subs: 2,
  "swap-back": 2,
  "swap-edge": 2,
  "swap-fail": 2,
  "swap-rest": 2,
  "swap-rush": 2,
  "swap-wait": 2,
  vitrina: 2,
};
/** Самые долгие начинаем первыми, чтобы не ждать их в конце. Последняя в списке идёт раньше всех */
const LONG = ["e2e", "moment", "midnight"];
/** Дольше ни одна проверка не идёт: значит, повисла */
const LIMIT = 6 * 60_000;

/** Проверка в браузере. args: что передать, для остальных это папка для снимков. aside: почему не входит в all */
type Check = { file: string; about?: string; args?: (shots: string) => string[]; env?: object; aside?: string };

const asked = process.argv.slice(2);
const play = asked[0] === "play";
if (play) asked.shift();
const copy = resolve(import.meta.dir, "../..");
const logs = `${copy}/cache/${play ? "play" : "test"}`;
const lane = "браузеры: play";

const text = (file: string) => readFileSync(`${import.meta.dir}/${file}`, "utf8");
const CHECKS: Record<string, Check> = Object.fromEntries(
  readdirSync(import.meta.dir)
    .filter((f) => /(^e2e|\.e2e)\.ts$/.test(f))
    .map((file) => [file.replace(/(\.e2e)?\.ts$/, ""), { file }]),
);
delete CHECKS.admin;
delete CHECKS.opener;
delete CHECKS.swap;
for (const [part, about] of Object.entries({
  flow: "вход, счёт, перезапуск",
  look: "вид с месяцем чисел",
  days: "прошлые сутки",
  bare: "почти пустая страница",
}))
  CHECKS[`admin-${part}`] = { file: "admin.e2e.ts", about: `Страница хозяина: ${about}`, args: (s) => [part, s] };
for (const [part, about] of Object.entries({
  start: "кино с начала, пропуск, меню, лендинг и телефон",
  film: "кино целиком с песней и без неё",
  song: "управление после лампы, перемотка",
}))
  CHECKS[`opener-${part}`] = { file: "opener.e2e.ts", about: `Опенинг: ${about}`, args: (s) => [part, s] };
for (const [part, about] of Object.entries({
  air: "звук, полный экран, кнопки и пульт в Chrome",
  fox: "то же в настоящем Firefox",
  wait: "игра, передача, короткая пауза и другое, посреди чего страницу не меняют",
  rest: "долгая пауза и телевизор, который проспал выкладку",
  telly: "телевизор, где звук разрешают каждому плееру отдельно",
  rush: "нажатия, пока новая страница подключается",
  fail: "новая не открылась, отдали не ту, сервер упал, рубильники",
  back: "новая взяла плееры и не заиграла: они возвращаются",
  edge: "неудача в самый неудобный миг: эфир остаётся один и звучит",
}))
  CHECKS[`swap-${part}`] = { file: "swap.e2e.ts", about: `Выкладка посреди вечера: ${about}`, args: (s) => [part, s] };
Object.assign(CHECKS, {
  sms: { file: "sms.e2e.ts", args: (s) => ["talk", s] },
  "sms-stars": { file: "sms.e2e.ts", about: "СМС-чат: своё раньше чужих, избранное, админ", args: (s) => ["stars", s] },
  qr: { file: "qr.ts" },
  links: { file: "links.ts", about: "Клипы по ссылке: очередь и отказы, без сети", env: { OFFLINE: "1" } },
  helper: { file: "helper.e2e.ts", args: () => [], aside: "качает ролик из сети" },
  "links-live": { file: "links.ts", args: (s) => ["", s], aside: "качает ролик из сети" },
  "help-live": { file: "help-live.ts", args: () => ["--real"], aside: "тратит ключ модели" },
  "sms-live": { file: "sms-live.ts", args: () => [], aside: "тратит ключ модели" },
  load: { file: "load.ts", args: () => [], aside: "мерит процессор и память" },
  flood: { file: "flood.ts", args: () => [], aside: "мерит ответ под нагрузкой" },
  caddy: { file: "caddy.e2e.ts", args: () => [], aside: "нужен Docker" },
  "mirror-caddy": { file: "mirror-caddy.ts", args: () => [], aside: "нужен Docker" },
} satisfies Record<string, Check>);
const NAMES = Object.keys(CHECKS).sort();
const single = play
  ? NAMES.filter((n) => !CHECKS[n]!.aside && !MANY[n] && text(CHECKS[n]!.file).includes("playwright-core"))
  : [];

function list() {
  const about = (name: string) => {
    const { about, file } = CHECKS[name]!;
    const head = (/\/\*\*([\s\S]*?)\*\//.exec(text(file))?.[1] ?? "").replace(/\n \*/g, " ").replace(/\s+/g, " ");
    const line = about ?? /^.*?(?=[.!] |[.!]?$)/.exec(head.trim())?.[0] ?? "";
    return line.length > 100 ? `${line.slice(0, 100).replace(/[\s,:]+\S*$/, "")}…` : line;
  };
  const rows = (names: string[]) =>
    names.map((n) => `  ${n.padEnd(12)} ${CHECKS[n]!.aside ? `${CHECKS[n]!.aside}. ` : ""}${about(n)}`).join("\n");
  if (play) return `bun run test:play ИМЯ — свежая сборка и ровно один сценарий Playwright:\n${rows(single)}`;
  return `bun run test                 быстрая: формат, check, модульные тесты, сборка
bun run test:play frame      только сборка и один сценарий Playwright, без повторов
bun run test stall opener    быстрая и эти проверки в браузере
bun run test:light           быстрая и проверки того, что изменилось в ветке: выбирает сама
bun run test:full            быстрая и все проверки в браузере, то же, что bun run test all

Проверки в браузере (admin, opener и swap: все их части разом):
${rows(NAMES.filter((n) => !CHECKS[n]!.aside))}

Отдельно, в all не входят:
${rows(NAMES.filter((n) => CHECKS[n]!.aside))}`;
}

/** У кого проверка из частей: по общему имени зовут их все */
const SPLIT = /^(admin|opener|swap)$/;
/** Что проверять, когда изменились только эти файлы. Пути от app/. Файла здесь нет: он общий, нужен полный прогон.
 *  Поэтому сюда попадает только то, что живёт отдельно от эфира, комнат и страницы телевизора */
const AREAS: [files: RegExp, checks: string[]][] = [
  [/^server\/(sms|moderator)\.ts$|^web\/(texting|bubble)\.ts$/, ["sms", "sms-stars", "same"]],
  [
    /^(server\/(admin|period|span|card|gaps|guests|viewers|studio|forecast|online|watch|readers|geo|stalls|idle)|web\/(admin|admin-music|ask|card|chart|graph|gaps|guests|viewers|studio|online|links))\.(ts|css|html)$|^web\/admin\.(css|html)$|^test\/mmdb\.ts$/,
    ["admin"],
  ],
  [/^(help|find)\.ts$|^server\/help\.ts$|^web\/help(\.|\/)/, ["help"]],
  [/^server\/(vitrina|vitrina-scenes)\.ts$|^web\/vitrina\./, ["vitrina"]],
  [/^web\/early\.ts$/, ["early"]],
  [/^(server|web)\/song-link\.ts$/, ["song-link"]],
  [/^web\/gap\.ts$|^server\/(gaps|stalls|idle)\.ts$/, ["gap", "swap"]],
  [/^server\/weak\.ts$/, ["stall"]],
  [
    /^server\/potter\.ts$|^web\/art\/potter\d+\.webp$|^web\/air\/potter(?:-[a-z]+\.svg|\.(?:css|ts))$/,
    ["potter", "fit"],
  ],
  [/^server\/art\.ts$/, ["art"]],
  [/^server\/mirrors\.ts$/, ["mirrors", "admin"]],
  [/^server\/frames\.ts$|^web\/art\/(frame|scene)\d+\.webp$|^web\/brand\/frame-club\.webp$/, ["frame", "fit"]],
  [/^server\/(links|tint|rate)\.ts$/, ["links", "dup"]],
  [/^test\/story-fit\.ts$/, ["news", "party"]],
  [/^server\/(parts\/(news|news-texts)|letters)\.ts$|^web\/parts\/news\./, ["news"]],
  [/^server\/parts\/(awards|missions|party)\.ts$|^web\/parts\/(party|prizes)\./, ["party"]],
  [/^server\/parts\/moment(-slides)?\.ts$|^web\/parts\/moment/, ["moment"]],
  [/^server\/(midnight|parts\/midnight-plan)\.ts$|^web\/parts\/midnight/, ["midnight"]],
  [/^server\/(brain|questions|trivia|reactions)\.ts$/, ["game", "fit"]],
  [/^web\/(music|moods|search|said)\.ts$/, ["music", "hearts"]],
  [
    /^mark\.ts$|^server\/fresh\.ts$|^web\/(fresh|ripe|swap|shell|heir|home|pins|players)\.ts$|^test\/release\.ts$/,
    ["fresh", "swap", "deploy"],
  ],
];
/** Эти файлы проверяет быстрая, браузер им не нужен */
const QUIET =
  /\.md$|\.(test|spec)\.ts$|^test\/(run|hold|sms-live|help-live|firefox|helpshots|phones|flood|load|mirror-caddy)\.ts$/;

/** Проверки по изменениям ветки от origin/main, вместе с тем, что ещё не в коммите */
function light() {
  const git = (...args: string[]) => {
    const p = Bun.spawnSync(["git", "-C", copy, "-c", "core.quotePath=false", ...args]);
    if (p.exitCode) {
      console.error(`git ${args[0]}: ${p.stderr.toString().trim()}`);
      process.exit(1);
    }
    return p.stdout.toString().split("\n").filter(Boolean);
  };
  const [base = ""] = git("merge-base", "HEAD", "origin/main");
  const files = [
    ...git("diff", "--name-only", "--no-renames", base),
    ...git("ls-files", "--others", "--exclude-standard", "--full-name"),
  ];
  const picked = new Set<string>();
  const common: string[] = [];
  for (const full of new Set(files)) {
    if (!full.startsWith("app/")) continue; // документы, выкладка и tools: их эти проверки не смотрят
    const file = full.slice(4);
    if (QUIET.test(file)) continue;
    const own = NAMES.filter((n) => `test/${CHECKS[n]!.file}` === file && !CHECKS[n]!.aside);
    const areas = AREAS.filter(([where]) => where.test(file)).flatMap(([, checks]) => checks);
    for (const x of [...own, ...areas]) picked.add(x);
    if (!own.length && !areas.length) common.push(file);
  }
  const names = [...picked].flatMap((x) => (CHECKS[x] ? [x] : NAMES.filter((n) => n.startsWith(`${x}-`)))).sort();
  console.log(names.length ? `По изменениям: ${names.join(", ")}` : "Проверок в браузере по изменениям нет");
  if (common.length) needsFull = `Затронут общий код, перед пушем нужен bun run test:full: ${common.join(", ")}`;
  return names;
}
let needsFull = "";

if (asked.some((x) => /^(list|-h|--help)$/.test(x))) {
  console.log(list());
  process.exit(0);
}
if (play && (asked.length !== 1 || !single.includes(asked[0]!))) {
  console.error(`Укажите один сценарий: bun run test:play ИМЯ. Доступны: ${single.join(", ")}`);
  process.exit(2);
}
const names = [
  ...new Set(
    asked.flatMap((x) => {
      if (x === "all") return NAMES.filter((n) => !CHECKS[n]!.aside);
      if (x === "light") return light();
      return SPLIT.test(x) ? NAMES.filter((n) => n.startsWith(`${x}-`)) : [x];
    }),
  ),
];
const strange = names.filter((n) => !CHECKS[n]);
if (strange.length) {
  console.error(`Нет такой проверки: ${strange.join(", ")}. Есть all, light, admin, opener, swap, ${NAMES.join(", ")}`);
  process.exit(2);
}

// ——— Уборка: всё, что мы запустили, узнаём по временной папке в окружении ———

/** Гасит процессы, у которых эта папка временная. Чужих среди них нет: название папки случайное.
 *  Уходим после двух чистых проходов: у процесса, который как раз запускается, окружение ещё не прочитать */
function quell(dir: string) {
  for (let i = 0, clean = 0; i < 100 && clean < 2; i++) {
    clean++;
    for (const pid of readdirSync("/proc")) {
      if (!/^\d+$/.test(pid) || Number(pid) === process.pid) continue;
      try {
        const env = `${readFileSync(`/proc/${pid}/environ`, "latin1")}\0`;
        if (!env.includes(`TMPDIR=${dir}\0`) && !env.includes(`TMPDIR=${dir}/`)) continue;
        process.kill(Number(pid), "SIGKILL");
        clean = 0;
      } catch {} // процесс чужой или уже закончился
    }
    if (clean < 2) Bun.sleepSync(30);
  }
}
const sweep = (dir: string) => {
  quell(dir);
  rmSync(dir, { recursive: true, force: true });
};
// Прошлый запуск могли убить так, что убрать он не успел
for (const f of readdirSync(tmpdir()))
  if (f.startsWith("neirogonek-test-") && hold(`${tmpdir()}/${f}`)) sweep(`${tmpdir()}/${f}`);
// Сначала замок, потом папка: иначе её уберёт тот, кто запустился одновременно с нами
const scratch = `${tmpdir()}/neirogonek-test-${crypto.randomUUID().slice(0, 8)}`;
const app = `${play ? scratch : copy}/app`;
hold(scratch);
mkdirSync(scratch);
process.on("exit", () => sweep(scratch));
const stop = (why: string, code = 130) => {
  console.error(why);
  process.exit(code);
};
for (const s of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(s, () => stop("\nОстановлено, всё своё убрано"));
// bun run убили без предупреждения: дальше работать не для кого
const parent = process.ppid;
if (process.env.npm_lifecycle_event)
  setInterval(() => process.ppid !== parent && stop("Запустивший нас процесс исчез"), 1000).unref();

// ——— Запуск ———

const born = Date.now();
const seconds = (since: number) => `${Math.round((Date.now() - since) / 1000)} с`;
let done = 0;

/** Ждёт замок и говорит, кого ждёт */
async function wait(name: string) {
  const about = () =>
    `${copy.replace(process.env.HOME ?? "", "~")}, ${Math.round((Date.now() - born) / 60_000)} мин${names.length ? `, готово ${done} из ${names.length}` : ""}`;
  const since = Date.now();
  for (let said = 0; !hold(name, about); await Bun.sleep(1000)) {
    if (Date.now() - said < 60_000) continue;
    said = Date.now();
    console.log(
      `Жду${said - since > 5000 ? ` уже ${seconds(since)}` : ""}: проверки идут в ${(await holder(name)) || "другой копии"}`,
    );
  }
}

type Result = { name: string; ok: boolean; sum: string; why: string[]; log: string; again?: boolean };

/** Выполняет команду, вывод пишет в журнал. Код null: не уложилась */
async function run(cmd: string[], log: string, env: object, limit = LIMIT) {
  const out = openSync(log, "a");
  try {
    const p = Bun.spawn(cmd, { cwd: app, env: { ...process.env, ...env }, stdin: "ignore", stdout: out, stderr: out });
    const late = Bun.sleep(limit).then(() => null);
    return await Promise.race([p.exited, late]);
  } finally {
    closeSync(out);
  }
}

/** Журнал строками, без цвета и пустых */
const read = (log: string) =>
  readFileSync(log, "utf8")
    .replace(/\x1b\[[\d;]*m/g, "")
    .split("\n")
    .filter((x) => x.trim());

/** Что сломалось в проверке в браузере: её строки FAIL, а упала целиком, так ошибка или конец журнала */
function reasons(log: string) {
  const lines = read(log);
  const fails = lines.filter((x) => /^\s*FAIL\b/.test(x));
  const errors = lines.filter((x) => /error|ошибк/i.test(x) && !/^\s*ok\b/.test(x));
  const found = fails.length ? fails : errors.length ? errors : lines.slice(-5);
  return found.slice(0, 8).map((x) => x.trim().slice(0, 300));
}

/** Что сломалось в быстрой: журнал с первой ошибки, где виден файл и строка */
function trouble(log: string) {
  const lines = read(log).filter((x) => !/^\s*at |^note:|^\$ /.test(x));
  const first = lines.findIndex((x) => /^\s*(FAIL|x|✗|error|\(fail\))\s?/.test(x));
  return lines
    .slice(Math.max(first, 0))
    .slice(0, 14)
    .map((x) => x.slice(0, 200));
}

async function quick(name: string, cmd: string[], count?: RegExp): Promise<Result> {
  const since = Date.now();
  const log = `${logs}/${name.replaceAll(" ", "-")}.log`;
  rmSync(log, { force: true });
  const dir = mkdtempSync(`${scratch}/quick-`);
  const code = await run(cmd, log, { TMPDIR: dir, NO_COLOR: "1" });
  sweep(dir);
  const passed = count?.exec(read(log).join("\n"))?.[1];
  const sum = `${passed ? `тестов ${passed}, ` : ""}${seconds(since)}`;
  return say({ name, ok: code === 0, sum, why: code === 0 ? [] : trouble(log), log });
}

/** Звук компьютера проверкам не нужен. Каждый браузер занимал в звуковой системе два места из 64, даже с --mute-audio, и
 *  когда места кончались, клипы падали с AUDIO_RENDERER_ERROR. Не нашёл ни PulseAudio, ни ALSA: Chrome играет в никуда,
 *  время и громкость на странице идут как обычно. Одного PulseAudio мало: тогда он идёт через ALSA туда же */
const SILENT = { PULSE_SERVER: "unix:/nowhere", ALSA_CONFIG_PATH: "/dev/null" };
let data = process.env.HOME_DATA ?? "";
async function browser(name: string): Promise<Result> {
  const check = CHECKS[name]!;
  const since = Date.now();
  const log = `${logs}/${name}.log`;
  const shots = `${logs}/${name}`;
  rmSync(shots, { recursive: true, force: true });
  rmSync(log, { force: true });
  mkdirSync(shots, { recursive: true });
  const dir = `${scratch}/${name}`;
  mkdirSync(dir);
  const port = ports();
  const env = {
    TMPDIR: dir,
    TEST_PORT: String(port),
    HOME_DATA: data,
    HOME_ENV: `${data}/.env`,
    SHOW_DIST: `${scratch}/dist`,
    VITRINA_DIST: `${scratch}/dist`,
    VOICE_URL: "http://127.0.0.1:9",
    NO_PROXY: `${process.env.NO_PROXY ?? ""},127.0.0.1,localhost`,
    ...SILENT,
    ...check.env,
  };
  const args = (check.args ?? ((s) => [s]))(shots);
  if (/from "\.\/site\.ts"/.test(readFileSync(`${app}/test/${check.file}`, "utf8")))
    args.unshift(await site(port, dir, env, log));
  const code = await run(["bun", `test/${check.file}`, ...args], log, env);
  sweep(dir);
  const lines = read(log);
  const good = lines.filter((x) => /^\s*ok\b/.test(x)).length;
  const bad = lines.filter((x) => /^\s*FAIL\b/.test(x)).length;
  const ok = code === 0 && (good > 0 || !!check.aside) && !bad;
  const why = ok ? [] : reasons(log);
  if (code === null) why.unshift(`не закончилась за ${LIMIT / 60_000} мин`);
  else if (code === 0 && !good && !bad) why.unshift("ничего не проверила");
  if (check.aside) console.log(readFileSync(log, "utf8").trimEnd());
  return { name, ok, sum: `проверок ${bad ? `${good} из ${good + bad}` : good}, ${seconds(since)}`, why, log };
}

/** Сервер с пустой временной папкой и клипами проекта */
async function site(port: number, dir: string, env: object, log: string) {
  const own = `${dir}/data`;
  mkdirSync(own);
  for (const f of ["clips", "karaoke"]) symlinkSync(`${data}/${f}`, `${own}/${f}`);
  for (const f of ["loudness", "still", "keyframes"]) cpSync(`${data}/${f}.json`, `${own}/${f}.json`);
  const base = `http://127.0.0.1:${port}`;
  void run(["bun", "server/index.ts"], log.replace(".log", ".server.log"), {
    ...env,
    SHOW_DATA: own,
    SHOW_PORT: String(port),
  });
  for (let i = 0; i < 100 && !(await fetch(`${base}/robots.txt`).catch(() => null)); i++) await Bun.sleep(100);
  return base;
}

/** Строка на проверку */
function say(r: Result) {
  console.log(`${r.ok ? "  ok" : "FAIL"} ${r.name.padEnd(16)} ${r.sum}`);
  return r;
}

mkdirSync(logs, { recursive: true });
if (play) {
  // Одно дополнительное место на весь компьютер. Даже в той же копии не меняем
  // зависимости, сборку и снимки запущенной полной проверки.
  await wait(lane);
  console.log(`Playwright: ${asked[0]}. Только сборка и этот сценарий, без повтора.`);
  cpSync(`${copy}/app`, app, {
    recursive: true,
    filter: (path) => !/\/(node_modules|dist|cache|data|\.env[^/]*)$/.test(path),
  });
  symlinkSync(`${copy}/tools`, `${scratch}/tools`);
} else await wait(`копия ${copy}`);

// Общая папка на две копии опасна: установка в одной меняет зависимости другой
const modules = `${app}/node_modules`;
if (lstatSync(modules, { throwIfNoEntry: false })?.isSymbolicLink()) unlinkSync(modules);
const fresh = !existsSync(modules);
const setup = `${logs}/установка.log`;
rmSync(setup, { force: true });
if ((await run(["bun", "install", "--frozen-lockfile"], setup, {})) !== 0) {
  console.error(`Зависимости не поставились:\n${readFileSync(setup, "utf8")}`);
  process.exit(1);
}
if (fresh) console.log("Зависимости поставлены");

const vp = `${modules}/.bin/vp`;
const specs = readdirSync(import.meta.dir).filter((f) => f.endsWith(".spec.ts"));
const build = quick("сборка", ["bun", "run", "build"]);
const results = play
  ? [await build]
  : await Promise.all([
      quick("формат", [vp, "fmt", "--check"]),
      quick("check", [vp, "check", "--no-fmt", "--quiet"]),
      quick("тесты", [vp, "test", "run"], /Tests\s.*?(\d+) passed/),
      quick("тесты bun", ["bun", "test", "--parallel", ...specs.map((f) => `./test/${f}`)], /(\d+) pass/),
      build,
    ]);

if (names.length && !results.at(-1)!.ok) console.log("Сборки нет, проверки в браузере не запускаю");
else if (names.length) {
  if (!data) {
    const git = Bun.spawnSync(["git", "-C", copy, "rev-parse", "--path-format=absolute", "--git-common-dir"]);
    data = `${dirname(git.stdout.toString().trim())}/data`;
  }
  if (!existsSync(`${data}/clips`)) stop(`Нет клипов в ${data}. Где они, скажите через HOME_DATA`, 1);
  // Свой снимок сборки: пока идут проверки, в папке можно собирать дальше
  cpSync(`${app}/dist`, `${scratch}/dist`, { recursive: true });
  if (play) {
    results.push(say(await browser(names[0]!)));
    console.log(`Снимки и журнал: ${logs}`);
  } else {
    await wait("браузеры");
    results.push(...(await all(names)));
  }
}

/** Все проверки: не больше BROWSERS браузеров разом, упавшие потом ещё раз по одной */
async function all(names: string[]) {
  const size = (n: string) => MANY[n] ?? 1;
  const alone = names.filter((n) => CHECKS[n]!.aside);
  const queue = names
    .filter((n) => !CHECKS[n]!.aside)
    .sort((a, b) => LONG.indexOf(b) - LONG.indexOf(a) || size(b) - size(a));
  const total: Result[] = [];
  const fallen: Result[] = [];
  let room = BROWSERS;
  await new Promise<void>((over, no) => {
    const next = () => {
      if (!queue.length && room === BROWSERS) return over();
      for (let i = 0; i < queue.length; i++) {
        const name = queue[i]!;
        if (size(name) > room) continue;
        queue.splice(i--, 1);
        room -= size(name);
        browser(name).then((r) => {
          room += size(name);
          if (r.ok) {
            done++;
            total.push(say(r));
          } else {
            console.log(`   ? ${name.padEnd(16)} ${r.sum}, повторю в одиночку`);
            fallen.push(r);
          }
          next();
        }, no);
      }
    };
    next();
  });
  if (fallen.length || alone.length) await wait(lane);
  for (const first of fallen) {
    const log = first.log.replace(".log", ".1.log");
    renameSync(first.log, log);
    const r = await browser(first.name);
    done++;
    total.push(say(r.ok ? { ...r, again: true, sum: `${r.sum}, прошла со второго раза`, why: first.why, log } : r));
  }
  // Замеры и настоящая модель: по одной и без повтора
  for (const name of alone) {
    total.push(say(await browser(name)));
    done++;
  }
  return total;
}

for (const r of results.filter((r) => !r.ok || r.again))
  console.log(
    `\n${r.ok ? "Прошла со второго раза" : "Не прошла"}: ${r.name}\n  ${r.why.join("\n  ")}\n  Журнал: ${r.log}`,
  );
if (needsFull) console.log(`\n${needsFull}`);
const bad = results.filter((r) => !r.ok).length;
const again = results.filter((r) => r.again).length;
console.log(
  `\n${bad ? `Не прошло: ${bad} из ${results.length}` : `Всё прошло: ${results.length}`}${again ? `, со второго раза ${again}` : ""}. ${seconds(born)}`,
);
process.exit(bad ? 1 : 0);
