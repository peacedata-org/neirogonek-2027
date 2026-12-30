/** Выбор проверок по изменениям: таблица знает каждый файл, а примеры из истории дают ту ступень, какую надо */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "bun:test";
import { AREAS, CORE, EXTRA, pick, QUIET, THROUGH } from "./areas.ts";
import { CHECKS, NAMES } from "./checks.ts";
import { SMALL } from "./queue.ts";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const isFile = (file: string) => existsSync(`${app}/${file}`) && statSync(`${app}/${file}`).isFile();
const root = readdirSync(app).filter(isFile);
const inside = ["web", "server", "test"].flatMap((dir) =>
  readdirSync(`${app}/${dir}`, { recursive: true, withFileTypes: true })
    .filter((x) => x.isFile())
    .map((x) => posix.join(posix.relative(app, x.parentPath), x.name)),
);
const files = [...root, ...inside];
const code = files.filter((x) => /\.(ts|js|css|html|json)$/.test(x) && !x.startsWith("test/"));

/** Что подключает файл. import type сборка выбрасывает, его не считаем: иначе сервер кажется частью пульта */
function imports(file: string): string[] {
  const patterns = /\.(ts|js)$/.test(file)
    ? [
        /^\s*(?:import|export)\s+(?!type\b)(?:[^;"'`]*?\bfrom\s*)?["']([^"']+)["']/gm,
        /(?<!typeof )\bimport\(\s*["']([^"']+)["']/g,
        /\bnew URL\(\s*["']([^"']+)["']/g,
      ]
    : file.endsWith(".html")
      ? [/\b(?:src|href)="([^"]+)"/g]
      : file.endsWith(".css")
        ? [/(?:@import\s+|url\(\s*)["']?([^"')\s]+)/g]
        : [];
  if (!patterns.length) return [];
  const text = readFileSync(`${app}/${file}`, "utf8");
  return patterns
    .flatMap((x) => [...text.matchAll(x)].map((m) => m[1]!.replace(/[?#].*$/, "")))
    .filter((x) => x.startsWith("."))
    .map((x) => posix.join(posix.dirname(file), x))
    .filter(isFile);
}

/** Всё, до чего можно дойти от этих файлов */
function reach(entries: string[]) {
  const seen = new Set(entries);
  for (const file of seen) for (const next of imports(file)) seen.add(next);
  return seen;
}

/** Страницы сборки. Настройку читаем текстом: подключить её значит запустить половину сборки */
const pages = [
  ...(/\binput: \{([^}]+)\}/.exec(readFileSync(`${app}/vite.config.ts`, "utf8"))?.[1] ?? "").matchAll(/"([^"]+)"/g),
].map((m) => m[1]!);
const live = reach([...pages, "vite.config.ts", "server/index.ts", "server/vitrina.ts"]);

const all = NAMES.filter((x) => !CHECKS[x]!.aside);
const own = Object.fromEntries(NAMES.map((x) => [x, `test/${CHECKS[x]!.file}`]));
const choose = (...changed: string[]) => pick(changed, all, own);

describe("таблица не отстаёт от кода", () => {
  test("граф импортов построился", () => {
    expect(pages.length).toBeGreaterThan(5);
    expect(pages.filter((x) => !isFile(x))).toEqual([]);
    for (const x of ["web/tv.ts", "web/remote.ts", "web/parts/news.css", "server/rooms.ts", "air.ts"])
      expect(live, x).toContain(x);
  });

  test("каждый файл кода есть в AREAS, QUIET, EXTRA или THROUGH", () => {
    const rows = [...AREAS, ...EXTRA].map(([where]) => where);
    const lost = [...new Set([...code, ...live])].filter((x) => ![QUIET, THROUGH, ...rows].some((y) => y.test(x)));
    expect(lost, "Новые файлы допишите в test/areas.ts: в AREAS, а общие для эфира в EXTRA").toEqual([]);
  });

  test("файлы из QUIET ни к одной странице и ни к серверу не подключены", () => {
    expect([...live].filter((x) => QUIET.test(x))).toEqual([]);
  });

  test("общий файл стоит в одной таблице: строка в AREAS отменила бы ему ядро", () => {
    const known = (x: string) => AREAS.some(([where]) => where.test(x)) || QUIET.test(x);
    const core = (x: string) => EXTRA.some(([where]) => where.test(x)) || THROUGH.test(x);
    expect(files.filter((x) => known(x) && core(x))).toEqual([]);
  });

  test("каждое выражение и каждое имя в нём находит файл", () => {
    const dead: string[] = [];
    for (const where of [...AREAS.map(([x]) => x), ...EXTRA.map(([x]) => x), QUIET, THROUGH])
      for (const part of where.source.split(/(?<=\$)\|(?=\^)/)) {
        // (a|b)\.ts это несколько файлов, и переименовать могли любой: проверяем по одному
        const lists = [...part.matchAll(/\((\w[\w.\\-]*(?:\|\w[\w.\\-]*)+)\)/g)];
        const single = lists.flatMap((m) => m[1]!.split("|").map((x) => part.replace(m[0], x)));
        for (const x of single.length ? single : [part])
          if (!files.some((file) => new RegExp(x).test(file))) dead.push(x);
      }
    expect(dead).toEqual([]);
  });

  test("все проверки из таблиц существуют", () => {
    const asked = new Set([...AREAS, ...EXTRA].flatMap(([, checks]) => checks).concat(CORE));
    expect([...asked].filter((x) => !all.some((y) => y === x || y.startsWith(`${x}-`)))).toEqual([]);
  });

  test("правка файла зовёт проверки, которые сами его подключают", () => {
    const missed: string[] = [];
    for (const script of new Set(all.map((x) => own[x]!))) {
      const parts = all.filter((x) => own[x] === script); // файл один на все части: хватает любой
      for (const file of imports(script)) {
        // Из shared.ts берут подписи и адреса почти все проверки: ему хватает ядра. QUIET проверяет быстрая
        if (file === "shared.ts" || QUIET.test(file)) continue;
        const { names } = choose(`app/${file}`);
        if (!parts.some((x) => names.includes(x))) missed.push(`${file}: ${parts.join(", ")}`);
      }
    }
    expect(missed, "Допишите проверку в строку этого файла в test/areas.ts").toEqual([]);
  });
});

describe("примеры из истории main", () => {
  /** Проверки, которые раскрылись бы из этих имён */
  const wide = (...names: string[]) => all.filter((x) => names.some((y) => x === y || x.startsWith(`${y}-`)));

  test("нет: документы, модульные тесты и всё вне app/", () => {
    for (const changed of [
      ["docs/decisions.md"],
      ["app/test/store.spec.ts", "deploy/sync.sh"],
      ["app/README.md", "app/test/run.ts", "tools/midnight/chimes.ts"],
      [],
    ])
      expect(choose(...changed)).toMatchObject({ tier: "нет", names: [] });
  });

  test("часть: сторож и дежурство лежат вне app/, а проверка у них своя", () => {
    for (const changed of ["deploy/duty.py", "deploy/watch.py", "deploy/timer.sh", "app/test/duty.spec.ts"])
      expect(choose(changed)).toMatchObject({ tier: "часть", names: ["duty"] });
  });

  test("часть: файлы живут отдельно от эфира", () => {
    const sms = choose("app/web/texting.ts");
    expect(sms.tier).toBe("часть");
    expect(sms.names).toEqual(wide("sms", "same"));
    const night = choose(
      "app/web/parts/midnight-store.ts",
      "app/web/parts/midnight-tv.ts",
      "app/test/midnight.test.ts",
    );
    expect(night.tier).toBe("часть");
    expect(night.names).toEqual(wide("midnight", "ready", "sound", "subs"));
    const questions = choose("app/server/questions.ts", "app/test/bank.test.ts");
    expect(questions.tier).toBe("часть");
    expect(questions.names).toEqual(expect.arrayContaining(wide("vitrina", "game", "fit")));
  });

  test("часть: правили саму проверку, она и запускается", () => {
    const changed = choose("app/test/stock.e2e.ts");
    expect(changed.tier).toBe("часть");
    expect(changed.names).toEqual(all.filter((x) => own[x] === "test/stock.e2e.ts"));
  });

  test("проверка, которой нет в полном прогоне, его и не требует", () => {
    const changed = choose("app/test/caddy.e2e.ts", "app/test/helper.e2e.ts");
    expect(changed).toMatchObject({ tier: "нет", names: [] });
    expect(changed.why.join("\n")).toMatch(/caddy.*helper/);
  });

  test("ядро: общий код и добавки к нему", () => {
    const tv = choose("app/web/tv.ts", "app/test/lag.e2e.ts");
    expect(tv.tier).toBe("ядро");
    expect(tv.names).toEqual(wide(...CORE, "fit", "lag", "opener-start", "swap-rest", "early", "midnight"));
    expect(tv.names.length).toBeLessThan(all.length);
    expect(tv.why.join("\n")).toContain("web/tv.ts");
    for (const file of ["web/home.ts", "web/players.ts", "web/tv.css", "server/game.ts", "server/files.ts"])
      expect(choose(`app/${file}`).tier, file).toBe("ядро");
    const rooms = choose("app/server/rooms.ts", "app/server/show.ts", "app/web/admin.css");
    expect(rooms.tier).toBe("ядро");
    expect(rooms.names).toEqual(
      wide(...CORE, "two", "party-missions", "sms-stars", "midnight", "speech", "admin-flow", "admin-bare"),
    );
  });

  test("ядро не разрастается и с добавками одного файла идёт рядом с чужим полным прогоном", () => {
    expect(CORE.length).toBeLessThanOrEqual(10);
    expect(CORE.filter((name) => !all.includes(name))).toEqual([]);
    const browsers = (file: string) => choose(`app/${file}`).names.filter((name) => (CHECKS[name]!.seats ?? 1) > 0);
    for (const file of ["web/tv.ts", "web/remote.ts", "web/players.ts", "web/home.ts", "server/rooms.ts", "shared.ts"])
      expect(browsers(file).length, file).toBeLessThanOrEqual(SMALL);
  });

  test("ядро: файла нет в таблице, и об этом сказано", () => {
    const fresh = choose("app/web/unheard.ts");
    expect(fresh.tier).toBe("ядро");
    expect(fresh.names).toEqual(wide(...CORE));
    expect(fresh.why.at(-1)).toContain("web/unheard.ts");
  });

  test("полный: сквозные файлы или слишком много общих", () => {
    for (const changed of [
      ["app/vite.config.ts"],
      ["app/web/dom.ts", "app/web/live.ts", "app/web/music.ts"],
      Array.from({ length: 8 }, (_, i) => `app/web/unheard${i}.ts`),
    ])
      expect(choose(...changed)).toMatchObject({ tier: "полный", names: [...all].sort() });
    expect(choose("app/vite.config.ts").why.join("\n")).toContain("vite.config.ts");
  });
});
