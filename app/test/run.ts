/** Все проверки одной командой: `bun run test`, `bun run test stall opener`, `bun run test:light`, `bun run test:full`, список: `bun run test list`.
 *  Каждой проверке своя временная папка, свои порты и свой сервер, поэтому соседние копии друг другу не мешают. */
import { appendFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { readdirSync, readFileSync, renameSync, rmSync, symlinkSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { pick } from "./areas.ts";
import { ALL, CHECKS, expand, GROUPS, NAMES } from "./checks.ts";
import { ask, Desk, hold, type Lock, ports, take } from "./hold.ts";
import { blend, guess, type Job, LIMIT, limit, Line, noon, same, SMALL, type Times } from "./queue.ts";

/** Сколько Chrome работает одновременно на всём компьютере. Замер 26 декабря 2026, 16 ядер: на 4 и 6 всё ровно, на 10
 *  проверки начинают падать, а раньше на 6–8 у Chrome отказывал звук. Берём с запасом: рядом живой эфир и другие агенты.
 *  TEST_SEATS: другое число для замеров */
const SEATS = Math.max(1, Math.floor(Number(process.env.TEST_SEATS)) || 5);
/** Сколько проверок без браузера идёт рядом с ними */
const SIDE = 4;
/** Сколько быстрых частей идёт разом. Замерам нужно, чтобы не шла ни одна */
const QUICK = 4;
/** Прогон больше этого считаем большим: такие идут по одному, маленькие делят места с ними */
/** Большой прогон: браузерных проверок больше SMALL. Проверки без браузера мест не просят и в счёт не идут */
const big = (names: string[]) => names.filter((name) => (CHECKS[name]?.seats ?? 1) > 0).length > SMALL;
/** Следят за временем: начинаем их, когда быстрая часть уже не занимает процессор */
const CALM = /^(midnight|moment)\b/;

const app = resolve(import.meta.dir, "..");
const copy = dirname(app);
const logs = `${copy}/cache/test`;

const text = (file: string) => readFileSync(`${import.meta.dir}/${file}`, "utf8");

function list() {
  const about = (name: string) => {
    const { about, file } = CHECKS[name]!;
    const head = (/\/\*\*([\s\S]*?)\*\//.exec(text(file))?.[1] ?? "").replace(/\n \*/g, " ").replace(/\s+/g, " ");
    const line = about ?? /^.*?(?=[.!] |[.!]?$)/.exec(head.trim())?.[0] ?? "";
    return line.length > 100 ? `${line.slice(0, 100).replace(/[\s,:]+\S*$/, "")}…` : line;
  };
  const seats = ({ seats = 1 }) => (seats === 1 ? "" : `. Мест: ${seats === ALL ? "все" : seats}`);
  const rows = (names: string[]) =>
    names
      .map((n) => `  ${n.padEnd(14)} ${CHECKS[n]!.aside ? `${CHECKS[n]!.aside}. ` : ""}${about(n)}${seats(CHECKS[n]!)}`)
      .join("\n");
  return `bun run test                 быстрая: формат, check, модульные тесты, сборка
bun run test stall opener    быстрая и эти проверки в браузере
bun run test:light           быстрая и проверки того, что изменилось в ветке: выбирает сама
bun run test:full            быстрая и все проверки в браузере, то же, что bun run test all

Проверки в браузере (${Object.keys(GROUPS).join(", ")}: все их части разом):
${rows(NAMES.filter((n) => !CHECKS[n]!.aside))}

Отдельно, в all не входят:
${rows(NAMES.filter((n) => CHECKS[n]!.aside))}`;
}

const git = (...args: string[]) => {
  const p = Bun.spawnSync(["git", "-C", copy, "-c", "core.quotePath=false", ...args]);
  if (p.exitCode) {
    console.error(`git ${args[0]}: ${p.stderr.toString().trim()}`);
    process.exit(1);
  }
  return p.stdout.toString().split("\n").filter(Boolean);
};

/** Проверки по изменениям ветки от origin/main, вместе с тем, что ещё не в коммите. Выбирает areas.ts */
function light() {
  const [base = ""] = git("merge-base", "HEAD", "origin/main");
  const files = [
    ...git("diff", "--name-only", "--no-renames", base),
    ...git("ls-files", "--others", "--exclude-standard", "--full-name"),
  ];
  const own = Object.fromEntries(NAMES.map((n) => [n, `test/${CHECKS[n]!.file}`]));
  const { names, tier, why } = pick([...new Set(files)], common, own);
  if (names.length) console.log(`По изменениям: ${names.join(", ")}`);
  console.log([`Ступень: ${tier}`, ...why].join("\n  "));
  if (tier === "ядро") advice = why.join("\n");
  return names;
}
/** Повторим в самом конце: начало прогона к тому времени уже далеко */
let advice = "";

/** Входят в полный прогон */
const common = NAMES.filter((n) => !CHECKS[n]!.aside);
const asked = process.argv.slice(2);
if (asked.some((x) => /^(list|-h|--help)$/.test(x))) {
  console.log(list());
  process.exit(0);
}
const names = [
  ...new Set(
    asked.flatMap((x) => {
      if (x === "all") return common;
      if (x === "light") return light();
      const found = expand(x);
      return found.length ? found : [x]; // незнакомое назовём ниже
    }),
  ),
];
const strange = names.filter((n) => !NAMES.includes(n));
if (strange.length) {
  console.error(
    `Нет такой проверки: ${strange.join(", ")}. Есть ${["all", "light", ...Object.keys(GROUPS), ...NAMES].join(", ")}`,
  );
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
/** Прошлый или соседний запуск могли убить так, что убрать он не успел: места его свободны, а Chrome ещё живы */
function tidy() {
  for (const f of readdirSync(tmpdir()))
    if (f.startsWith("neirogonek-test-") && hold(`${tmpdir()}/${f}`)) sweep(`${tmpdir()}/${f}`);
}
tidy();
// Сначала замок, потом папка: иначе её уберёт тот, кто запустился одновременно с нами
const scratch = `${tmpdir()}/neirogonek-test-${crypto.randomUUID().slice(0, 8)}`;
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

/** Что мы отвечаем тем, кто ждёт нас */
const about = () =>
  `${copy.replace(process.env.HOME ?? "", "~")}, ${Math.round((Date.now() - born) / 60_000)} мин${names.length ? `, готово ${done} из ${names.length}` : ""}`;

/** Повторяет get, пока он не даст своё, и говорит, кого ждёт. name: чей замок об этом спросить */
async function wait<T>(name: string, get: () => T | null | Promise<T | null>): Promise<T> {
  const since = Date.now();
  for (let said = 0; ; await Bun.sleep(1000)) {
    const got = await get();
    if (got !== null) return got;
    if (Date.now() - said < 60_000) continue;
    said = Date.now();
    const who = (await ask(name))?.about || "другой копии";
    console.log(`Жду${said - since > 5000 ? ` уже ${seconds(since)}` : ""}: проверки идут в ${who}`);
  }
}
const lock = (name: string) => wait(name, () => take(name, about));
/** Любой из одинаковых замков, если есть свободный */
function any(name: string, count: number): Lock | null {
  for (let i = 0; i < count; i++) {
    const got = take(`${name} ${i}`, about);
    if (got) return got;
  }
  return null;
}

type Result = {
  name: string;
  ok: boolean;
  sum: string;
  why: string[];
  /** Все строки FAIL, а нет их, так why. По ним узнаём, та же ли это неудача */
  fails?: string[];
  log: string;
  again?: string;
  took?: number;
  late?: boolean;
};

/** Рядом с журналом лежит он же с секундами от запуска в начале каждой строки: видно, на чём проверка стоит */
const clock = (log: string) => log.replace(/\.log$/, ".clock.log");
/** Все журналы проверки. n: номер неудачной попытки, её журналы лежат отдельно */
const papers = (name: string, n?: number) =>
  [".log", ".server.log"].flatMap((x) => {
    const log = `${logs}/${name}${n ? `.${n}` : ""}${x}`;
    return [log, clock(log)];
  });

/** Выполняет команду, вывод пишет в журнал. Код null: не уложилась */
async function run(cmd: string[], log: string, env: object, limit = LIMIT) {
  const since = Date.now();
  appendFileSync(log, ""); // журнал есть, даже когда команда промолчала
  const p = Bun.spawn(cmd, {
    cwd: app,
    env: { ...process.env, ...env },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const keep = async (stream: ReadableStream<Uint8Array>) => {
    const decoder = new TextDecoder();
    let rest = "";
    for await (const chunk of stream) {
      appendFileSync(log, chunk);
      const lines = (rest + decoder.decode(chunk, { stream: true })).split("\n");
      rest = lines.pop()!;
      const at = ((Date.now() - since) / 1000).toFixed(1).padStart(6);
      if (lines.length) appendFileSync(clock(log), lines.map((x) => `${at} ${x}\n`).join(""));
    }
  };
  const kept = Promise.all([keep(p.stdout), keep(p.stderr)]).catch(() => {}); // папку журналов могли убрать
  const late = Bun.sleep(limit).then(() => null);
  const code = await Promise.race([p.exited, late]);
  // Дочитываем, что уже в трубе. Внуки могут держать её и дальше, их не ждём
  if (code !== null) await Promise.race([kept, Bun.sleep(500)]);
  return code;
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
  for (const f of [log, clock(log)]) rmSync(f, { force: true });
  const dir = mkdtempSync(`${scratch}/quick-`);
  const code = await run(cmd, log, { TMPDIR: dir, NO_COLOR: "1" });
  sweep(dir);
  const passed = count?.exec(read(log).join("\n"))?.[1];
  const sum = `${passed ? `тестов ${passed}, ` : ""}${seconds(since)}`;
  return say({ name, ok: code === 0, sum, why: code === 0 ? [] : trouble(log), log, took: Date.now() - since });
}

/** Звук компьютера проверкам не нужен. Каждый браузер занимал в звуковой системе два места из 64, даже с --mute-audio, и
 *  когда места кончались, клипы падали с AUDIO_RENDERER_ERROR. Не нашёл ни PulseAudio, ни ALSA: Chrome играет в никуда,
 *  время и громкость на странице идут как обычно. Одного PulseAudio мало: тогда он идёт через ALSA туда же */
const SILENT = { PULSE_SERVER: "unix:/nowhere", ALSA_CONFIG_PATH: "/dev/null" };
let data = process.env.HOME_DATA ?? "";
async function browser(name: string, most: number): Promise<Result> {
  const check = CHECKS[name]!;
  const since = Date.now();
  const log = `${logs}/${name}.log`;
  const shots = `${logs}/${name}`;
  rmSync(shots, { recursive: true, force: true });
  for (const f of papers(name)) rmSync(f, { force: true });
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
  // Только тем, кто выкладывает новую версию: остальным чужой пояс ни к чему
  if (/from "\.\/release\.ts"/.test(text(check.file))) Object.assign(env, noon(new Date(), process.env.TZ));
  if (/from "\.\/site\.ts"/.test(text(check.file))) args.unshift(await site(port, dir, env, log));
  // Долгий модульный тест идёт здесь же: у bun test свои слова для удачи и неудачи
  const spec = check.file.endsWith(".spec.ts");
  const cmd = spec ? ["bun", "test", `./test/${check.file}`] : ["bun", `test/${check.file}`, ...args];
  const code = await run(cmd, log, env, most);
  sweep(dir);
  const lines = read(log);
  // Удачи bun test берём из итога: строки «(pass)» он пишет не везде, у агентов их нет
  const passed = lines.map((x) => /^\s*(\d+) pass$/.exec(x)?.[1]).find(Boolean);
  const good = spec ? Number(passed ?? 0) : lines.filter((x) => /^\s*ok\b/.test(x)).length;
  const fails = lines.filter((x) => /^\s*(FAIL\b|\(fail\))/.test(x));
  const bad = fails.length;
  const ok = code === 0 && (good > 0 || !!check.aside) && !bad;
  const why = ok ? [] : reasons(log);
  if (code === null) why.unshift(`не закончилась за ${Math.round(most / 1000)} с`);
  else if (code === 0 && !good && !bad) why.unshift("ничего не проверила");
  if (check.aside) console.log(readFileSync(log, "utf8").trimEnd());
  const sum = `проверок ${bad ? `${good} из ${good + bad}` : good}, ${seconds(since)}`;
  const took = Date.now() - since;
  return { name, ok, sum, why, fails: bad ? fails : why, log, took, late: code === null };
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

// ——— Прошлые длительности ———

function times(file: string): Times {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Times;
  } catch {
    return {}; // ещё не писали
  }
}
/** Одни на все рабочие копии: в новой очередь сразу верная */
let shared = "";
/** След полного прогона и код, с которого он начался */
let trace = "";
let began = { commit: "", dirty: false };
function remember(name: string, took: number) {
  const past = times(shared);
  past[name] = blend(past[name], took / 1000);
  const next = `${shared}.${process.pid}`;
  try {
    writeFileSync(next, JSON.stringify(past, null, 1));
    renameSync(next, shared);
  } catch {} // очередь обойдётся и без них
}

// ——— Очередь проверок в браузере ———

/** last: больше не повторяем, как бы ни кончилось. long: своего предела ей уже не хватило, даём общий */
type Task = Job & { tries: number; last?: boolean; long?: boolean };
let quiet = false;
/** Замок прежнего кода: держим его, когда можем */
let gate: Lock | null = null;
/** Замок у прежнего кода: идём рядом с ним на одном гостевом месте */
let guest = false;

/** Все проверки: браузеров не больше SEATS на весь компьютер */
async function all(names: string[], rest: Promise<unknown>) {
  const past = times(shared);
  const total: Result[] = [];
  /** Прошлая неудача */
  const fallen = new Map<string, Result>();
  const lonely: Task[] = [];
  const line = new Line<Task>();

  const task = (name: string): Task => {
    const { seats = 1, aside } = CHECKS[name]!;
    const calm = CALM.test(name);
    return { name, seats: Math.min(seats, SEATS), seconds: guess(name, past), calm, tries: 1, last: !!aside };
  };
  const finish = (r: Result) => {
    done++;
    total.push(say(r));
  };
  /** Что дальше: прошла, повторить сразу, повторить в одиночку или это настоящая ошибка */
  function settle(job: Task, r: Result) {
    const { name, tries } = job;
    const before = fallen.get(name);
    if (r.ok) {
      // Не уложилась в свой предел, а с общим прошла: она стала дольше, это и запоминаем
      if (!CHECKS[name]!.aside && (!before || (tries === 2 && before.late))) remember(name, r.took!);
      if (!before) return finish(r);
      const again = tries === 2 ? "со второго раза" : "с третьего раза";
      return finish({ ...r, again, sum: `${r.sum}, прошла ${again}`, why: before.why, log: before.log });
    }
    if (job.last || (before && ((before.late && r.late) || same(before.fails!, r.fails!)))) return finish(r);
    const [log = ""] = papers(name, tries);
    papers(name).forEach((f, i) => existsSync(f) && renameSync(f, papers(name, tries)[i]!));
    fallen.set(name, { ...r, log });
    const next = { ...job, tries: tries + 1, since: undefined, long: job.long || r.late };
    console.log(`   ? ${name.padEnd(16)} ${r.sum}, ${before ? "упала иначе, в конце повторю в одиночку" : "повторю"}`);
    if (before) lonely.push({ ...next, seats: SEATS, last: true });
    else line.add({ ...next, first: true, seats: Math.min(job.seats + 1, SEATS) }); // место в запас: рядом свободнее
  }

  /** Замерам нужен пустой компьютер: места уже наши, ждём остальных */
  async function silence() {
    const mine: Lock[] = [];
    for (const [name, count] of [
      ["сбоку", SIDE],
      ["быстрая", QUICK],
    ] as const)
      for (let i = 0; i < count; i++) mine.push(await lock(`${name} ${i}`));
    return mine;
  }
  async function start(job: Task, held: Lock[]) {
    const { name, tries } = job;
    const { seats, aside } = CHECKS[name]!;
    tidy();
    if (tries === 1) for (const f of [...papers(name, 1), ...papers(name, 2)]) rmSync(f, { force: true });
    if (seats === ALL) held.push(...(await silence()));
    const r = await browser(name, aside || job.long ? LIMIT : limit(past[name]));
    settle(job, r);
    // Папка уже убрана, Chrome погашен: место и правда свободно
    await Promise.all(held.map((x) => x.free()));
  }

  const seats = new Desk(SEATS, about);
  let desk = guest ? new Desk(1, about, "гость: ") : seats;
  // Большой прогон спрашивает места реже: освободилось одно, и маленький успевает взять его первым
  const beat = big(names) ? 300 : 100;
  /** Запускает всё из очереди и ждёт конца. Повтор возвращается в неё же */
  async function drain(line: Line<Task>) {
    let busy = 0;
    const go = (job: Task, held: Lock[]) => {
      busy++;
      start(job, held).then(
        () => busy--,
        (e: Error) => stop(`${job.name}: ${e.stack ?? e.message}`, 1),
      );
    };
    const since = Date.now();
    let idle = since;
    let said = 0;
    for (; line.size || busy; await Bun.sleep(beat)) {
      // Пока хоть один новый прогон держит этот замок, прежний код в соседних копиях ждёт и не откроет свои пять
      // браузеров поверх наших. Взяли его из гостей: прежний прогон кончился, дальше места общие
      gate ??= take("браузеры", about);
      if (gate && guest) [guest, desk] = [false, seats];
      while (line.sides) {
        const side = any("сбоку", SIDE);
        if (!side) break;
        go(line.side()!, [side]);
      }
      if (line.size) {
        let job: Task | undefined;
        const held = await desk.take((room) => {
          // У гостя место одно, и проверке на несколько браузеров больше взять негде: идёт на нём
          const next = line.next(guest && room ? SEATS : room, Date.now(), quiet);
          job = next.go;
          return next.save ? null : Math.min(job?.seats ?? 0, room);
        });
        if (job) go(job, held);
      }
      if (busy || !line.size) idle = Date.now();
      if (Date.now() - idle < 2000 || Date.now() - said < 60_000) continue;
      const who = [...new Set((await Promise.all(desk.names.map(ask))).map((x) => x?.about))];
      const others = who.filter((x) => x && x.split(",")[0] !== about().split(",")[0]);
      if (!others.length) continue;
      said = Date.now();
      console.log(
        `Жду места для браузера${said - since > 5000 ? ` уже ${seconds(since)}` : ""}: проверки идут в ${others.join("; ")}`,
      );
    }
  }

  for (const n of names) if (!CHECKS[n]!.aside) line.add(task(n));
  await drain(line);
  for (const x of lonely) await drain(new Line([x]));
  // Замеры, Docker и настоящая модель: по одной, без повтора и когда своя быстрая кончилась
  const alone = names.filter((n) => CHECKS[n]!.aside);
  if (alone.length) await rest;
  for (const n of alone) await drain(new Line([task(n)]));
  return total;
}

/** Готовит клипы и снимок сборки, пропускает вперёд большой прогон и запускает очередь */
async function browsers(rest: Promise<unknown>) {
  const [common = ""] = git("rev-parse", "--path-format=absolute", "--git-common-dir");
  shared = `${common}/neirogonek-test-times.json`;
  trace = `${common}/neirogonek-test-full.json`;
  began = { commit: git("rev-parse", "HEAD")[0] ?? "", dirty: git("status", "--porcelain").length > 0 };
  data ||= `${dirname(common)}/data`;
  if (!existsSync(`${data}/clips`)) stop(`Нет клипов в ${data}. Где они, скажите через HOME_DATA`, 1);
  // Свой снимок сборки: пока идут проверки, в папке можно собирать дальше
  cpSync(`${app}/dist`, `${scratch}/dist`, { recursive: true });
  // Прежний код в соседних копиях мест не знает и на любом прогоне держит этот замок, а таких прогонов очередь:
  // маленький ждал их по сорок минут. Поэтому он идёт рядом гостем, по одной проверке, а большой ждёт, как раньше
  if (big(names)) gate = await lock("браузеры");
  else guest = !!(await ask("браузеры"))?.old;
  if (guest) console.log("Рядом идёт прогон с прежним кодом: проверки пойдут по одной, не дожидаясь его");
  return all(names, rest);
}

// ——— Сам прогон ———

mkdirSync(logs, { recursive: true });
await lock(`копия ${copy}`);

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
// Долгие модульные тесты записаны в таблице проверок и идут вместе с браузерами
const slow = new Set(Object.values(CHECKS).map((x) => x.file));
const tests = readdirSync(import.meta.dir).filter((f) => /\.(test|spec)\.ts$/.test(f) && !slow.has(f));
// Ветки, начатые до переезда, приносят тесты с прежним импортом: в bun test они падают непонятно
const stale = tests.filter((f) => text(f).includes('"vite-plus/test"'));
if (stale.length) console.log(`Тесты идут в bun test, импорт нужен из "bun:test": ${stale.join(", ")}`);
const slot = await wait("быстрая 0", () => any("быстрая", QUICK));
const build = quick("сборка", ["bun", "run", "build"]);
const rest = Promise.all([
  quick("формат", [vp, "fmt", "--check"]),
  quick("check", [vp, "check", "--no-fmt", "--quiet"]),
  quick("тесты", ["bun", "test", "--parallel", ...tests.map((f) => `./test/${f}`)], /(\d+) pass/),
  build,
]).then(async (done) => {
  await slot.free();
  quiet = true;
  return done;
});

// Браузерам нужна только сборка, остальная быстрая идёт рядом с ними
const built = (await build).ok;
if (names.length && !built) console.log("Сборки нет, проверки в браузере не запускаю");
const seen = names.length && built ? await browsers(rest) : [];
const results = [...(await rest), ...seen];

// Сколько шла каждая: по этому видно, что ускорять. Записи прошлых прогонов остаются
const took = Object.fromEntries(results.map((r) => [r.name, Math.round((r.took ?? 0) / 100) / 10]));
const known = Object.entries(times(`${logs}/times.json`)).filter(([n]) => CHECKS[n] || took[n] !== undefined);
writeFileSync(`${logs}/times.json`, JSON.stringify({ ...Object.fromEntries(known), ...took }, null, 1));
// Полный прогон оставляет след рядом с длительностями: по нему расписание видит, что этот код уже проверен целиком.
// Код меняли по ходу или дерево было грязным: dirty, и такой след проверенным не считается
if (trace && common.every((name) => names.includes(name))) {
  const failed = results.filter((r) => !r.ok).map((r) => r.name);
  const twice = results.filter((r) => r.again).map((r) => r.name);
  const moved = git("rev-parse", "HEAD")[0] !== began.commit || git("status", "--porcelain").length > 0;
  const full = { commit: began.commit, dirty: began.dirty || moved, at: new Date().toISOString(), failed, twice };
  writeFileSync(`${trace}.new`, JSON.stringify(full, null, 1));
  renameSync(`${trace}.new`, trace);
}
for (const r of results.filter((r) => !r.ok || r.again))
  console.log(`\n${r.ok ? `Прошла ${r.again}` : "Не прошла"}: ${r.name}\n  ${r.why.join("\n  ")}\n  Журнал: ${r.log}`);
const longest = seen.toSorted((a, b) => b.took! - a.took!).slice(0, 3);
if (longest.length)
  console.log(`\nДольше всех: ${longest.map((r) => `${r.name} ${Math.round(r.took! / 1000)} с`).join(", ")}`);
if (advice) console.log(`\n${advice}`);
const bad = results.filter((r) => !r.ok).length;
const again = results.filter((r) => r.again).length;
console.log(
  `\n${bad ? `Не прошло: ${bad} из ${results.length}` : `Всё прошло: ${results.length}`}${again ? `, со второго раза ${again}` : ""}. ${seconds(born)}`,
);
process.exit(bad ? 1 : 0);
