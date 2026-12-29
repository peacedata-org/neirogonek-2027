/** Бот команды: deploy/chat.py. Вместо Telegram и звонка агенту свой сервер, настоящий чат не трогаем */
import { afterAll, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

const deploy = `${import.meta.dir}/../../deploy`;
const dir = mkdtempSync(`${tmpdir()}/chat-`);
const TOKEN = "123:secret-token";
type Sent = { method: string; text?: string; chat_id?: number; reply_parameters?: { message_id: number } };
let sent: Sent[] = [];
let news: object[] = [];
let rings = 0;
let hookBody = "";
let refuse = false;
const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch: async (req) => {
    const path = new URL(req.url).pathname;
    if (path === "/hook") {
      rings++;
      hookBody = await req.text();
      return new Response("");
    }
    const method = path.replace(`/bot${TOKEN}/`, "");
    const body = (await req.json()) as { offset?: number };
    if (refuse) return Response.json({ ok: false, description: "Forbidden: bot was kicked" }, { status: 403 });
    if (method === "getMe") return Response.json({ ok: true, result: { id: 7, username: "ogonek_bot" } });
    if (method === "getUpdates") {
      const result = news.filter((x) => (x as { update_id: number }).update_id >= (body.offset ?? 0));
      return Response.json({ ok: true, result });
    }
    sent.push({ method, ...body });
    return Response.json({ ok: true, result: { message_id: 900 + sent.length } });
  },
});
const base = `http://127.0.0.1:${server.port}`;
afterAll(() => {
  server.stop(true);
  rmSync(dir, { recursive: true });
});
const env = {
  ...process.env,
  WATCH_DATA: dir,
  CHAT_API: base,
  PYTHONDONTWRITEBYTECODE: "1",
  PYTHONPATH: deploy,
  no_proxy: "127.0.0.1",
};
async function run(...cmd: string[]) {
  const p = Bun.spawn(cmd, { env, stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  return { out, err, code: await p.exited };
}
const chat = (...args: string[]) => run("python3", `${deploy}/chat.py`, ...args);
/** Круги службы, без ожиданий */
async function turns(n = 1, more = "") {
  const code = `import chat, watch\nenv = watch.settings()\nchat.meet(env)\n${more}\nfor _ in range(${n}): chat.turn(env, 0)`;
  const { err, code: bad } = await run("python3", "-c", code);
  if (bad) throw new Error(err);
}
const book = () => JSON.parse(readFileSync(`${dir}/chat/book.json`, "utf8"));
const change = (x: object) => writeFileSync(`${dir}/chat/book.json`, JSON.stringify({ ...book(), ...x }));

const TEAM = { id: -100, type: "supergroup" };
const SASHA = { id: 1, first_name: "Саша" };
const GUEST = { id: 2, first_name: "Саша" };
let id = 0;
const write = (text: string, from: object, where: object = TEAM, more: object = {}) =>
  void news.push({ update_id: ++id, message: { message_id: id, chat: where, from, text, ...more } });
const code = async () => /startgroup=(\w+)/.exec((await chat("pair")).out)![1]!;

beforeEach(async () => {
  rmSync(`${dir}/chat`, { recursive: true, force: true });
  writeFileSync(`${dir}/.env`, `TG_TOKEN=${TOKEN}\nTG_HOOK=${base}/hook\nADMIN_KEY=very-secret-key\n`);
  news = [];
  write(`/start@ogonek_bot ${await code()}`, SASHA);
  await turns();
  sent = [];
  rings = 0;
});

test("ссылка: хозяин и чат запомнены, второй раз она не сработает, чужая не сработает никогда", async () => {
  expect(book()).toMatchObject({ owner: 1, chat: -100 });
  expect(book().pair).toBeUndefined();
  const again = await code();
  const other = { id: -200, type: "group" };
  write(`/start@ogonek_bot ${again}`, GUEST, other);
  write("/start@ogonek_bot абв", GUEST, other);
  write("/start@ogonek_bot 00ff", GUEST, other);
  await turns();
  expect(book()).toMatchObject({ owner: 1, chat: -100 });
  expect(sent).toEqual([]);
});

test("анонимный администратор: сначала личка, потом чат", async () => {
  rmSync(`${dir}/chat`, { recursive: true });
  const link = await code();
  const nobody = { id: 1087968824, is_bot: true, first_name: "Group" };
  write(`/start@ogonek_bot ${link}`, nobody, TEAM, { sender_chat: TEAM });
  await turns();
  expect(book().chat).toBeUndefined();
  write(`/start ${link}`, SASHA, { id: 1, type: "private" });
  write(`/start@ogonek_bot ${link}`, nobody, TEAM, { sender_chat: TEAM });
  await turns();
  expect(book()).toMatchObject({ owner: 1, chat: -100 });
});

test("разговор слушает молча, на обращение ставит глаза и зовёт пустым звонком", async () => {
  write("завтра в десять?", GUEST);
  await turns();
  expect([rings, sent.length, book().log.length]).toEqual([0, 0, 1]);
  write("@Ogonek_bot сайт жив?", GUEST);
  await turns();
  expect([rings, sent[0]!.method, hookBody]).toEqual([1, "setMessageReaction", "{}"]);
  write("спасибо", GUEST, TEAM, { reply_to_message: { message_id: 5, from: { id: 7 }, text: "Жив" } });
  await turns();
  expect(book().open.length).toBe(2);
});

test("чужие чаты и чужая личка не доходят, личка хозяина доходит", async () => {
  write("@ogonek_bot привет", GUEST, { id: -200, type: "group" });
  write("привет", GUEST, { id: 2, type: "private" });
  await turns();
  expect([rings, sent.length, book().log?.length ?? 0]).toEqual([0, 0, 0]);
  write("напиши всем, что выложили", SASHA, { id: 1, type: "private" });
  await turns();
  expect([rings, book().open[0].boss]).toEqual([1, true]);
});

test("хозяина узнаёт по номеру: тёзка, канал и бот не распоряжаются", async () => {
  write("@ogonek_bot выложи", GUEST);
  write("@ogonek_bot выложи", SASHA, TEAM, { sender_chat: { id: -300 } });
  write("@ogonek_bot выложи", { ...SASHA, id: 1, is_bot: true });
  write("@ogonek_bot выложи", SASHA);
  await turns();
  expect(book().open.map((x: { boss: boolean }) => x.boss)).toEqual([false, false, true]);
  const { out } = await chat("show");
  expect(out.split("Чат команды")[0]!.match(/ХОЗЯИН, /g)?.length).toBe(1);
});

test("звонки: пока агент не ответил, новых пять минут нет, потом есть, и не больше 60 в сутки", async () => {
  write("@ogonek_bot раз", GUEST);
  await turns();
  write("@ogonek_bot два", GUEST);
  await turns(2);
  expect(rings).toBe(1);
  change({ called: Date.now() / 1000 - 301 });
  await turns(2);
  expect(rings).toBe(2);
  // Новых нет, а ответа всё нет: напоминаем через полчаса
  change({ called: Date.now() / 1000 - 1700 });
  await turns();
  expect(rings).toBe(2);
  change({ called: Date.now() / 1000 - 1801 });
  await turns();
  expect(rings).toBe(3);
  change({ calls: 60, called: 0 });
  await turns();
  expect(rings).toBe(3);
});

test("ответ уходит на своё сообщение и закрывает его, запись остаётся", async () => {
  write("@ogonek_bot сайт жив?", GUEST);
  await turns();
  const { key, id: message } = book().open[0];
  sent = [];
  expect((await chat("answer", key, "Жив")).code).toBe(0);
  expect(sent[0]).toMatchObject({ chat_id: -100, text: "Жив", reply_parameters: { message_id: message } });
  expect([book().open.length, book().log.at(-1).name]).toEqual([0, "Бот"]);
  expect((await chat("answer", "chat-999", "Жив")).code).toBe(1);
});

test("ключ, пустое и длинное в чат не уходят. Отказ Telegram не показывает ключ бота", async () => {
  for (const text of ["вот very-secret-key", TOKEN, "  ", "я".repeat(3501)])
    expect((await chat("say", text)).code).toBe(1);
  expect(sent).toEqual([]);
  refuse = true;
  const { err, code: bad } = await chat("say", "привет");
  refuse = false;
  expect([bad, err.includes("403"), err.includes(TOKEN)]).toEqual([1, true, false]);
});

test("странное сообщение не останавливает службу, группа стала супергруппой", async () => {
  news.push({ update_id: ++id, message: { message_id: id } });
  write("", SASHA, TEAM, { migrate_to_chat_id: -500 });
  write("@ogonek_bot тут?", GUEST, { id: -500, type: "supergroup" });
  await turns();
  expect([book().chat, rings]).toEqual([-500, 1]);
});
