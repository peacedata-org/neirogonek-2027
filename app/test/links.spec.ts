/** Клипы по ссылке: отмена и название раньше клипа, у нас и через домашний компьютер. Сеть не нужна: вместо yt-dlp подделка.
 *  Запуск: bun test test/links.spec.ts */
import { afterAll, beforeAll, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { getEventListeners } from "node:events";
import { tmpdir } from "node:os";
import type { Song } from "../shared.ts";
import { Fail } from "../server/errors.ts";
import { version } from "../server/files.ts";
import { borrowFrom, linkId, Links, type Report } from "../server/links.ts";
import { rateOf } from "../server/rate.ts";

const data = mkdtempSync(`${tmpdir()}/links-`);
afterAll(() => rmSync(data, { recursive: true, force: true }));
const until = async (ready: () => unknown, ms = 8000) => {
  for (const end = Date.now() + ms; !ready() && Date.now() < end;) await Bun.sleep(20);
  return !!ready();
};
const kind = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (e instanceof Fail ? e.kind : (e as Error).name),
  );
const tube = (id: string) => `https://www.youtube.com/watch?v=${id.repeat(11)}`;
const GRACE = 60;

/** Загрузчик, который только запоминает, кого просили и кого остановили */
function slowly(name: string, long = false) {
  const runs: { link: string; signal: AbortSignal; report: Report }[] = [];
  const links = new Links(
    `${data}/${name}`,
    (link, _folder, signal, report) => {
      runs.push({ link, signal, report });
      if (long) report("long", "Кино");
      return new Promise(() => {});
    },
    0,
    { grace: GRACE },
  );
  const ask = (link: string) => {
    const stop = new AbortController();
    const steps: string[] = [];
    const end = kind(links.add(link, (stage, title) => steps.push(`${stage} ${title ?? ""}`.trim()), stop.signal));
    return { steps, end, quit: () => stop.abort() };
  };
  return { links, runs, ask };
}

test("передумал один из двоих: второй ждёт дальше, а без обоих загрузка останавливается и папки нет", async () => {
  const { links, runs, ask } = slowly("two");
  const [a, b] = [ask(tube("a")), ask(tube("a"))];
  await until(() => runs.length);
  runs[0]!.report("load", "Ролик");
  a.quit();
  expect(await a.end).toBe("AbortError");
  await Bun.sleep(GRACE * 2);
  runs[0]!.report("prep");
  expect([a.steps, b.steps]).toEqual([
    ["queue", "load Ролик"],
    ["queue", "load Ролик", "prep Ролик"],
  ]);
  expect([runs.length, runs[0]!.signal.aborted, links.busy]).toEqual([1, false, 1]);
  b.quit();
  expect(await until(() => runs[0]!.signal.aborted)).toBe(true);
  await Bun.sleep(10);
  expect([links.busy, readdirSync(`${data}/two`)]).toEqual([0, []]);
});

test("тут же попросили снова: та же загрузка, и название уже известно", async () => {
  const { runs, ask } = slowly("again");
  const a = ask(tube("a"));
  await until(() => runs.length);
  runs[0]!.report("load", "Ролик");
  a.quit();
  const b = ask(tube("a"));
  await Bun.sleep(GRACE * 2);
  expect([runs.length, runs[0]!.signal.aborted, b.steps]).toEqual([1, false, ["load Ролик"]]);
  b.quit();
});

test("отменённый пропускает вперёд тех, кто за ним, а стоявшего в очереди даже не начинаем", async () => {
  const { runs, ask } = slowly("line");
  const [a, b, c] = [ask(tube("a")), ask(tube("b")), ask(tube("c"))];
  await until(() => runs.length);
  b.quit();
  await Bun.sleep(GRACE * 2);
  a.quit();
  await until(() => runs.length === 2);
  expect(runs.map((x) => x.link)).toEqual([tube("a"), tube("c")]);
  c.quit();
});

test("отменённый длинный освобождает место другому длинному", async () => {
  const { ask } = slowly("long", true);
  const [a, b] = [ask(tube("a")), ask(tube("b"))];
  await until(() => a.steps.length + b.steps.length === 4);
  expect(a.steps).toEqual(["queue", "long Кино"]);
  expect(await ask(tube("c")).end).toBe("busy");
  a.quit();
  await Bun.sleep(GRACE * 2);
  const d = ask(tube("d"));
  await until(() => d.steps.length === 2);
  expect(d.steps).toEqual(["queue", "long Кино"]);
  for (const x of [b, d]) x.quit();
});

test("площадка тянет, но название всё равно показываем", async () => {
  const links = new Links(
    `${data}/slow`,
    async (_link, _folder, _signal, report) => {
      report("look");
      await Bun.sleep(60);
      report("load", "Ролик");
      throw new Fail("gone");
    },
    0,
    { patience: 20 },
  );
  const steps: string[] = [];
  await kind(links.add(tube("a"), (stage, title) => steps.push(`${stage} ${title ?? ""}`.trim())));
  expect(steps).toEqual(["queue", "look", "slow", "slow Ролик"]);
});

test("ролик готов: никто из ждавших больше не держит остальных", async () => {
  let done = () => {};
  const links = new Links(
    `${data}/clean`,
    () => Promise.reject(new Fail("bot")),
    0,
    {},
    (link, folder) =>
      new Promise((ok) => {
        done = () => {
          for (const f of ["ready.mp4", "song.json"]) writeFileSync(`${folder}/${f}`, "{}");
          ok({ id: link } as Song);
        };
      }),
  );
  const stops = [new AbortController(), new AbortController()];
  // Комнаты живут дольше загрузки. Своё они помнят, а чужое должно уходить
  const room = () => ({ steps: [] as string[] });
  const seen: WeakRef<object>[] = [];
  const ask = (stop: AbortController) => {
    const own = room();
    seen.push(new WeakRef(own));
    return links.add(tube("a"), (x) => own.steps.push(x), stop.signal).then(() => 0);
  };
  const all = Promise.all(stops.map(ask));
  await Bun.sleep(30);
  expect(stops.map((x) => getEventListeners(x.signal, "abort").length)).toEqual([1, 1]);
  done();
  await all;
  await Bun.sleep(30);
  expect(stops.map((x) => getEventListeners(x.signal, "abort").length)).toEqual([0, 0]);
  Bun.gc(true);
  await Bun.sleep(10);
  Bun.gc(true);
  expect(seen.map((x) => x.deref()?.constructor.name)).toEqual([undefined, undefined]);
});

test("длинный, о котором узнали не сразу: шаг остаётся «длинный», и опоздавший тоже об этом знает", async () => {
  const links = new Links(
    `${data}/late`,
    async (_link, _folder, _signal, report) => {
      report("look");
      await Bun.sleep(60);
      report("long", "Кино");
      await Bun.sleep(60);
      report("prep");
      await Bun.sleep(100);
      throw new Fail("gone");
    },
    0,
    { patience: 20 },
  );
  const listen = (steps: string[]) => (stage: string, title?: string) => steps.push(`${stage} ${title ?? ""}`.trim());
  const [first, second, third] = [[], [], []] as [string[], string[], string[]];
  const end = kind(links.add(tube("a"), listen(first)));
  await Bun.sleep(90);
  const rest = [kind(links.add(tube("a"), listen(second)))];
  await Bun.sleep(60);
  rest.push(kind(links.add(tube("a"), listen(third))));
  await Promise.all([end, ...rest]);
  expect(first).toEqual(["queue", "look", "slow", "long Кино", "prep Кино"]);
  expect(second).toEqual(["long Кино", "prep Кино"]);
  expect(third).toEqual(["long Кино", "prep Кино"]);
});

// Домашний компьютер целиком: настоящий сервер, настоящий HTTP и ffmpeg, подделан только yt-dlp.
// Каждой проверке своя площадка: у них разные очереди, и проверки идут разом
let home: Bun.Subprocess;
let url = "";
const fake = `${data}/fake`;
const [SONG, FILM, OLD] = [
  "https://rutube.ru/video/9a7881df5ce273173b49fdeedbf16e1f/",
  "https://vkvideo.ru/video-1_2",
  "https://ok.ru/videoembed/3",
];
beforeAll(async () => {
  mkdirSync(`${fake}/bin`, { recursive: true });
  mkdirSync(`${data}/home/clips`, { recursive: true });
  const sample = "ffmpeg -loglevel error -f lavfi -i testsrc=d=2:s=320x180:r=10 -f lavfi -i sine=d=2 -ar 48000".split(
    " ",
  );
  await Bun.spawn([...sample, "-pix_fmt", "yuv420p", "-c:v", "libx264", "-c:a", "aac", `${fake}/clip.mp4`]).exited;
  // Ролик ждёт файла go-…, а сам пишет свой номер процесса в pid-…
  writeFileSync(
    `${fake}/bin/uvx`,
    `#!/bin/bash
if [[ " $* " == *" -J "* ]]; then
  [[ "$*" == *vkvideo* ]] && long=2000 || long=100
  echo '{"title":"Кошка  Соня","duration":'$long'}'
  exit
fi
while [ "$1" != "-o" ]; do shift; done
id=$(basename "$(dirname "$2")")
echo $$ > "${fake}/pid-\${id#.}"
until [ -e "${fake}/go-\${id#.}" ]; do sleep 0.05; done
cp "${fake}/clip.mp4" "\${2/%\\%(ext)s/mp4}"
`,
  );
  chmodSync(`${fake}/bin/uvx`, 0o755);
  const free = Bun.serve({ port: 0, fetch: () => new Response() });
  url = `http://127.0.0.1:${free.port}`;
  await free.stop(true);
  home = Bun.spawn(["bun", "server/index.ts"], {
    cwd: `${import.meta.dir}/..`,
    env: {
      ...process.env,
      PATH: `${fake}/bin:${process.env.PATH}`,
      SHOW_DATA: `${data}/home`,
      SHOW_PORT: new URL(url).port,
      SHOW_LENDS: "1",
      VOICE_URL: "http://127.0.0.1:9",
    },
    stdout: "ignore",
  });
  for (let i = 0; i < 100 && !(await fetch(`${url}/robots.txt`).catch(() => null)); i++) await Bun.sleep(100);
}, 20_000);
afterAll(() => home.kill());

const pid = (link: string) => `${fake}/pid-${linkId(link)}`;
const go = (link: string) => writeFileSync(`${fake}/go-${linkId(link)}`, "");
function throughHome(link: string) {
  const refuse = () => Promise.reject(new Fail("bot"));
  const links = new Links(`${data}/site-${linkId(link)}`, refuse, 0, { grace: GRACE }, borrowFrom(url));
  const stop = new AbortController();
  const steps: string[] = [];
  const got = links.add(link, (stage, title) => steps.push(`${stage} ${title ?? ""}`.trim()), stop.signal);
  return { steps, got, links, stop };
}

test.concurrent("через домашний компьютер название приходит раньше клипа", async () => {
  const { steps, got, links } = throughHome(SONG);
  expect(await until(() => steps.includes("load Кошка Соня"))).toBe(true);
  go(SONG);
  const song = await got;
  expect(song.title).toBe("Кошка Соня");
  const file = links.file(song.clip, "ready.mp4");
  expect(file).toBeTruthy();
  // Площадка отдала 48 кГц, а приставка Яндекс ТВ играет только 44,1
  expect([await rateOf(`${fake}/clip.mp4`), await rateOf(file!)]).toEqual([48_000, 44_100]);
}, 20_000);
test.concurrent("длинный через домашний компьютер: отмена доходит и туда", async () => {
  const { steps, got, stop } = throughHome(FILM);
  const end = kind(got);
  expect(await until(() => steps.includes("long Кошка Соня") && existsSync(pid(FILM)))).toBe(true);
  const alive = () => existsSync(`/proc/${readFileSync(pid(FILM), "utf8").trim()}`);
  await Bun.sleep(300);
  expect(alive()).toBe(true);
  stop.abort();
  expect(await end).toBe("AbortError");
  expect(await until(() => !alive(), 12_000)).toBe(true); // у помощника своя отсрочка, 5 секунд
}, 25_000);
test.concurrent("старый сервер о названии не знает: помощник отвечает ему, как раньше", async () => {
  go(OLD);
  const r = await fetch(`${url}/lend`, { method: "POST", body: OLD, headers: { "X-Lend": "1" } });
  expect(await r.json()).toMatchObject({ song: { title: "Кошка Соня" } });
}, 20_000);
test.concurrent("куски клипа: у каждого метка файла, а заменили файл, и по старой метке приходит он весь", async () => {
  const file = `${data}/home/clips/pieces_test.mp4`;
  const part = async (more = {}) => {
    const r = await fetch(`${url}/clip/pieces_test`, { headers: { Range: "bytes=2-4", ...more } });
    return [r.status, await r.text(), r.headers.get("content-range"), r.headers.get("etag")];
  };
  writeFileSync(file, "0123456789");
  const tag = `"${version(file)}"`;
  expect(await part()).toEqual([206, "234", "bytes 2-4/10", tag]);
  expect(await part({ "If-Range": tag })).toEqual([206, "234", "bytes 2-4/10", tag]);
  await Bun.sleep(20);
  writeFileSync(file, "abcdefghij"); // размер тот же
  const fresh = `"${version(file)}"`;
  expect(fresh).not.toBe(tag);
  expect(await part({ "If-Range": tag })).toEqual([200, "abcdefghij", null, fresh]);
});
