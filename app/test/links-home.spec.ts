import { afterAll, beforeAll, expect, test } from "bun:test";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";

import { tmpdir } from "node:os";

import { Fail } from "../server/errors.ts";
import { fixKeyframes } from "../server/keyframes.ts";
import { borrowFrom, linkId, Links } from "../server/links.ts";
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
const GRACE = 60;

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
  // Открытые группы кадров, как у площадок: опорными помечены и те кадры, с которых Chrome начать не может
  const open = ["-x264-params", "open-gop=1:keyint=5:bframes=2:scenecut=0"];
  await Bun.spawn([...sample, "-pix_fmt", "yuv420p", "-c:v", "libx264", ...open, "-c:a", "aac", `${fake}/clip.mp4`])
    .exited;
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
  // Ложные опорные кадры убраны после последней пересборки, и в готовом файле их нет
  expect((await fixKeyframes(file!)).n).toBe(0);
  copyFileSync(`${fake}/clip.mp4`, `${data}/raw.mp4`);
  expect((await fixKeyframes(`${data}/raw.mp4`)).n).toBeGreaterThan(0);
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
