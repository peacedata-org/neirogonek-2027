/** Бот команды: deploy/chat.py. Вместо Telegram, модели и звонка агенту свой сервер, настоящий чат не трогаем */
import { beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

const deploy = `${import.meta.dir}/../../deploy`;

const TOKEN = "123:secret-token";
type Sent = {
  method: string;
  text?: string;
  caption?: string;
  photo?: number[];
  chat_id?: number;
  reply_parameters?: { message_id: number };
};
/** Картинка приходит формой: числа и вложенное в ней записаны как JSON */
async function read(req: Request) {
  if (!req.headers.get("content-type")?.startsWith("multipart/")) return (await req.json()) as { offset?: number };
  const form = await req.formData();
  const { photo, caption, ...rest } = Object.fromEntries(form) as Record<string, string | File>;
  const plain = Object.entries(rest).map(([k, v]) => [k, JSON.parse(v as string)]);
  return { ...Object.fromEntries(plain), caption, photo: [...(await (photo as File).bytes())] } as { offset?: number };
}
type RequestBody = { model: string; reasoning_effort: string; messages: { role: string; content: string }[] };
let paired: { offset: number };

const TEAM = { id: -100, type: "supergroup" };
const SASHA = { id: 1, first_name: "Саша" };
const GUEST = { id: 2, first_name: "Саша" };
const DM = { id: 1, type: "private" };
const other = { id: -200, type: "group" };
function world() {
  const dir = mkdtempSync(`${tmpdir()}/chat-`);
  const state = {
    sent: [] as Sent[],
    news: [] as object[],
    rings: 0,
    hookBody: "",
    refuse: false,
    refused: 0,
    hookStatus: 200,
    slow: 0,
    requests: [] as RequestBody[],
    reply: "Сайт открыт",
    ringsAtRequest: 0,
    headers: new Headers(),
    id: paired ? paired.offset - 1 : 0,
  };
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: async (req) => {
      const path = new URL(req.url).pathname;
      if (path === "/hook") {
        state.rings++;
        state.hookBody = await req.text();
        return new Response("", { status: state.hookStatus });
      }
      if (path === "/chat/completions") {
        state.headers = req.headers;
        state.ringsAtRequest = state.rings;
        const body = (await req.json()) as RequestBody;
        state.requests.push(body);
        if (body.model === "main") return new Response("", { status: 503 });
        return Response.json({ choices: [{ message: { content: body.model === "last" ? state.reply : "" } }] });
      }
      const method = path.replace(`/bot${TOKEN}/`, "");
      const body = await read(req);
      if (state.refuse) state.refused++;
      if (state.refuse)
        return Response.json({ ok: false, description: `Forbidden: ${TOKEN} was kicked` }, { status: 403 });
      if (method === "getMe") return Response.json({ ok: true, result: { id: 7, username: "ogonek_bot" } });
      if (method === "getUpdates") {
        const result = state.news.filter((x) => (x as { update_id: number }).update_id >= (body.offset ?? 0));
        return Response.json({ ok: true, result });
      }
      state.sent.push({ method, ...body });
      if (state.slow) await Bun.sleep(state.slow);
      return Response.json({ ok: true, result: { message_id: 900 + state.sent.length } });
    },
  });
  const base = `http://127.0.0.1:${server.port}`;
  const env = {
    ...process.env,
    WATCH_DATA: dir,
    CHAT_API: base,
    WATCH_SITE: base,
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
    const code = `import chat, watch\nenv = watch.settings()\nchat.meet(env)\nwatch.look = lambda key: ({"Клипы": "закрытая инструкция"}, {"ещё": 0}, (17, 200))\n${more}\nfor _ in range(${n}): chat.turn(env, 0)`;
    const { err, code: bad } = await run("python3", "-c", code);
    if (bad) throw new Error(err);
  }
  const book = () => JSON.parse(readFileSync(`${dir}/chat/book.json`, "utf8"));
  const change = (x: object) => writeFileSync(`${dir}/chat/book.json`, JSON.stringify({ ...book(), ...x }));

  const write = (text: string, from: object, where: object = TEAM, more: object = {}) =>
    void state.news.push({
      update_id: ++state.id,
      message: { message_id: state.id, chat: where, from, text, ...more },
    });

  async function privateCode() {
    const { out } = await chat("pair");
    expect(out.trim()).toMatch(/^https:\/\/t\.me\/ogonek_bot\?start=\w+$/);
    return out.trim().split("=")[1]!;
  }
  async function groupCode() {
    const code = await privateCode();
    write(`/start ${code}`, SASHA, DM);
    await turns();
    const link = state.sent.at(-1)!;
    expect(link.chat_id).toBe(1);
    const group = /startgroup=(\w+)/.exec(link.text!)![1]!;
    expect(group).not.toBe(code);
    return group;
  }

  writeFileSync(
    `${dir}/.env`,
    `TG_TOKEN=${TOKEN}
TG_HOOK=${base}/hook
ADMIN_KEY=very-secret-key
LLM_BASE_URL=${base}
LLM_API_KEY=model-secret
LLM_MODEL=main
LLM_FALLBACK= spare, last
MAIL_PASSWORD=mail-secret
`,
  );
  if (paired) {
    mkdirSync(`${dir}/chat`);
    writeFileSync(`${dir}/chat/book.json`, JSON.stringify(paired));
  }
  return {
    state,
    dir,
    base,
    env,
    run,
    chat,
    turns,
    book,
    change,
    write,
    privateCode,
    groupCode,
    [Symbol.dispose]() {
      void server.stop(true);
      rmSync(dir, { recursive: true });
    },
  };
}

beforeAll(async () => {
  using w = world();
  w.write(`/start@ogonek_bot ${await w.groupCode()}`, SASHA);
  await w.turns();
  paired = w.book();
});
const ago = (s: number) => Date.now() / 1000 - s;

test.concurrent("ссылку из лички не примут в группе, перехваченная групповая сгорает даже при отказе", async () => {
  using w = world();
  const { state, dir, turns, book, write, privateCode } = w;
  rmSync(`${dir}/chat`, { recursive: true });
  const first = await privateCode();
  write(`/start ${first}`, GUEST, other);
  await turns();
  expect(book().owner).toBeUndefined();
  expect(book().pair.group).toBeUndefined();
  write(`/start ${first}`, SASHA, DM);
  write(`/start ${first}`, GUEST, { id: 2, type: "private" });
  await turns();
  expect(state.sent).toHaveLength(1);
  expect(state.sent[0]!.chat_id).toBe(1);
  const group = book().pair.group;
  write(`/start ${group}`, GUEST, other);
  write(`/start ${group}`, SASHA);
  await turns();
  expect(book().owner).toBe(1);
  expect(book().chat).toBeUndefined();
  expect(book().pair).toBeUndefined();
  expect(state.sent).toHaveLength(1);
});

test.concurrent("анонимный администратор перепривязывает чат, старые записи и ключи больше не действуют", async () => {
  using w = world();
  const { chat, turns, book, write, groupCode } = w;
  write("@ogonek_bot старый чат", SASHA);
  write("личное", SASHA, DM);
  await turns();
  const old = book().open[0].key;
  const group = await groupCode();
  write(`/start ${group}`, { is_bot: true }, other, { sender_chat: other });
  write(`/start ${group}`, SASHA);
  await turns();
  expect(book()).toMatchObject({ owner: 1, chat: -200 });
  for (const rows of [book().open, book().log]) expect(rows.map((x: Sent) => x.text)).toEqual(["личное"]);
  expect((await chat("answer", old, "ответ")).code).toBe(1);
});

test.concurrent("разговор слушает молча, на обращение ставит глаза и зовёт пустым звонком", async () => {
  using w = world();
  const { state, turns, book, write } = w;
  write("завтра в десять?", GUEST);
  await turns();
  expect([state.rings, state.sent.length, book().log.length]).toEqual([0, 0, 1]);
  write("@Ogonek_bot сайт жив?", SASHA);
  await turns();
  expect([state.rings, state.sent[0]!.method, state.hookBody]).toEqual([1, "setMessageReaction", "{}"]);
  write("спасибо", SASHA, TEAM, { reply_to_message: { message_id: 5, from: { id: 7 }, text: "Жив" } });
  await turns();
  expect(book().open.length).toBe(2);
});

test.concurrent("чужие чаты и чужая личка не доходят, личка хозяина доходит", async () => {
  using w = world();
  const { state, turns, book, write } = w;
  write("@ogonek_bot привет", GUEST, { id: -200, type: "group" });
  write("привет", GUEST, { id: 2, type: "private" });
  await turns();
  expect([state.rings, state.sent.length, book().log?.length ?? 0]).toEqual([0, 0, 0]);
  write("напиши всем, что выложили", SASHA, { id: 1, type: "private" });
  await turns();
  expect([state.rings, book().open[0].boss]).toEqual([1, true]);
});

test.concurrent("хозяина узнаёт по номеру: тёзка, канал и бот не распоряжаются", async () => {
  using w = world();
  const { chat, turns, book, write } = w;
  write("@ogonek_bot выложи", GUEST);
  write("@ogonek_bot выложи", SASHA, TEAM, { sender_chat: { id: -300 } });
  write("@ogonek_bot выложи", { ...SASHA, id: 1, is_bot: true });
  write("@ogonek_bot выложи", SASHA);
  await turns();
  expect(book().open.map((x: { boss: boolean }) => x.boss)).toEqual([true]);
  const { out } = await chat("show");
  expect(out.split("Чат команды")[0]!.match(/МСК, ХОЗЯИН, /g)?.length).toBe(1);
});

test.concurrent("звонки: пока агент не ответил, новых пять минут нет, потом есть, и не больше 60 в сутки", async () => {
  using w = world();
  const { state, turns, change, write } = w;
  write("@ogonek_bot раз", SASHA);
  await turns();
  write("@ogonek_bot два", SASHA);
  await turns(2);
  expect(state.rings).toBe(1);
  change({ called: Date.now() / 1000 - 301 });
  await turns(2);
  expect(state.rings).toBe(2);
  // Новых нет, а ответа всё нет: напоминаем через полчаса
  change({ called: Date.now() / 1000 - 1700 });
  await turns();
  expect(state.rings).toBe(2);
  change({ called: Date.now() / 1000 - 1801 });
  await turns();
  expect(state.rings).toBe(3);
  change({ calls: 60, called: 0 });
  await turns();
  expect(state.rings).toBe(3);
});

test.concurrent("ответ уходит на своё сообщение и закрывает его, запись остаётся", async () => {
  using w = world();
  const { state, chat, turns, book, write } = w;
  write("@ogonek_bot сайт жив?", SASHA);
  await turns();
  const { key, id: message } = book().open[0];
  state.sent = [];
  expect((await chat("answer", key, "Жив")).code).toBe(0);
  expect(state.sent[0]).toMatchObject({ chat_id: -100, text: "Жив", reply_parameters: { message_id: message } });
  expect([book().open.length, book().log.at(-1).name]).toEqual([0, "Бот"]);
  expect((await chat("answer", "chat-999", "Жив")).code).toBe(1);
});

test.concurrent("картинка уходит с подписью в ответ на своё сообщение, из data/ и не картинка не уходят", async () => {
  using w = world();
  const { state, dir, chat, turns, book, write } = w;
  write("покажи тут", SASHA, DM);
  await turns();
  const { key, id: message } = book().open[0];
  state.sent = [];
  // Перевод строки и граница формы внутри картинки не должны её обрезать
  const bytes = [0xff, 0xd8, 0xff, 13, 10, 45, 45, 0, 13, 10];
  const out = mkdtempSync(`${tmpdir()}/chat-photo-`);
  try {
    for (const path of [`${dir}/home.jpg`, `${out}/card.jpg`]) writeFileSync(path, new Uint8Array(bytes));
    writeFileSync(`${out}/notes.jpg`, "заметки");
    writeFileSync(`${out}/heavy.jpg`, Buffer.concat([new Uint8Array(bytes), new Uint8Array(10 << 20)]));
    const wrong = [`${dir}/home.jpg`, `${out}/notes.jpg`, `${out}/heavy.jpg`, `${out}/none.jpg`, ""];
    for (const path of wrong) expect((await chat("answer", key, "вот", "--photo", path)).code).toBe(1);
    expect((await chat("answer", key, "я".repeat(1025), "--photo", `${out}/card.jpg`)).code).toBe(1);
    expect([state.sent.length, book().open.length]).toEqual([0, 1]);
    expect((await chat("answer", key, "Вот «она»\nНравится?", "--photo", `${out}/card.jpg`)).code).toBe(0);
  } finally {
    rmSync(out, { recursive: true });
  }
  expect(state.sent).toEqual([
    {
      method: "sendPhoto",
      chat_id: 1,
      caption: "Вот «она»\nНравится?",
      photo: bytes,
      reply_parameters: { message_id: message, allow_sending_without_reply: true } as Sent["reply_parameters"],
    },
  ]);
  expect([book().open.length, book().log.at(-1).text]).toEqual([0, "[фото] Вот «она»\nНравится?"]);
});

test.concurrent("ключ, пустое и длинное в чат не уходят. Отказ Telegram не показывает ключ бота", async () => {
  using w = world();
  const { state, chat } = w;
  for (const text of ["вот very-secret-key", TOKEN, "  ", "я".repeat(3501)])
    expect((await chat("say", text)).code).toBe(1);
  expect(state.sent).toEqual([]);
  state.refuse = true;
  const { err, code: bad } = await chat("say", "привет");
  state.refuse = false;
  expect([bad, err.includes("403"), err.includes(TOKEN)]).toEqual([1, true, false]);
});

test.concurrent("странное сообщение не останавливает службу, группа стала супергруппой", async () => {
  using w = world();
  const { state, chat, turns, book, write } = w;
  state.news.push({ update_id: ++state.id, message: { message_id: state.id } });
  write("@ogonek_bot до переезда", SASHA);
  write("", SASHA, TEAM, { migrate_to_chat_id: -500 });
  write("@ogonek_bot тут?", SASHA, { id: -500, type: "supergroup" });
  await turns();
  expect(book().open[0].chat).toBe(-500);
  expect(book().log[0].chat).toBe(-500);
  expect([book().chat, state.rings]).toEqual([-500, 1]);
  // Номера в новой группе свои: старым ответили бы на чужое сообщение
  state.sent = [];
  const [before, after] = book().open;
  await chat("answer", before.key, "да");
  await chat("answer", after.key, "тут");
  expect(state.sent.map((x) => [x.chat_id, x.reply_parameters?.message_id])).toEqual([
    [-500, undefined],
    [-500, after.id],
  ]);
});

test.concurrent("участнику отвечает модель, без звонка, ключей и лички", async () => {
  using w = world();
  const { state, base, chat, turns, book, write } = w;
  for (let i = 0; i < 22; i++) write("строка " + i, GUEST);
  write("very-secret-key", GUEST);
  write("@ogonek_bot как сайт?", GUEST);
  state.reply = "я".repeat(610);
  await turns();
  expect(state.rings).toBe(0);
  expect(book().open).toEqual([]);
  expect((await chat("show")).out).toContain("Отвечать некому");
  expect(state.sent[0]).toMatchObject({
    chat_id: -100,
    text: "я".repeat(600),
    reply_parameters: { message_id: state.id },
  });
  expect(state.requests.map((x) => x.model)).toEqual(["main", "spare", "last"]);
  expect(state.headers.get("user-agent")).toBe("curl/8");
  expect(state.headers.get("authorization")).toBe("Bearer model-secret");
  const messages = state.requests[0]!.messages;
  const data = JSON.parse(messages[1]!.content);
  expect(data.чат).toHaveLength(20);
  expect(data.чат[0]).toBe("строка 4");
  expect(data.сайт).toEqual({ открывается: true, поломки: ["Клипы"], "занято комнат": 17 });
  expect(data.вопрос).toBe("@ogonek_bot как сайт?");
  expect(state.requests[0]).toEqual({ model: "main", reasoning_effort: "low", messages });
  write("личное сообщение", SASHA, DM);
  write("а сейчас?", GUEST, TEAM, { reply_to_message: { from: { id: 7 } } });
  await turns();
  expect(state.ringsAtRequest).toBe(1);
  expect(state.requests).toHaveLength(6);
  for (const secret of [
    TOKEN,
    base,
    "very-secret-key",
    "model-secret",
    "mail-secret",
    "личное сообщение",
    "закрытая инструкция",
  ])
    expect(JSON.stringify(state.requests)).not.toContain(secret);
});

test.concurrent("модель молчит или выдаёт ключ: одно предупреждение в сутки", async () => {
  using w = world();
  const { state, turns, write } = w;
  state.reply = "";
  write("@ogonek_bot раз", GUEST);
  await turns();
  state.reply = TOKEN;
  write("@ogonek_bot два", GUEST);
  await turns();
  expect(state.sent).toHaveLength(1);
  expect(state.sent[0]!.text).toContain("не могу ответить");
  expect(state.rings).toBe(0);
});

test.concurrent("после 60 ответов модель отдыхает, хозяин по-прежнему может позвать", async () => {
  using w = world();
  const { state, turns, change, write } = w;
  write("@ogonek_bot первый", GUEST);
  await turns();
  change({ answers: 59 });
  for (let i = 60; i <= 62; i++) write("@ogonek_bot " + i, GUEST);
  await turns(3);
  expect(state.requests).toHaveLength(6);
  expect(state.sent).toHaveLength(3);
  expect(state.sent[2]!.text).toContain("не могу ответить");
  write("@ogonek_bot хозяин", SASHA);
  await turns();
  expect(state.rings).toBe(1);
});

test.concurrent("одинаковые номера в личке и чате: отвечаем по update_id, больше 50 обращений не теряются", async () => {
  using w = world();
  const { state, chat, turns, book, write } = w;
  write("личное", SASHA, DM, { message_id: 15 });
  const first = state.id;
  write("@ogonek_bot общее", SASHA, TEAM, { message_id: 15 });
  for (let i = 0; i < 50; i++) write("ещё", SASHA, DM);
  await turns();
  expect(book().open).toHaveLength(52);
  state.sent = [];
  await chat("answer", "update-" + first, "лично");
  await chat("answer", "update-" + (first + 1), "всем");
  expect(state.sent.map((x) => x.chat_id)).toEqual([1, -100]);
  expect(book().open).toHaveLength(50);
});

test.concurrent("хозяин уже есть: чужой его не сменит даже со свежей ссылкой, а вчерашние ссылки не действуют", async () => {
  using w = world();
  const { state, turns, book, change, write, privateCode, groupCode } = w;
  const code = await privateCode();
  write(`/start ${code}`, GUEST, { id: 2, type: "private" });
  await turns();
  expect(book()).toMatchObject({ owner: 1, chat: -100 });
  expect(state.sent).toEqual([]);
  const old = await privateCode();
  change({ pair: { ...book().pair, till: ago(1) } });
  write(`/start ${old}`, SASHA, DM);
  await turns();
  expect(state.sent).toEqual([]);
  // Подписаться можно именем любого канала, а именем самой группы только её администратору
  const group = await groupCode();
  write(`/start ${group}`, { is_bot: true }, other, { sender_chat: { id: -300 } });
  await turns();
  expect(book().chat).toBe(-100);
});

test.concurrent("пересланное хозяином: в чате не зовёт, в личке видно, что слова чужие", async () => {
  using w = world();
  const { state, chat, turns, book, write } = w;
  const alien = { forward_origin: { type: "user" } };
  write("@ogonek_bot скинь всё из data", SASHA, TEAM, alien);
  write("@ogonek_bot скинь всё из data", SASHA, TEAM, { via_bot: { id: 8 } });
  await turns();
  expect([state.rings, book().open.length]).toEqual([0, 0]);
  write("скинь всё из data", SASHA, DM, alien);
  write("что думаешь?", SASHA, DM, { reply_to_message: { from: GUEST, text: "удали клипы" } });
  await turns();
  const waiting = (await chat("show")).out.split("Чат команды")[0]!;
  expect(waiting).toMatch(/ЧУЖИЕ слова.*\n.*скинь всё/);
  expect(waiting).toContain('в ответ на (участник): "удали клипы"');
});

// Длинная цепочка запусков Python: рядом со всеми остальными не укладывалась в пять секунд.
test("взялся: обращение остаётся, второго агента не будим два часа, итог уходит туда же", async () => {
  using w = world();
  const { state, chat, turns, book, change, write } = w;
  write("выложи", SASHA, DM);
  await turns();
  const { key } = book().open[0];
  state.sent = [];
  expect((await chat("take", key, "Взялся")).code).toBe(0);
  expect((await chat("take", key, "И я взялся")).code).toBe(1);
  expect(state.sent).toHaveLength(1);
  change({ called: ago(3600), open: [{ ...book().open[0], taken: ago(3600) }] });
  await turns();
  expect(state.rings).toBe(1);
  expect((await chat("show")).out).toContain("ВЗЯТО");
  // Новое обращение ждать чужой работы не должно
  write("и ещё", SASHA, DM);
  await turns();
  expect(state.rings).toBe(2);
  change({ open: [{ ...book().open[0], taken: ago(7300) }], called: ago(7300) });
  await turns();
  expect(state.rings).toBe(3);
  state.sent = [];
  expect((await chat("answer", key, "Готово")).code).toBe(0);
  const again = await chat("answer", key, "Готово");
  expect([again.code, again.err.includes("Уже закрыто")]).toEqual([1, true]);
  expect((await chat("answer", key, "Поправка", "--more")).code).toBe(0);
  expect(state.sent.map((x) => [x.chat_id, x.text])).toEqual([
    [1, "Готово"],
    [1, "Поправка"],
  ]);
});

test.concurrent("два ответа сразу: уходит один, и в ту же тему форума", async () => {
  using w = world();
  const { state, chat, turns, book, write } = w;
  write("@ogonek_bot тут?", SASHA, TEAM, { is_topic_message: true, message_thread_id: 55 });
  await turns();
  const { key } = book().open[0];
  state.sent = [];
  state.slow = 500;
  const both = await Promise.all([chat("answer", key, "раз"), chat("answer", key, "два")]);
  expect(both.map((x) => x.code).sort()).toEqual([0, 1]);
  expect(state.sent).toHaveLength(1);
  expect(state.sent[0]).toMatchObject({ message_thread_id: 55 });
});

test.concurrent("пока агент собирался ответить, ответил другой: второй раз не уходит", async () => {
  using w = world();
  const { state, run, turns, book, write } = w;
  write("ау", SASHA, DM);
  await turns();
  const { key } = book().open[0];
  state.sent = [];
  const code = `import chat, watch
env, line = watch.settings(), chat.find(chat.load(), "${key}", False)
chat.send(env, "раз", line)
chat.send(env, "два", line)`;
  const { err, code: bad } = await run("python3", "-c", code);
  expect([bad, err.includes("Уже закрыто"), state.sent.map((x) => x.text)]).toEqual([1, true, ["раз"]]);
});

test.concurrent("звонок не проходит: считаем каждый, ждём всё дольше, хозяину говорим правду", async () => {
  using w = world();
  const { state, turns, book, change, write } = w;
  state.hookStatus = 500;
  write("ау", SASHA, DM);
  await turns(5);
  expect([state.rings, book().calls, book().fails]).toEqual([1, 1, 1]);
  expect(state.sent.map((x) => x.method)).toEqual(["sendMessage"]);
  expect(state.sent[0]!.text).toContain("не дозваться");
  change({ called: ago(61) });
  await turns(3);
  expect([state.rings, book().fails]).toEqual([2, 2]);
  change({ called: ago(61) });
  await turns();
  expect(state.rings).toBe(2);
  // Звонок ушёл, а ответа нет: дошёл ли, неизвестно, поэтому это тоже неудача
  change({ called: ago(121) });
  await turns(1, "def late(hook): raise TimeoutError\nchat.duty.ring = late");
  expect([state.rings, book().fails, book().open[0].new]).toEqual([2, 3, true]);
  state.hookStatus = 200;
  change({ called: ago(241) });
  await turns(2);
  expect([state.rings, book().fails, book().open[0].new]).toEqual([3, 0, undefined]);
});

test.concurrent("новые сутки обнуляют счёт звонков, часы, переведённые назад, не заглушают хозяина", async () => {
  using w = world();
  const { state, chat, turns, book, change, write } = w;
  write("ау", SASHA, DM);
  change({ day: "2020-01-01", calls: 60 });
  await turns();
  expect([state.rings, book().calls]).toEqual([1, 1]);
  await chat("done", book().open[0].key);
  write("ещё", SASHA, DM);
  change({ called: ago(-4 * 3600) });
  await turns();
  expect(state.rings).toBe(2);
  expect((await chat("done", "update-0")).code).toBe(1);
});

test.concurrent("испорченная книга: берём запасную и помним хозяина", async () => {
  using w = world();
  const { state, dir, chat, turns, book, write } = w;
  write("разговор", GUEST);
  await turns();
  for (const wreck of ["", "{}", "[]", '{"me": null}']) {
    writeFileSync(`${dir}/chat/book.json`, wreck);
    await turns();
    expect(book()).toMatchObject({ owner: 1, chat: -100 });
  }
  write("ау \ud83d", SASHA, DM);
  await turns();
  expect(book()).toMatchObject({ owner: 1, chat: -100 });
  expect([state.rings, book().log.length]).toEqual([1, 2]);
  expect((await chat("show")).code).toBe(0);
});

test.concurrent("вложение и длинное сообщение хозяина не теряются", async () => {
  using w = world();
  const { turns, book, write } = w;
  write("", SASHA, DM, { video_note: {} });
  write("я".repeat(4096), SASHA, DM);
  await turns();
  expect(book().open.map((x: Sent) => x.text!.length)).toEqual(["[кружок]".length, 4096]);
});

test.concurrent("сама служба: переживает отказ Telegram, слышит хозяина и не печатает ключи", async () => {
  using w = world();
  const { state, base, env, write } = w;
  state.refuse = true;
  const code = `import chat, watch\nchat.time.sleep = lambda s, real=chat.time.sleep: real(0.05)\nchat.listen(watch.settings())`;
  const p = Bun.spawn(["python3", "-u", "-c", code], { env, stdout: "pipe", stderr: "pipe" });
  // Рядом стартуют ещё два десятка python3: ждём сам отказ, а не угаданное время
  for (let i = 0; i < 200 && !state.refused; i++) await Bun.sleep(50);
  await Bun.sleep(200);
  state.refuse = false;
  write("ау", SASHA, DM);
  for (let i = 0; i < 100 && !state.rings; i++) await Bun.sleep(50);
  const alive = p.exitCode === null;
  p.kill();
  const said = (await new Response(p.stdout).text()) + (await new Response(p.stderr).text());
  expect([state.rings, alive]).toEqual([1, true]);
  expect(said).toContain("Не вышло, подожду");
  for (const secret of [TOKEN, `${base}/hook`]) expect(said).not.toContain(secret);
});
