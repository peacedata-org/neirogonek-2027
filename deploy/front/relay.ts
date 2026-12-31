/** Вечера гостей между главным сервером и вторым по живой связи, в обе стороны: запас отстаёт на секунду, а не на десять.
 *  Ставит deploy/front.sh, приложение об этом не знает: мы читаем и кладём файлы, которые оно пишет в data/rooms.
 *    bun relay.ts serve   на главном: слушает 2998, наружу его отдаёт дверь, и только второй машине
 *    bun relay.ts join    на втором: сам подключается к главному
 *  Связь одна, а правила у обеих машин одинаковые:
 *  - шлёт каждая: изменился вечер, и он уходит на ту сторону;
 *  - кладёт только та, где приложение не работает. Кто ведёт эфир, тот и прав: его вечера чужими не заменяем;
 *  - кладём только то, что новее здешнего. Старое поверх свежего не ляжет, с какой бы стороны оно ни пришло;
 *  - по живой связи ничего не удаляем.
 *  Обычный день: приложение на главном, вечера едут на второй. Главный умер и эфир поднят на втором (docs/second.md):
 *  вечера сами едут обратно, как только главный оживёт с остановленным приложением.
 *  Что пропустили (обрыв связи, удалённые вечера), раз в десять секунд довозит rsync: deploy/front/rooms.sh */
import { closeSync, fstatSync, openSync, readdirSync, readFileSync, renameSync, statSync, utimesSync, watch, writeFileSync } from "node:fs";

const dir = process.env.ROOMS ?? "/data/rooms";
const NAME = /^[\w-]+\.json$/;
/** Общий ключ двух машин, его раздаёт front.sh install. Без него не отвечаем никому: в вечерах имена и слова гостей */
const key = process.env.RELAY_KEY ?? "";
/** Один вечер шлём не чаще раза в секунду: пишется он до трёх раз в секунду, той стороне хватит последнего */
const EVERY = 1000;
/** Даты сравниваем с запасом: мы ставим их с точностью до миллисекунды, а rsync до наносекунды */
const NEAR = 2;
const log = (text: string) => console.log(`${new Date().toISOString().slice(11, 19)} ${text}`);
type Row = { name: string; at: number; size: number };
const row = (name: string): Row | null => {
  const s = statSync(`${dir}/${name}`, { throwIfNoEntry: false });
  return s ? { name, at: Math.floor(s.mtimeMs), size: s.size } : null;
};
const rows = () =>
  readdirSync(dir)
    .filter((n) => NAME.test(n))
    .map(row)
    .filter((r): r is Row => !!r);
/** Заголовок строкой, за ним файл сжатым: вечер это 30–50 КБ текста */
const pack = (name: string) => {
  // Дата и содержимое из одного открытого файла: приложение могло подменить его между двумя чтениями
  let fd: number;
  try {
    fd = openSync(`${dir}/${name}`, "r");
  } catch (e) {
    // Ошибка чтения не означает, что вечер удалён.
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    return JSON.stringify({ gone: name });
  }
  let r: Row, file: Buffer;
  try {
    const s = fstatSync(fd);
    r = { name, at: Math.floor(s.mtimeMs), size: s.size };
    file = readFileSync(fd);
  } finally {
    closeSync(fd);
  }
  const head = new TextEncoder().encode(`${JSON.stringify(r)}\n`);
  const body = Bun.gzipSync(file, { level: 1 });
  const out = new Uint8Array(head.length + body.length);
  out.set(head);
  out.set(body, head.length);
  return out;
};

// ——— Кто ведёт эфир, тот и прав ———
/** Работает ли приложение на этой машине. Ответило хоть что-то: работает */
const app = process.env.APP ?? "http://127.0.0.1:2028/robots.txt";
/** Столько приложение должно молчать подряд, прежде чем мы начнём класть сюда чужие вечера. Выкладка, а это секунд десять
 *  без ответа, в этот срок укладывается с запасом */
const QUIET = Number(process.env.QUIET ?? 30_000);
/** С какого времени приложение здесь молчит. 0: работает или ещё не знаем */
let silent = 0;
let was = false;
const free = () => silent > 0 && Date.now() - silent >= QUIET;
const inspect = async () => {
  try {
    const response = await fetch(app, { signal: AbortSignal.timeout(1500), redirect: "manual", keepalive: false });
    silent = 0;
    void response.body?.cancel().catch(() => {});
  } catch (e) {
    // Таймаут бывает и у работающего приложения под нагрузкой. Только отказ порта разрешает запись.
    if ((e as NodeJS.ErrnoException).code === "ECONNREFUSED") silent ||= Date.now();
    else silent = 0;
  }
  if (free() !== was) log((was = free()) ? "Приложение здесь молчит: вечера с той стороны кладу" : "Приложение здесь работает: чужие вечера не кладу");
};
// Одновременные записи делят одну пробу, но не пользуются результатом уже законченной.
let checking: Promise<void> | undefined;
const probe = () => (checking ??= inspect().finally(() => { checking = undefined; }));
setInterval(probe, Math.min(5000, QUIET / 4));
void probe();

// ——— Одна связь, одинаковая с обеих сторон ———
let got = 0;
/** Что мы положили сами и с какой датой: обратно это не шлём, иначе вечер ходил бы по кругу */
const took = new Map<string, number>();
const put = (r: Row, body: Uint8Array) => {
  if (!free() || !NAME.test(r.name) || r.size !== body.byteLength) return;
  // Только новее здешнего. Равное и старое не кладём: его уже привёз rsync, или это наше же, вернувшееся обратно
  const mine = row(r.name);
  if (mine && r.at <= mine.at + NEAR) return;
  const tmp = `${dir}/.${r.name}.live`;
  writeFileSync(tmp, body);
  utimesSync(tmp, r.at / 1000, r.at / 1000);
  took.set(r.name, Math.floor(statSync(tmp).mtimeMs));
  renameSync(tmp, `${dir}/${r.name}`);
  got++;
};
type Link = { send(data: string | Uint8Array): unknown };
const peer = (link: Link) => {
  let alive = Date.now();
  // Сверка идёт пачками по пятьдесят: следующую просим, когда приехала прежняя. Иначе две тысячи вечеров разом
  // встали бы в очередь у той стороны, а памяти ей дано в обрез
  let queue: string[] = [];
  let wait = 0;
  const ask = () => {
    if (wait > 0 || !queue.length) return;
    const part = queue.splice(0, 50);
    wait = part.length;
    link.send(JSON.stringify({ want: part }));
  };
  const came = () => {
    wait--;
    ask();
  };
  return {
    alive: () => alive,
    /** Наш список: по нему та сторона решит, чего ей не хватает. Шлём при подключении и раз в минуту */
    hello: () => link.send(JSON.stringify({ list: rows() })),
    /** Ответ на просьбу потерялся: не ждём его вечно */
    tick() {
      if (queue.length && Date.now() - alive > 4000) {
        wait = 0;
        ask();
      }
    },
    hear(data: string | ArrayBuffer | Uint8Array) {
      alive = Date.now();
      if (typeof data === "string") {
        let said: { list?: Row[]; want?: string[]; gone?: string };
        try {
          said = JSON.parse(data);
        } catch {
          return;
        }
        // Просили вечер, а его там уже нет. Сами по чужому слову ничего не удаляем: см. push
        if (said.gone) came();
        for (const name of (said.want ?? []).slice(0, 50)) if (NAME.test(name)) link.send(pack(name));
        if (said.list) {
          // Просим то, чего здесь нет или что там новее. Пока здесь работает приложение, не просим ничего
          queue = !free()
            ? []
            : said.list
                .filter((r) => {
                  if (!NAME.test(r.name)) return false;
                  const mine = row(r.name);
                  return !mine || r.at > mine.at + NEAR;
                })
                .map((r) => r.name);
          if (queue.length) log(`Вечеров на той стороне: ${said.list.length}, прошу: ${queue.length}`);
          wait = 0;
          ask();
        }
        return;
      }
      // За пять секунд между пробами здесь уже мог начаться эфир. Перед записью проверяем ещё раз.
      if (!free()) return came();
      void probe().then(() => {
        if (!free()) return;
        const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : data;
        const cut = bytes.indexOf(10);
        // Один битый или не записавшийся вечер связь не рвёт: его довезёт rsync
        try {
          put(JSON.parse(new TextDecoder().decode(bytes.subarray(0, cut))) as Row, Bun.gunzipSync(bytes.subarray(cut + 1)));
        } catch (e) {
          log(`Вечер не лёг: ${String(e).slice(0, 200)}`);
        }
      }).finally(came);
    },
  };
};
type Peer = ReturnType<typeof peer>;
const peers = new Map<Link, Peer>();
const each = (work: (p: Peer, link: Link) => void) => {
  for (const [link, p] of peers) {
    try {
      work(p, link);
    } catch (e) {
      log(`Не вышло: ${String(e).slice(0, 200)}`);
    }
  }
};

// Изменился вечер: шлём той стороне
const last = new Map<string, number>();
const due = new Map<string, Timer>();
const push = (name: string) => {
  due.delete(name);
  last.set(name, Date.now());
  if (!peers.size) return;
  try {
    const mine = row(name);
    // Удалённый вечер не шлём, и та сторона по нашему слову ничего не удаляет. На втором сервере лишнее убирает rsync,
    // и он же может на секунду убрать вечер, который только что привезла живая связь: такое «удаление» ушло бы обратно
    // на главный и стёрло бы там настоящий вечер
    if (!mine) return;
    // Этот вечер мы сами только что положили: обратно не шлём, иначе он ходил бы по кругу
    if (Math.abs((took.get(name) ?? -9) - mine.at) <= NEAR) return;
    const data = pack(name);
    each((_, link) => link.send(data));
  } catch (e) {
    log(`Вечер не ушёл: ${String(e).slice(0, 200)}`);
  }
};
watch(dir, (_, name) => {
  if (!name || !NAME.test(name) || due.has(name)) return;
  // Чуть ждём: переименование и запись приходят двумя событиями подряд
  due.set(name, setTimeout(push, Math.max(50, EVERY - (Date.now() - (last.get(name) ?? 0))), name));
});
setInterval(() => each((p) => p.tick()), 5000);
// Вечера молчат минутами: по этой строке та сторона знает, что связь жива
setInterval(() => each((_, link) => link.send("{}")), 30_000);
// Раз в минуту сверяемся заново: так доезжает пропущенное и то, что было рано класть, пока здесь работало приложение
setInterval(() => each((p) => p.hello()), Number(process.env.AGAIN ?? 60_000));
// Памятки растут вместе с числом вечеров за трое суток: старое забываем
setInterval(() => {
  for (const [name, at] of last) {
    if (Date.now() - at > 600_000) {
      last.delete(name);
      took.delete(name);
    }
  }
}, 600_000);

if (process.argv[2] === "serve") {
  type Held = { link?: Link; p?: Peer };
  Bun.serve<Held, never>({
    // Только для двери на этой же машине
    hostname: "127.0.0.1",
    port: Number(process.env.PORT ?? 2998),
    fetch(req, srv) {
      const ours = key.length >= 32 && req.headers.get("authorization") === `Bearer ${key}`;
      if (ours && new URL(req.url).pathname === "/door/rooms" && srv.upgrade(req, { data: {} })) return;
      return new Response("", { status: 404 });
    },
    websocket: {
      maxPayloadLength: 64 << 20,
      // Та сторона отстала и не читает: рвём, вернётся и сверится заново. Копить для неё память не будем
      backpressureLimit: 4 << 20,
      closeOnBackpressureLimit: true,
      open(ws) {
        const link: Link = { send: (data) => ws.send(data) };
        const p = peer(link);
        Object.assign(ws.data, { link, p });
        peers.set(link, p);
        p.hello();
        log("Вторая машина на связи");
      },
      message(ws, data) {
        try {
          ws.data.p?.hear(data);
        } catch (e) {
          log(`Сообщение не разобрано: ${String(e).slice(0, 200)}`);
        }
      },
      close(ws) {
        if (ws.data.link) peers.delete(ws.data.link);
      },
    },
  });
  log(`Слежу за ${dir}, вечеров: ${rows().length}`);
} else if (process.argv[2] === "join") {
  const url = process.env.RELAY!;
  const beat = process.env.BEAT ?? "/live/beat";
  let since = 0;
  const note = (on: boolean) => writeFileSync(beat, JSON.stringify({ on, got, since, at: Date.now(), free: free() }));
  const connect = () => {
    // Заголовки при подключении умеет Bun, в браузере такого нет
    const ws = new WebSocket(url, { headers: { Authorization: `Bearer ${key}` } });
    ws.binaryType = "arraybuffer";
    const link: Link = { send: (data) => ws.readyState === WebSocket.OPEN && ws.send(data) };
    const p = peer(link);
    // Заново идём сами, события close не ждём: у связи, которая так и не открылась, его может не быть
    let done = false;
    const again = () => {
      if (done) return;
      done = true;
      clearInterval(watchdog);
      peers.delete(link);
      note(false);
      setTimeout(connect, 2000 + Math.random() * 2000);
    };
    const watchdog = setInterval(() => {
      // Связь бывает открыта и мертва: тишина дольше полутора минут, и идём заново. И если главный не читает наше
      if (Date.now() - p.alive() > 90_000 || ws.bufferedAmount > 8 << 20) {
        try {
          ws.close();
        } catch {}
        return again();
      }
      note(ws.readyState === WebSocket.OPEN);
    }, 5000);
    ws.onopen = () => {
      if (done) return ws.close();
      since = Date.now();
      peers.set(link, p);
      p.hello();
      note(true);
      log("Связь с главным есть");
    };
    ws.onmessage = ({ data }) => {
      if (done) return;
      try {
        p.hear(data as string | ArrayBuffer);
      } catch (e) {
        log(`Сообщение не разобрано: ${String(e).slice(0, 200)}`);
      }
    };
    ws.onclose = again;
    ws.onerror = () => {};
  };
  note(false);
  connect();
} else {
  console.error("bun relay.ts serve | join");
  process.exit(1);
}
