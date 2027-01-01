/** Сторож и дежурство: deploy/watch.py и deploy/duty.py. Сайт и почта не нужны, вместо звонка дежурному свой сервер */
import { afterAll, expect, test } from "bun:test";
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
const settings = `ADMIN_KEY=x\nMAIL_HOST=x\nMAIL_USER=a@b\nMAIL_PASSWORD=x\nDUTY_HOOK=http://127.0.0.1:${hook.port}/key\n`;
writeFileSync(`${dir}/.env`, settings);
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
async function run(cmd: string[], more: Record<string, string> = {}) {
  const p = Bun.spawn(cmd, { env: { ...env, ...more }, stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  if (await p.exited) throw new Error(err);
  return out;
}
/** Код на Python после import duty, watch. Ответ кладёт в out, его печатаем последней строкой */
async function py(code: string, more: Record<string, string> = {}) {
  const all = `import json, sys, time, duty, watch\nout = []\n${code}\nprint(json.dumps(out))`;
  return JSON.parse((await run(["python3", "-c", all], more)).trim().split("\n").at(-1)!);
}
/** Сторож и дежурство целиком, без сети и ожиданий. turn: минута сторожа, he: пятиминутка дежурства. Что им видно, говорим по порядку.
 *  З: звонок, П: письмо о поломке, Н: «Наладилось» */
let plays = 0;
async function scene(code: string) {
  const data = `${dir}/play${plays++}`;
  mkdirSync(`${data}/duty`, { recursive: true });
  writeFileSync(`${data}/.env`, settings);
  const world = `
down, ok = ({watch.DOWN: "Причина"}, {}, None), ({}, {}, (5, 200))
def red(what="Память 97%"): return {what: "Перезапустите"}, {what: None}, (5, 200)
def busy(n): return {}, {}, (n, 200)
view, said, lost, entries, mail = [], [], [], [], [True]
watch.look = lambda key: view.pop(0) if len(view) > 1 else view[0]
watch.roads = dict
def post(env, subject, text, *a):
    if not mail[0]: raise OSError("почта лежит")
    said.append("Н" if "Наладилось" in subject else "П")
real, watch.post = watch.post, post
duty.ring = lambda hook: said.append("З")
duty.journal = watch.admin = lambda *a: [{"key": k, "level": "error", "source": k, "text": k, "place": k, "n": 1, "last": 1} for k in entries]
duty.SOON = duty.LATER = 0
def call(module, args, views):
    view[:] = views or view
    sys.argv = ["", *args]
    time.sleep(0.02)
    module.main()
def wake(env, *args, **k):
    if not lost: call(duty, [x for a in args for x in (a if isinstance(a, list) else [a])], [])
watch.wake = wake
def note(work):
    said.clear(); work(); out.append("".join(said))
def turn(*views): note(lambda: call(watch, [], views))
def he(*views): note(lambda: call(duty, [], views))
def book(text='{"seen": {}, "open": {}}'): duty.BOOK.write_text(text)
`;
  return { data, result: await py(world + code, { WATCH_DATA: data }) };
}

const play = async (code: string) => (await scene(code)).result;

test.concurrent("журнал: новое зовёт один раз, знакомое только через 20 повторов, тихое никогда", async () => {
  const code = `
book = {"seen": {}}
def came(key, n=1, text="беда", level="error"):
    book["open"] = {}
    duty.news(book, [{"key": key, "level": level, "source": "Страница", "text": text, "place": "Chrome", "n": n}], 1000)
    out.append(len(book["open"]))
came("a"); came("a", 5); came("a", 21); came("b", text="беда"); came("c", text="другая"); came("d", text="тихо", level="info")`;
  expect(await py(code)).toEqual([1, 0, 1, 0, 1, 0]);
});

test.concurrent("поломка: одна запись, пока не прошла. Сайт лежит: о прежних поломках ничего не известно", async () => {
  const code = `
book, ok = {}, (5, 200)
def look(broken, rooms):
    book["open"] = {}
    duty.harm(book, broken, rooms, {watch.name(x) for x in broken}, 1000)
    out.append(list(book["open"]))
memory, down = {"Память 97%": "Перезапустите"}, {watch.DOWN: "Причина"}
road = {watch.DOWN + " из дома, а сервер отвечает": "Причина"}
look(memory, ok); look({"Память 98%": "Перезапустите"}, ok)
look(down, None); look(road, None); look(memory, ok)
look({}, None); look(memory, ok)
look({}, ok); look(memory, ok)`;
  expect(await py(code)).toEqual([["Память N%"], [], ["Сайт не открывается"], [], [], [], [], [], ["Память N%"]]);
});

test.concurrent("150 комнат: одна запись, следующая только после того, как стало меньше ста", async () => {
  const code = `
book = {}
for taken in (149, 150, 170, 120, 160, None, 99, 150):
    book["open"] = {}
    duty.harm(book, {}, taken and (taken, 200), set(), 1000)
    out.append(len(book["open"]))
book["open"] = {}
duty.letter(book, watch.CROWDED + ": занято 150", "Занято 150", 1000)
out.append(len(book["open"]))`;
  expect(await py(code)).toEqual([0, 1, 0, 0, 0, 0, 0, 1, 0]);
});

test.concurrent("предел: чужие ошибки не съедают звонки о поломках", async () => {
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

test.concurrent("другая дорога открылась: так и сказано, а поломка та же самая", async () => {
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

test.concurrent("в причине нет адресов", async () => {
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

test.concurrent("упал, поднялся, снова упал между пятиминутками: звонок о каждой поломке", async () => {
  // Второй раз письма ещё не было, а поломка уже прошла. В третий вызов сторожа не дошёл, поломку находит сама пятиминутка
  expect(await play("book()\nfor x in (down, down, ok, ok, down): turn(x)")).toEqual(["З", "П", "", "Н", "З"]);
  expect(await play("book()\nfor x in (down, ok, down): turn(x)")).toEqual(["З", "", "З"]);
  expect(await play("book()\nfor x in (down, ok): turn(x)\nlost.append(1); turn(down); he(down)")).toEqual([
    "З",
    "",
    "",
    "З",
  ]);
});

test.concurrent("письма на паузе: почту не трогаем, дежурного зовём как обычно", async () => {
  // Здесь настоящий post, подменена только сама почта
  const code = `
watch.post = real
class Box:
    def __init__(self, *a, **k): said.append("П")
    def __enter__(self): return self
    def __exit__(self, *a): pass
    def login(self, *a): pass
    def send_message(self, m): pass
watch.smtplib.SMTP_SSL = Box
env = watch.DATA / ".env"
plain = env.read_text()
def days():
    for x in (down, down, down, ok, ok): turn(x)
book()
env.write_text(plain + "MAIL_PAUSE=1\\n"); days()
env.write_text(plain + "MAIL_PAUSE=\\n"); days()`;
  expect(await play(code)).toEqual(["З", "", "", "", "", "З", "П", "", "", "П"]);
});

test.concurrent("дежурство увидело первым: сторож о том же второй раз не зовёт", async () => {
  expect(await play("book()\nturn(ok); he(down); turn(down); turn(down); he(down)")).toEqual(["", "З", "", "П", ""]);
});

test.concurrent("комнаты 150, 99 и снова 150: звонок каждый раз. Почта лежит: звонок всё равно один", async () => {
  expect(await play("book()\nfor n in (150, 160, 99, 150): turn(busy(n))")).toEqual(["ЗП", "", "", "ЗП"]);
  expect(await play("book(); mail[0] = False\nfor n in (150, 150, 150): turn(busy(n))")).toEqual(["З", "", ""]);
});

test.concurrent("книги ещё нет: забываем старый журнал, но не поломку и не наплыв", async () => {
  const later = "entries.append('старое'); he(ok); entries.append('новое'); he(ok)";
  expect(await play(`turn(down); ${later}`)).toEqual(["З", "", "З"]);
  expect(await play(`lost.append(1); turn(down); lost.clear(); turn(down, ok); ${later}`)).toEqual(["", "ЗП", "", "З"]);
  expect(await play(`turn(busy(150)); ${later}`)).toEqual(["ЗП", "", "З"]);
  expect(
    await play("entries.append('старое'); he(red()); out.append(list(json.loads(duty.BOOK.read_text())['open']))"),
  ).toEqual(["З", ["Память N%"]]);
});

test.concurrent("«Наладилось» не ушло, а сайт снова упал: это новая поломка, и звонок, и письмо", async () => {
  const fixed = "book()\nturn(bad); turn(bad); mail[0] = False; turn(ok); turn(ok); mail[0] = True";
  const again = ["З", "П", "", "", "З", "П"];
  expect(await play(`bad = down; ${fixed}; mail[0] = False; turn(bad); mail[0] = True; turn(bad)`)).toEqual(again);
  // Перед возвращением показатель побыл жёлтым
  const yellow = "mail[0] = False; turn(({}, {'Память 91%': None}, (5, 200))); turn(bad); mail[0] = True; turn(bad)";
  expect(await play(`bad = red(); ${fixed}; ${yellow}`)).toEqual([...again.slice(0, 4), "", "З", "П"]);
});

test.concurrent("книга не читается: откладываем её, о поломке звоним, о старом журнале нет", async () => {
  const later = "entries.append('старое'); he(ok); entries.append('новое'); he(ok)";
  const broken = await scene(`book('{"open": {'); turn(down); ${later}`);
  expect(broken.result).toEqual(["З", "", "З"]);
  expect(readFileSync(`${broken.data}/duty/book.json.bad`, "utf8")).toBe('{"open": {');
  expect(await play(`book('[]'); ${later}`)).toEqual(["", "З"]);
  const good = await scene("book(); he(ok)");
  expect(good.result).toEqual([""]);
  expect(existsSync(`${good.data}/duty/book.json.bad`)).toBe(false);
});

test.concurrent("здоровье мигнуло красным один раз: пятиминутка не звонит", async () => {
  expect(await play("book()\nhe(red(), ok); he(red(), red('Диск 98%')); he(red(), red('Память 98%'))")).toEqual([
    "",
    "",
    "З",
  ]);
});

/** Простой: n вечеров из скольки, red: уже тревога, since: с какого времени, по мнению сервера */
const IDLE = `
def idle(n, red=True, since=None):
    what = f"Клипы подолгу стоят. Вечеров за 10 минут: {n} из 9"
    return ({what: "Из каждых 100 минут просмотра клип стоит 12"} if red else {}), {what: since}, (9, 200)
def dead(*more):
    broken, near, rooms = more[0] if more else ok
    return {watch.CLIPS: "Причина: HTTP 502", **broken}, near, rooms
`;

test.concurrent("клипы подолгу стоят: один звонок, одно письмо и одно «Наладилось», сколько бы ни дрожало у порога", async () => {
  const code = `${IDLE}book()
for x in (idle(3), idle(4), idle(5), idle(4, False), idle(3), idle(2, False), idle(2, False), ok, idle(2, False), ok, ok, ok): turn(x)`;
  expect(await play(code)).toEqual(["З", "П", ...Array.from({ length: 8 }, () => ""), "Н", ""]);
  // Пожелтело и прошло само: никого не будим
  expect(await play(`${IDLE}book()\nfor x in (ok, idle(2, False), idle(2, False), ok, ok): turn(x)`)).toEqual(
    Array.from({ length: 5 }, () => ""),
  );
});

test.concurrent("в письме время, с которого это видно серверу, а не сторожу", async () => {
  const code = `
texts = []
now = 1_800_000_000
what = "Клипы подолгу стоят. Вечеров за 10 минут: 4 из 9"
book = {}
for i in range(2): watch.count(book, {what: "Чините"}, {what: now - 600}, (9, 200), now - 60, now + i * 60)
out.extend(watch.letters(book, (9, 200)))
later = {}
watch.count(later, {what: "Чините"}, {what: now + 600}, (9, 200), now - 60, now)  # часы сервера убежали вперёд
out.append(later[watch.name(what)]["since"] - now)`;
  const what = "Клипы подолгу стоят. Вечеров за 10 минут: 4 из 9";
  expect(await py(code)).toEqual([
    [
      "Клипы подолгу стоят. Вечеров за N минут: N из N",
      what,
      `${what}, с 10:50 МСК.\n\nЧините.\n\nhttp://127.0.0.1:9/admin`,
    ],
    0,
  ]);
});

test.concurrent("клипы не отдаются: письмо об этом, а о том, что они ещё и стоят, второго нет", async () => {
  // Сначала видно простой, потом причину: о причине пишем, она точнее
  const both = `${IDLE}book()\nfor x in (idle(3), idle(3), dead(idle(5)), dead(idle(5)), idle(5), idle(5), ok, ok): turn(x)`;
  expect(await play(both)).toEqual(["З", "П", "З", "П", "", "Н", "", "Н"]);
  // Сначала причину. Простой виден ещё несколько минут после починки, и дежурный о нём не звонит тоже
  const tail = "for x in (idle(5), idle(5), idle(4), idle(3), ok): turn(x); he(x)";
  expect(await play(`${IDLE}book()\nfor x in (dead(), dead(idle(5)), dead(idle(5))): turn(x)\n${tail}`)).toEqual([
    ...["З", "П", ""],
    ...["", "", "Н", "", "", "", "", "", "", ""],
  ]);
});

test.concurrent("клипы не отдаются только домой: о простое у зрителей всё равно пишем", async () => {
  const code = `${IDLE}
def home(view): return {watch.HOME: "Причина", **view[0]}, *view[1:]
book()
for x in (home(ok), home(ok), home(idle(3)), home(idle(3)), ok, ok): turn(x)`;
  expect(await play(code)).toEqual(["З", "П", "З", "П", "", "НН"]);
});

test.concurrent("клип не приходит то домой, то никуда: счёт не сбивается, раньше времени «Наладилось» не пишем", async () => {
  const start = `${IDLE}
def home(view=ok): return {watch.HOME: "Причина", **view[0]}, *view[1:]
book()
`;
  const code = (views: string) => `${start}for x in (${views}, ok, ok): turn(x)`;
  const [turns, worse, stands, after, once, first, late] = await Promise.all([
    play(code("home(), dead(), home(), dead()")),
    play(code("home(), home(), dead(), dead()")),
    play(code("home(idle(3)), dead(idle(3)), home(idle(3)), dead(idle(3))")),
    play(code("home(), down, dead(), dead()")),
    play(code("dead(idle(3)), idle(3)")),
    play(code("idle(3), idle(3), dead(), dead()")),
    play(`${start}turn(home()); mail[0] = False; turn(dead()); mail[0] = True; turn(dead())`),
  ]);
  expect(turns).toEqual(["З", "ЗП", "", "З", "", "Н"]);
  expect(worse).toEqual(["З", "П", "З", "П", "", "НН"]);
  // Письма два: о дороге домой и о простое у зрителей
  expect(stands).toEqual(["З", "ЗПП", "", "З", "", "НН"]);
  // Между ними лежал сайт: что было до него, уже не в счёт, письмо одно
  expect(after).toEqual(["З", "З", "З", "П", "", "Н"]);
  // Клипы не отдались один раз, а стоят оба: о простое пишем. Стояли, а теперь не отдаются совсем: ещё не наладилось
  expect(once).toEqual(["З", "ЗП", "", "Н"]);
  expect(first).toEqual(["З", "П", "З", "П", "", "НН"]);
  // Письмо о дороге домой не ушло, а потом клип дважды не пришёл ниоткуда: пишем только об этом
  expect(late).toEqual(["З", "З", "П"]);
});

test.concurrent("клип другой дорогой: страница ошибки вместо него не считается", async () => {
  const site = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    routes: {
      "/tv": () => new Response("<!doctype html>"),
      "/clip/good": () => new Response("\0\0\0\x20ftypisom", { status: 206 }),
      "/clip/page": () => new Response("<!doctype html>"),
    },
    fetch: () => new Response("", { status: 404 }),
  });
  // Вместо сервера этот же компьютер: команда для него идёт последней
  mkdirSync(`${dir}/road`);
  writeFileSync(`${dir}/road/ssh`, '#!/bin/sh\nfor x; do :; done\nexec sh -c "$x"\n');
  chmodSync(`${dir}/road/ssh`, 0o755);
  const code = `
watch.urllib.request.getproxies = dict
for path in ("/tv", "/clip/good", "/clip/page", "/clip/none"): out.append(watch.opened(watch.roads(path), time.monotonic() + 5))`;
  try {
    const more = { WATCH_SITE: `http://127.0.0.1:${site.port}`, PATH: `${dir}/road:${process.env.PATH}` };
    expect(await py(code, more)).toEqual([["server"], ["server"], [], []]);
  } finally {
    site.stop(true);
  }
  // Ответа нет, а трубу держит открытой потомок: его не ждём
  const held = `
import subprocess
p = subprocess.Popen(["sh", "-c", "sleep 8 2>/dev/null & exit 0"], stdout=subprocess.PIPE)
began = time.monotonic()
out.extend([watch.opened({"server": p}, began + 0.25), time.monotonic() - began < 5])`;
  expect(await py(held)).toEqual([[], true]);
});

test.concurrent("сайт лёг, пока о клипах ещё не решили: письмо одно, о сайте", async () => {
  const code = `${IDLE}book()\nfor x in (dead(), down, down, dead(), ok, ok, ok): turn(x)`;
  expect(await play(code)).toEqual(["З", "З", "П", "", "Н", "", ""]);
  // Сайт поднялся, а клипов так и нет: теперь две неудачи подряд настоящие
  const still = `${IDLE}book()\nfor x in (dead(), down, down, dead(), dead(), ok, ok): turn(x)`;
  expect(await play(still)).toEqual(["З", "З", "П", "", "ПН", "", "Н"]);
});

test.concurrent("/admin не ответил, а страница открывается: о поломке ничего не известно, «Наладилось» не пишем", async () => {
  const blind = "blind = ({}, {}, None)";
  for (const bad of ["idle(3)", "dead()", "red()"]) {
    const code = `${IDLE}${blind}\nbook()\nfor x in (${bad}, ${bad}, blind, blind, blind, ${bad}, blind, ok, ok): turn(x)`;
    expect(await play(code)).toEqual(["З", "П", "", "", "", "", "", "", "Н"]);
  }
  // Ещё не решили: и счёт на том же месте
  expect(await play(`${IDLE}${blind}\nbook()\nfor x in (dead(), blind, dead()): turn(x)`)).toEqual(["З", "", "П"]);
  // А сам сайт открылся, и об этом известно
  expect(await play(`${IDLE}${blind}\nbook()\nfor x in (down, down, blind, blind): turn(x)`)).toEqual([
    ...["З", "П", "", "Н"],
  ]);
});

test.concurrent("клипы отдались, но всё равно стоят: через несколько минут пишем и об этом", async () => {
  const code = `${IDLE}book()\nfor x in (dead(idle(5)), dead(idle(5)), *[idle(5)] * 12): turn(x)`;
  const said = await play(code);
  expect(said.slice(0, 4)).toEqual(["З", "П", "", "Н"]);
  expect(said.slice(4).join("")).toBe("ЗП");
  expect(said.lastIndexOf("З")).toBeGreaterThan(6);
});

// По одному: срок ответа здесь сжат до полусекунды, рядом с двумя десятками python3 обычный ответ опоздает
test("проба клипа: ошибка, не клип, домашний интернет, прежний сервер", async () => {
  let clip: () => Response | Promise<Response> = () => new Response("");
  let data: object = {};
  const asked: (string | null)[] = [];
  let other: string[] = [];
  const site = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(q) {
      const { pathname, search } = new URL(q.url);
      if (pathname === "/tv") return new Response("");
      if (pathname === "/admin/enter") return new Response("", { headers: { "Set-Cookie": "a=b; Path=/" } });
      if (pathname === "/admin/data") return Response.json(data);
      asked.push(`${pathname}${search} ${q.headers.get("range")}`);
      return clip();
    },
  });
  try {
    const sign = { level: "warn", what: "Клипы подолгу стоят. Вечеров за 10 минут: 2 из 9", todo: "", since: 9000 };
    const now = {
      signs: [sign, { level: "bad", what: "Память 97%", todo: "Чините" }],
      census: { taken: 5 },
      limit: 200,
    };
    /** ways: что ответили другие дороги, команда оболочки на каждую. Настоящие прокси и сервер не трогаем */
    const look = async (online = true, ways: Record<string, string> = {}) => {
      const code = `
import subprocess
asked = []
def roads(path):
    asked.append(path)
    return {road: subprocess.Popen(["sh", "-c", way], stdout=subprocess.PIPE) for road, way in ${JSON.stringify(ways)}.items()}
watch.online, watch.roads, watch.CLIP, watch.NET = lambda: ${online ? "True" : "False"}, roads, 0.5, 1
out.extend([watch.look("x"), asked])`;
      const [seen, paths] = await py(code, { WATCH_SITE: `http://127.0.0.1:${site.port}` });
      other = paths;
      if (!seen) return "неизвестно";
      const [broken, near, rooms] = seen;
      expect([near, rooms]).toEqual([{ [sign.what]: 9, "Память 97%": null }, [5, 200]]);
      return Object.entries(broken).map(([what, about]) => `${what}: ${String(about).split(". ")[0]}`);
    };
    const memory = "Память 97%: Чините";
    data = now;
    expect([await look(), asked]).toEqual([[memory], []]); // прежний сервер, пробы ещё не знает
    data = { ...now, probe: "/clip/abcdefghijk?v=1" };
    clip = () => new Response("\0\0\0\x20ftypisom", { status: 206 });
    expect([await look(), asked]).toEqual([[memory], ["/clip/abcdefghijk?v=1 bytes=0-1023"]]);
    const bad = (why: string) => [`Клипы не отдаются: Причина: ${why}`, memory];
    clip = () => new Response("", { status: 502 });
    expect(await look()).toEqual(bad("HTTP 502"));
    expect(await look(false)).toEqual(bad("HTTP 502")); // ответил сам сервер, интернет ни при чём
    clip = () => new Response("<!doctype html>");
    expect(await look()).toEqual(bad("ValueError: вместо клипа пришло другое, байт: 15"));
    expect(other).toEqual([]); // сервер ответил, другие дороги не нужны
    clip = () => Bun.sleep(3000).then(() => new Response(""));
    const late = "TimeoutError: не ответил за 0 с";
    expect(await look()).toEqual(bad(late));
    expect(other).toEqual(["/clip/abcdefghijk?v=1"]); // тем же клипом
    const [film, page] = ["echo 0000ftypisom", "echo '<!doctype html>'"];
    expect(await look(true, { proxy: "exit 28", server: "exec sleep 30" })).toEqual(bad(late));
    expect(await look(true, { proxy: page, server: page })).toEqual(bad(late));
    const home = [`Из дома клипы не отдаются, а сервер отвечает: Причина: ${late}`, memory];
    expect(await look(true, { proxy: film, server: "exec sleep 30" })).toEqual(home);
    expect(await look(true, { proxy: page, server: `sleep 0.3; ${film}` })).toEqual(home);
    expect(await look(false)).toBe("неизвестно"); // дома как раз пропал интернет
  } finally {
    site.stop(true);
  }
}, 20_000);

test("у домена два адреса: молчит один, и сторож говорит про вход, а не про весь сайт", async () => {
  const site = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") });
  const here = `http://127.0.0.1:${site.port}`;
  /** doors: что ответил каждый адрес домена, команда оболочки на каждый. Настоящие адреса не трогаем.
   *  Ответ: что сломано, о чём сторож судить не берётся, и уложился ли он в срок */
  const look = (doors: Record<string, string>, base = here) => {
    const code = `
import subprocess
doors = ${JSON.stringify(doors)}
watch.addresses = lambda: sorted(doors)
watch.knock = lambda address: subprocess.Popen(["sh", "-c", doors[address]])
watch.online, watch.DOOR = lambda: True, 0.5
began = time.monotonic()
broken, near, rooms = watch.look("")
out.extend([sorted(broken), sorted(near), time.monotonic() - began < 3])`;
    return py(code, { WATCH_SITE: base });
  };
  const second = "Один из входов на сайт молчит";
  // 28 у curl это «не ответил за срок», 7 это отказ в соединении
  try {
    expect(await look({ a: "exit 0", b: "exit 0" })).toEqual([[], [], true]);
    expect(await look({ a: "exit 28" })).toEqual([[], [], true]); // адрес один: отдельно в него не стучимся
    expect(await look({ a: "exit 0", b: "exit 28" })).toEqual([[second], [], true]);
    expect(await look({ a: "exit 0", b: "exec sleep 30" })).toEqual([[second], [], true]); // молчит: его не ждём
    // Вход закрыт отказом, руками или своим сторожем: гость сразу идёт на другой адрес, это не поломка
    expect(await look({ a: "exit 0", b: "exit 7" })).toEqual([[], [], true]);
    // Не ответил ни один, а сайт открылся: о входах судить не берёмся, прежняя запись о них остаётся
    expect(await look({ a: "exit 28", b: "exit 28" })).toEqual([[], [second], true]);
    // Сайт у сторожа не открылся, а один адрес страницу только что отдал: сайт жив, сломан вход
    expect(await look({ a: "exit 0", b: "exit 28" }, "http://127.0.0.1:9")).toEqual([[second], [], true]);
    expect(await look({ a: "exit 28", b: "exit 28" }, "http://127.0.0.1:9")).toEqual([
      ["Сайт не открывается"],
      [second],
      true,
    ]);
  } finally {
    site.stop(true);
  }
  // Молчащий адрес сторож дальше обходит: иначе здоровье и клипы он видел бы через раз
  const pinned = `
import socket
watch.SITE = "https://example.test"
seen = []
socket.getaddrinfo = lambda name, *more, **kind: seen.append(name) or []
watch.pin("192.0.2.7")
socket.getaddrinfo("example.test", 443)
socket.getaddrinfo("ya.ru", 443)
out.extend(seen)`;
  expect(await py(pinned)).toEqual(["192.0.2.7", "ya.ru"]);
  // VPN может принять соединение и оборвать TLS: отказ входа виден только по прямому маршруту.
  const routes = `
import subprocess
subprocess.check_output = lambda cmd, **kw: "default dev tun0\\ndefault dev eth0" if cmd[-1] == "default" else "dev tun0"
out.append(watch.direct("192.0.2.7"))
subprocess.check_output = lambda *args, **kw: "dev eth0"
out.append(watch.direct("192.0.2.7"))`;
  expect(await py(routes)).toEqual([["--interface", "eth0"], []]);
  // «Наладилось» о входе приходит и без /admin, а пока о входах судить нельзя, запись остаётся
  const counted = `
told = lambda: {watch.SECOND: {"clean": 0, "seen": 2, "told": True, "clear": 0, "what": watch.SECOND, "todo": ""}}
for near in ({}, {watch.SECOND: None}):
    book = told()
    watch.count(book, {}, near, None, 0, 1)
    out.append(book[watch.SECOND]["clear"])`;
  expect(await py(counted)).toEqual([1, 0]);
}, 20_000);

test("сторож укладывается в срок, что бы ни застряло", async () => {
  // Сроки сжаты в двадцать раз: 50 секунд это 2,5
  const slow = (mail: number) => `
import os, smtplib
class Yes:
    def close(self): pass
for x in ("SITED", "NET", "LAUNCH", "ROADS", "BELL", "END", "MAIL"): setattr(watch, x, getattr(watch, x, 0) / 20)
def ask(url, *a):
    # Один сосед отвечает вовремя, другой завис. Иначе при нагрузке оба промахиваются
    # мимо NET (0,3 с) и вместо зависшей почты проверяем отсутствие интернета.
    if url in watch.OTHERS:
        time.sleep(0.15 if url == watch.OTHERS[0] else 30)
        return Yes()
    time.sleep(0.5)
    raise TimeoutError("timed out")
class Mail:
    def __init__(self, *a, **k): time.sleep(${mail})
    def __enter__(self): return self
    def __exit__(self, *a): pass
    def login(self, *a): pass
    def send_message(self, m): out.append(str(m["Subject"]))
watch.ask, smtplib.SMTP_SSL = ask, Mail
watch.BOOK.write_text(json.dumps({watch.DOWN: {"since": 1, "seen": 1, "told": False, "clear": 0}}))
began = time.monotonic()
watch.main()
p = json.loads(watch.BOOK.read_text())[watch.DOWN]
out.extend([p["seen"], p["told"], time.monotonic() - began < 3.5])`;
  mkdirSync(`${dir}/stuck`);
  for (const x of ["ssh", "curl", "systemd-run"]) {
    writeFileSync(`${dir}/stuck/${x}`, "#!/bin/sh\nexec sleep 30\n");
    chmodSync(`${dir}/stuck/${x}`, 0o755);
  }
  // Двенадцать поломок разом, и дежурство не запускается: вызов всё равно один, а письма уходят все
  const many = `
import os, smtplib, subprocess
for x in ("LAUNCH", "BELL", "END", "MAIL"): setattr(watch, x, getattr(watch, x, 0) / 10)
class Mail:
    def __init__(self, *a, **k): time.sleep(0.15)
    def __enter__(self): return self
    def __exit__(self, *a): pass
    def login(self, *a): pass
    def send_message(self, m): out.append(1)
smtplib.SMTP_SSL = Mail
names = [f"Беда {x}" for x in "абвгдежзиклм"]
watch.look = lambda key: ({x: "Чините" for x in [*names, *extra]}, {}, (5, 200))
watch.BOOK.write_text(json.dumps({x: {"since": 1, "seen": 1, "told": False, "clear": 0} for x in names}))
watch.main()
out[:] = [len(out), len(open(os.environ["WATCH_DATA"] + "/calls").readlines())]`;
  writeFileSync(`${dir}/stuck/systemd-run`, "#!/bin/sh\necho x >>$WATCH_DATA/calls\nexec sleep 30\n");
  const go = (n: number, code: string) => {
    const data = `${dir}/slow${n}`;
    mkdirSync(data);
    writeFileSync(`${data}/.env`, settings);
    return py(code, { WATCH_DATA: data, PATH: `${dir}/stuck:${process.env.PATH}` });
  };
  const [sent, stuck, known, fresh] = await Promise.all([
    go(1, slow(0.6)),
    go(2, slow(30)),
    go(3, `extra = []${many}`),
    go(4, `extra = ["Новая"]${many}`),
  ]);
  expect([known, fresh]).toEqual([
    [12, 1],
    [12, 1],
  ]);
  expect(sent).toEqual(["Нейрогонёк: Сайт не открывается", 2, true, true]);
  expect(stuck).toEqual([2, false, true]);
});

test.concurrent("timer.sh гасит и быстрые звонки, а чужие службы не трогает", async () => {
  const home = `${dir}/timer`;
  for (const d of ["bin", "deploy", "data"]) mkdirSync(`${home}/${d}`, { recursive: true });
  copyFileSync(`${deploy}/timer.sh`, `${home}/deploy/timer.sh`);
  writeFileSync(`${home}/bin/systemctl`, `#!/bin/sh\necho "$*" >>${home}/calls\n`);
  for (const x of ["bin/systemctl", "deploy/timer.sh"]) chmodSync(`${home}/${x}`, 0o755);
  /** Какие службы остановлены и какие таймеры выключены */
  const quits = async (data: string, ...args: string[]) => {
    writeFileSync(`${home}/data/.env`, data);
    writeFileSync(`${home}/calls`, "");
    await run([`${home}/deploy/timer.sh`, ...args], { PATH: `${home}/bin:${process.env.PATH}`, XDG_CONFIG_HOME: home });
    const calls = readFileSync(`${home}/calls`, "utf8").split("\n");
    const masks = calls.flatMap((x) => (x.startsWith("--user stop ") ? x.split(" ").slice(2) : []));
    const all = ["watch", "duty", "duty-fast-17", "duty-letter-17", "duty-fast-notes", "duty-notes", "copy", "copy-17"];
    const stopped = all.filter((x) => masks.some((m) => new Bun.Glob(m).match(`neirogonek-${x}.service`)));
    const off = ["copy", "watch", "duty"].filter((x) => calls.includes(`--user disable --now neirogonek-${x}.timer`));
    return [off, stopped];
  };
  const quick = ["duty", "duty-fast-17", "duty-letter-17"];
  const [mail, bell] = ["MAIL_PASSWORD=x\n", "DUTY_HOOK=x\n"];
  expect(await quits(mail + bell, "off")).toEqual([
    ["copy", "watch", "duty"],
    ["watch", ...quick],
  ]);
  expect(await quits(mail + bell)).toEqual([[], []]);
  expect(await quits(`${mail}DUTY_HOOK=\n`)).toEqual([["duty"], quick]);
  expect(await quits(bell)).toEqual([["watch"], ["watch"]]);
});

const book = () => JSON.parse(readFileSync(`${dir}/duty/book.json`, "utf8"));
const letter = () => run([`${deploy}/duty.py`, "letter", "Память 97%", "Память 97%.\n\nПерезапустите."]);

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
env, now, sure = watch.settings(), time.time(), {watch.DOWN}
for broken, ago in (({watch.DOWN: "Причина"}, 5), ({}, 9), ({watch.DOWN: "Причина"}, 1)):
    duty.report(env, [], (broken, None if broken else (5, 200), sure), [], now - ago)
out.append(json.loads(duty.BOOK.read_text())["alarms"])`;
  expect(await py(code)).toEqual([1]);
});
