/** Домашний компьютер выручает сервер с клипами, у каждой площадки своя очередь, старое уступает место.
 *  Скачивает один настоящий ролик. Запуск: bun run test helper */
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import type { Song } from "../shared.ts";
import { Fail } from "../server/errors.ts";
import { borrowFrom, Links } from "../server/links.ts";
import { PORT } from "./port.ts";

const REAL = process.argv[2] ?? "https://vkvideo.ru/video205387401_165548505";
const data = mkdtempSync(`${tmpdir()}/helper-`);
let failed = 0;
function check(what: string, ok: boolean) {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what);
}
const kind = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (e instanceof Fail ? e.kind : String(e)),
  );
const tube = (id: string) => `https://www.youtube.com/watch?v=${id.repeat(11)}`;
const env = { ...process.env, SHOW_DATA: `${data}/home`, SHOW_PORT: `${PORT}`, VOICE_URL: "http://127.0.0.1:9" };
mkdirSync(`${data}/home/clips`, { recursive: true });
const home = Bun.spawn(["bun", "server/index.ts"], {
  cwd: `${import.meta.dir}/..`,
  env: { ...env, SHOW_LENDS: "1" },
  stdout: "ignore",
});
const url = `http://127.0.0.1:${PORT}`;
try {
  for (let i = 0; i < 80 && !(await fetch(url).catch(() => null)); i++) await Bun.sleep(100);

  let why = new Fail("bot");
  let tries = 0;
  const site = new Links(
    `${data}/site`,
    async () => {
      tries++;
      throw why;
    },
    0,
    {},
    borrowFrom(url),
  );
  const song = await site.add(REAL);
  const file = site.file(song.clip, "ready.mp4");
  check(`сервер отказал, ролик принёс домашний компьютер: ${song.title}`, !!file && statSync(file).size > 100_000);
  check("второй раз не качаем", (await site.add(REAL)).clip === song.clip && tries === 1);
  const song1 = `${data}/site/${song.clip}/song.json`;
  utimesSync(song1, 1, 1);
  await site.add(REAL);
  check("снова заказали: срок хранения пошёл заново", Date.now() - statSync(song1).mtimeMs < 60_000);
  why = new Fail("gone");
  check("удалённый ролик у помощника не просим", (await kind(site.add(tube("a")))) === "gone");
  const bare = await fetch(`${url}/lend`, { method: "POST", body: REAL });
  check("чужая страница в браузере попросить не может", bare.status === 403);
  const odd = await fetch(`${url}/lend`, { method: "POST", body: "http://127.0.0.1/", headers: { "X-Lend": "1" } });
  check("качает только с наших площадок", odd.status === 400);

  why = new Fail("bot");
  const alone = new Links(`${data}/alone`, () => Promise.reject(why), 0, {}, borrowFrom("http://127.0.0.1:9"));
  check("компьютер выключен: гость видит настоящую причину", (await kind(alone.add(tube("b")))) === "bot");

  let asked = 0;
  let lent = 0;
  const robot = new Links(
    `${data}/robot`,
    () => (asked++, Promise.reject(new Fail("bot"))),
    0,
    {},
    () => (lent++, Promise.reject(new Fail("gone"))),
  );
  await kind(robot.add(tube("c")));
  await kind(robot.add(tube("d")));
  check("после «вы робот?» сразу просим помощника", asked === 1 && lent === 2);

  const order: string[] = [];
  const lines = new Links(
    `${data}/lines`,
    async (link) => {
      const name = new URL(link).hostname;
      order.push(`+${name}`);
      await Bun.sleep(300);
      order.push(`-${name}`);
      throw new Fail("gone");
    },
    0,
  );
  const links = [tube("e"), tube("f"), "https://rutube.ru/video/1/"];
  await Promise.allSettled(links.map((l) => lines.add(l)));
  const [y, r] = ["www.youtube.com", "rutube.ru"];
  check(
    "площадки не ждут друг друга, внутри по одному",
    order.slice(0, 2).join() === `+${y},+${r}` && order.at(-2) === `+${y}` && order.at(-1) === `-${y}`,
  );

  // Место кончилось: уходят старые, свежие остаются
  const put = (id: string, hours: number) => {
    mkdirSync(`${data}/disk/${id}`, { recursive: true });
    writeFileSync(`${data}/disk/${id}/ready.mp4`, "x".repeat(1000));
    writeFileSync(`${data}/disk/${id}/song.json`, "{}");
    const at = Date.now() / 1000 - hours * 3600;
    utimesSync(`${data}/disk/${id}/ready.mp4`, at, at);
  };
  put("oldest", 10);
  put("older", 5);
  put("fresh", 1);
  const gone = () => Promise.reject<Song>(new Fail("gone"));
  const disk = new Links(`${data}/disk`, gone, 0, {}, undefined, 2000);
  check(
    "место кончилось: старый клип уступил",
    (await kind(disk.add(tube("g")))) === "gone" && !existsSync(`${data}/disk/oldest`),
  );
  check("остальные на месте", existsSync(`${data}/disk/older`) && existsSync(`${data}/disk/fresh`));
  const tight = new Links(`${data}/disk`, gone, 0, {}, undefined, 500);
  check(
    "свежие не трогаем и честно отказываем",
    (await kind(tight.add(tube("h")))) === "full" && existsSync(`${data}/disk/fresh`),
  );
} finally {
  home.kill();
  rmSync(data, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
