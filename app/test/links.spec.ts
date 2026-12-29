/** Клипы по ссылке: отмена и название раньше клипа, без сети. */
import { afterAll, expect, test } from "bun:test";
import { getEventListeners } from "node:events";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import type { Song } from "../shared.ts";
import { Fail } from "../server/errors.ts";
import { Links, type Report } from "../server/links.ts";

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
  // После одних Bun.sleep обе цели WeakRef в Bun 1.5 ещё живы. Чтение через Bun.file
  // даёт закончиться текущей работе перед сборкой мусора (раньше здесь был ещё сервер).
  await Bun.file(import.meta.path).text();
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
