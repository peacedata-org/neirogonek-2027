/** Сторож и дежурство: deploy/watch.py и deploy/duty.py. Сайт и почта не нужны, вместо звонка дежурному свой сервер */
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

const deploy = `${import.meta.dir}/../../deploy`;
const dir = mkdtempSync(`${tmpdir()}/duty-`);
mkdirSync(`${dir}/duty`);
let rings = 0;
let answer = 200;
const hook = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch: () => {
    rings++;
    return new Response("", { status: answer });
  },
});
writeFileSync(`${dir}/.env`, `ADMIN_KEY=x\nDUTY_HOOK=http://127.0.0.1:${hook.port}/key\n`);
afterAll(() => {
  hook.stop(true);
  rmSync(dir, { recursive: true });
});

const env = {
  ...process.env,
  WATCH_DATA: dir,
  WATCH_SITE: "http://127.0.0.1:9",
  PYTHONDONTWRITEBYTECODE: "1",
  PYTHONPATH: deploy,
  no_proxy: "127.0.0.1",
};
async function run(...cmd: string[]) {
  const p = Bun.spawn(cmd, { env, stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  if (await p.exited) throw new Error(err);
  return out;
}
/** Код на Python после import duty, watch. Ответ кладёт в out */
const py = async (code: string) =>
  JSON.parse(await run("python3", "-c", `import json, duty, watch\nout = []\n${code}\nprint(json.dumps(out))`));

test("журнал: новое зовёт один раз, знакомое только через 20 повторов, тихое никогда", async () => {
  const code = `
book = {}
def came(key, n=1, text="беда", level="error"):
    book["open"] = {}
    duty.news(book, [{"key": key, "level": level, "source": "Страница", "text": text, "place": "Chrome", "n": n}], 1000)
    out.append(len(book["open"]))
came("a"); came("a", 5); came("a", 21); came("b", text="беда"); came("c", text="другая"); came("d", text="тихо", level="info")`;
  expect(await py(code)).toEqual([1, 0, 1, 0, 1, 0]);
});

test("поломка: одна запись, пока не прошла. Сайт лежит: о прежних поломках ничего не известно", async () => {
  const code = `
book, ok = {}, (5, 200)
def look(broken, rooms):
    book["open"] = {}
    duty.harm(book, broken, rooms, 1000)
    out.append(list(book["open"]))
memory, down = {"Память 97%": "Перезапустите"}, {watch.DOWN: "Причина"}
road = {watch.DOWN + " из дома, а сервер отвечает": "Причина"}
look(memory, ok); look({"Память 98%": "Перезапустите"}, ok)
look(down, None); look(road, None); look(memory, ok)
look({}, None); look(memory, ok)
look({}, ok); look(memory, ok)`;
  expect(await py(code)).toEqual([["Память N%"], [], ["Сайт не открывается"], [], [], [], [], [], ["Память N%"]]);
});

test("150 комнат: одна запись, следующая только после того, как стало меньше ста", async () => {
  const code = `
book = {}
for taken in (149, 150, 170, 120, 160, None, 99, 150):
    book["open"] = {}
    duty.harm(book, {}, taken and (taken, 200), 1000)
    out.append(len(book["open"]))
book["open"] = {}
duty.letter(book, watch.CROWDED + ": занято 150", "Занято 150", 1000)
out.append(len(book["open"]))`;
  expect(await py(code)).toEqual([0, 1, 0, 0, 0, 0, 0, 1, 0]);
});

test("предел: чужие ошибки не съедают звонки о поломках", async () => {
  const code = `
now = 1_800_000_000
spam, harm = {"new": True}, {"new": True, "alarm": True}
def due(entries, calls=0, alarms=0, called=now - 60):
    day = duty.time.strftime("%Y-%m-%d", duty.time.gmtime(now + 3 * 3600))
    book = {"open": dict(enumerate(entries)), "day": day, "calls": calls, "alarms": alarms, "full": False, "called": called}
    out.append(duty.due(book, now))
due([]); due([spam]); due([spam], calls=24)
due([spam, harm], calls=24); due([harm], alarms=12); due([harm], 24, 12)
due([{"alarm": True}]); due([{"alarm": True}, spam], calls=24)
due([{"alarm": True}, spam], calls=24, called=now - 3600); due([{}], called=0)`;
  const calls = [null, "calls", "full", "alarms", "calls", "full", null, "full", "alarms", "calls"];
  expect(await py(code)).toEqual(calls);
});

test("другая дорога открылась: так и сказано, а поломка та же самая", async () => {
  const code = `
import subprocess
def ways(**codes):
    going = {road: subprocess.Popen(["sh", "-c", f"exit {code}"]) for road, code in codes.items()}
    [(what, about)] = watch.explain({watch.DOWN: "Причина"}, going).items()
    out.append([what, "прокси" in about, watch.name(what) == watch.DOWN])
ways(server=1, proxy=1); ways(server=1, proxy=0); ways(server=0, proxy=1); ways()`;
  const [no, yes] = ["Сайт не открывается", "Сайт не открывается из дома, а сервер отвечает"];
  expect(await py(code)).toEqual([
    [no, false, true],
    [yes, true, true],
    [yes, false, true],
    [no, false, true],
  ]);
});

test("в причине нет адресов", async () => {
  const code = `
from urllib.error import HTTPError, URLError
for e in (URLError(ConnectionRefusedError(111, "Connection refused")), HTTPError("https://a.example/key", 502, "Bad", {}, None),
          TimeoutError("timed out"), ValueError("unknown url type: 'https://a.example/key'"), OSError("no route to 192.0.2.1:443 (a.example)")):
    out.append(watch.why(e))`;
  expect(await py(code)).toEqual([
    "ConnectionRefusedError: [Errno 111] Connection refused",
    "HTTP 502",
    "TimeoutError: timed out",
    "ValueError: unknown url type: …",
    "OSError: no route to … …",
  ]);
});

const book = () => JSON.parse(readFileSync(`${dir}/duty/book.json`, "utf8"));
const letter = () => run(`${deploy}/duty.py`, "letter", "Память 97%", "Память 97%.\n\nПерезапустите.");

test("не дозвонились: следующий запуск звонит снова. Четыре запуска разом звонят один раз", async () => {
  writeFileSync(`${dir}/duty/book.json`, "{}");
  answer = 500;
  expect(await letter()).not.toContain("127.0.0.1");
  expect([rings, book().called, book().alarms]).toEqual([1, 0, 0]);
  answer = 200;
  await Promise.all([letter(), letter(), letter(), letter()]);
  expect([rings, book().alarms, Object.keys(book().open)]).toEqual([2, 1, ["Память N%"]]);
});

test("запоздавший взгляд не затирает свежий", async () => {
  writeFileSync(`${dir}/duty/book.json`, "{}");
  const code = `
env, now = watch.settings(), duty.time.time()
for broken, ago in (({watch.DOWN: "Причина"}, 5), ({}, 9), ({watch.DOWN: "Причина"}, 1)):
    duty.report(env, [], (broken, None if broken else (5, 200)), [], now - ago)
out.append(json.loads(duty.BOOK.read_text())["alarms"])`;
  expect((await run("python3", "-c", `import json, duty, watch\nout = []\n${code}\nprint(out)`)).trim()).toEndWith(
    "[1]",
  );
});
