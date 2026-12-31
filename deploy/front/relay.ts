/** Вечера гостей с главного сервера на второй по живой связи: запас отстаёт на секунду, а не на десять.
 *  Ставит deploy/front.sh, приложение об этом не знает: мы только читаем файлы, которые оно пишет в data/rooms.
 *    bun relay.ts send   на главном: следит за папкой и шлёт изменившийся вечер. Слушает 2998, наружу его отдаёт дверь
 *    bun relay.ts take   на втором: кладёт вечер так же, как приложение, через временный файл
 *  Что пропустили (обрыв связи, удалённые вечера), раз в десять секунд довозит rsync: deploy/front/rooms.sh */
import { closeSync, existsSync, fstatSync, openSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, utimesSync, watch, writeFileSync } from "node:fs";

const dir = process.env.ROOMS ?? "/data/rooms";
const NAME = /^[\w-]+\.json$/;
/** Общий ключ двух машин, его раздаёт front.sh install. Без него отправитель не отвечает никому: в вечерах имена и слова гостей */
const key = process.env.RELAY_KEY ?? "";
/** Один вечер шлём не чаще раза в секунду: пишется он до трёх раз в секунду, запасу хватит последнего */
const EVERY = 1000;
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

if (process.argv[2] === "send") {
  const server = Bun.serve({
    // Только для двери на этой же машине
    hostname: "127.0.0.1",
    port: 2998,
    fetch(req, srv) {
      const ours = key.length >= 32 && req.headers.get("authorization") === `Bearer ${key}`;
      if (ours && new URL(req.url).pathname === "/door/rooms" && srv.upgrade(req)) return;
      return new Response("", { status: 404 });
    },
    websocket: {
      maxPayloadLength: 64 << 20,
      // Второй сервер отстал и не читает: рвём, вернётся и сверится заново. Копить для него память не будем
      backpressureLimit: 4 << 20,
      closeOnBackpressureLimit: true,
      open(ws) {
        ws.subscribe("rooms");
        ws.send(JSON.stringify({ list: rows() }));
      },
      message(ws, text) {
        try {
          const { want } = JSON.parse(String(text)) as { want?: string[] };
          for (const name of (want ?? []).slice(0, 50)) if (NAME.test(name)) ws.send(pack(name));
        } catch (e) {
          console.log(`Просьба не разобрана: ${String(e).slice(0, 200)}`);
        }
      },
    },
  });
  const last = new Map<string, number>();
  const due = new Map<string, Timer>();
  const push = (name: string) => {
    due.delete(name);
    last.set(name, Date.now());
    try {
      if (server.subscriberCount("rooms")) server.publish("rooms", pack(name));
    } catch (e) {
      console.log(`Вечер не ушёл: ${String(e).slice(0, 200)}`);
    }
  };
  watch(dir, (_, name) => {
    if (!name || !NAME.test(name) || due.has(name)) return;
    // Чуть ждём: переименование и запись приходят двумя событиями подряд
    due.set(name, setTimeout(push, Math.max(50, EVERY - (Date.now() - (last.get(name) ?? 0))), name));
  });
  // Ночью вечера молчат минутами: приёмник по этой строке знает, что связь жива
  setInterval(() => server.publish("rooms", "{}"), 30_000);
  // Список растёт вместе с числом вечеров за трое суток: старое забываем
  setInterval(() => {
    for (const [name, at] of last) if (Date.now() - at > 600_000) last.delete(name);
  }, 600_000);
  console.log(`Слежу за ${dir}, вечеров: ${rows().length}`);
} else if (process.argv[2] === "take") {
  const url = process.env.RELAY!;
  const beat = process.env.BEAT ?? "/live/beat";
  let got = 0;
  let since = 0;
  const note = (on: boolean) => writeFileSync(beat, JSON.stringify({ on, got, since, at: Date.now() }));
  const put = (r: Row, body: Uint8Array) => {
    if (!NAME.test(r.name) || r.size !== body.byteLength) return;
    // Здешний вечер новее присланного: его уже привёз rsync или здесь заработало приложение. Старым не затираем
    const mine = row(r.name);
    if (mine && mine.at > r.at + 2) return;
    const tmp = `${dir}/.${r.name}.live`;
    writeFileSync(tmp, body);
    utimesSync(tmp, r.at / 1000, r.at / 1000);
    renameSync(tmp, `${dir}/${r.name}`);
    got++;
  };
  const connect = () => {
    // Заголовки при подключении умеет Bun, в браузере такого нет
    const ws = new WebSocket(url, { headers: { Authorization: `Bearer ${key}` } });
    ws.binaryType = "arraybuffer";
    let alive = Date.now();
    // Сверка идёт пачками по пятьдесят: следующую просим, когда приехала прежняя. Иначе две тысячи вечеров разом
    // встали бы в очередь у отправителя, а памяти ему дано в обрез
    let queue: string[] = [];
    let wait = 0;
    const ask = () => {
      if (wait > 0 || !queue.length || ws.readyState !== WebSocket.OPEN) return;
      const part = queue.splice(0, 50);
      wait = part.length;
      ws.send(JSON.stringify({ want: part }));
    };
    const came = () => {
      wait--;
      ask();
    };
    // Связь бывает открыта и мертва: тишина дольше полутора минут, и идём заново
    const watchdog = setInterval(() => {
      if (Date.now() - alive > 90_000) return ws.close();
      note(ws.readyState === WebSocket.OPEN);
      // Ответ на просьбу потерялся: не ждём его вечно
      if (queue.length && Date.now() - alive > 4000) {
        wait = 0;
        ask();
      }
    }, 5000);
    ws.onopen = () => {
      since = Date.now();
      note(true);
      console.log("Связь с главным есть");
    };
    ws.onmessage = ({ data }) => {
      alive = Date.now();
      if (typeof data === "string") {
        let said: { list?: Row[]; gone?: string };
        try {
          said = JSON.parse(data);
        } catch {
          return;
        }
        if (said.gone) {
          try {
            if (NAME.test(said.gone) && existsSync(`${dir}/${said.gone}`)) unlinkSync(`${dir}/${said.gone}`);
          } catch {}
          came();
        }
        if (said.list) {
          // Сверка после подключения: просим то, чего нет или что отличается
          const want = said.list
            .filter((r) => {
              const mine = NAME.test(r.name) ? row(r.name) : null;
              // Дату ставим с точностью до миллисекунды, а rsync потом до наносекунды: расхождение в пару мс не в счёт
              // Здешний новее: не просим, см. put
              return !mine || r.at > mine.at + 2 || (mine.at <= r.at + 2 && mine.size !== r.size);
            })
            .map((r) => r.name);
          console.log(`Вечеров на главном: ${said.list.length}, прошу: ${want.length}`);
          queue = want;
          wait = 0;
          ask();
        }
        return;
      }
      const bytes = new Uint8Array(data as ArrayBuffer);
      const cut = bytes.indexOf(10);
      // Один битый или не записавшийся вечер связь не рвёт: его довезёт rsync
      try {
        put(JSON.parse(new TextDecoder().decode(bytes.subarray(0, cut))) as Row, Bun.gunzipSync(bytes.subarray(cut + 1)));
      } catch (e) {
        console.log(`Вечер не лёг: ${String(e).slice(0, 200)}`);
      }
      came();
    };
    ws.onclose = () => {
      clearInterval(watchdog);
      note(false);
      setTimeout(connect, 2000 + Math.random() * 2000);
    };
    ws.onerror = () => {};
  };
  note(false);
  connect();
} else {
  console.error("bun relay.ts send | take");
  process.exit(1);
}
