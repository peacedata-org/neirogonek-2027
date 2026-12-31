/** Короткие вести со страниц: пришёл гость, метка ссылки, шаг туториала, ошибка в браузере. Кто именно, не спрашиваем и не храним. */
import { DAY, dateOf, dayFrom, dayOf, PLACE } from "../day.ts";
import type { Song } from "../shared.ts";
import { browserOf, isBot, type Kind, kindOf } from "./device.ts";
import { where } from "./geo.ts";
import { FAR, journal } from "./journal.ts";
import { Limit } from "./limits.ts";
import { pulse } from "./pulse.ts";
import { readers } from "./readers.ts";
import { tags } from "./tags.ts";

const HEAVY = 2000;
/** За одним адресом целый район, поэтому с запасом. Ошибок с адреса нужно мало */
const calls = new Limit(200, 1);
const errors = new Limit(20, 1 / 30);
/** «Я здесь» с лендинга: хватает девятистам читателям за одним адресом. Свой предел, чтобы не съесть общий */
const heres = new Limit(600, 20);
setInterval(() => {
  calls.sweep();
  heres.sweep();
  errors.sweep();
}, 60_000).unref();

const PAGES: Record<string, string> = {
  hello: "Лендинг",
  screen: "Экран",
  remote: "Пульт",
  phone: "Телефон /m",
  admin: "Страница хозяина",
  clip: "Клип не открылся",
};
const DEVICE = { tv: "телевизор", pc: "компьютер", phone: "телефон" };

/** Сервер клип отдал, а браузер ответил этим, не прочитав ни байта. Испорченный файл Chrome называет иначе (DEMUXER_…),
 *  незнакомый кодек страница помечает «no codec». Остаётся запрет в самом браузере */
const SHUT = /\bSOURCE, address, net 3, ready 0 \(MEDIA_ELEMENT_ERROR: Format error\), server 206\b/;
/** Наши файлы сборка называет имя-ОТПЕЧАТОК.js (ошибка приходит с местом в файле). Файл без отпечатка чужой: скорее
 *  всего расширение в браузере зрителя. Кроме него так назовётся только Метрика, других страница не пускает (GUARD в index.ts).
 *  Имя страницы вместо файла («m:1:19») тоже чужое: свой код внутри страницы запрещён там же, значит, его вставил браузер
 *  или приложение, внутри которого открыли ссылку */
const ALIEN = /^(?!.*-[\w-]{8}\.js:)[\w.-]+:\d/;

/** Браузер берёт куски клипа не с того места (skewed в web/ahead.ts). Обходим это сами, гость ничего не замечает */
const SKEW = "clip parts are shifted";

/** Разные гости без номеров: браузер сам помнит, когда был у нас и какое место занял, и называет это.
 *  was: «дата место», просто дата или «бывал» (заходил, когда мест ещё не помнили) или пусто, если у нас впервые.
 *  Гость за сутки один раз и на одном месте: сел выше, с прежнего места уходит. Поэтому смотрели + пульты + заглянули = гости.
 *  В ответ сегодняшняя дата и сколько миллисекунд она продлится: часам телевизора верить нельзя */
export function visit(place: number, was: string, kind: Kind, now = Date.now()) {
  const day = dayOf(now);
  const today = dateOf(day);
  const [date, seat] = was.split(" ");
  const old = date === today && seat ? Number(seat) : -1;
  if (old < 0) {
    pulse.count(`who:guest:${kind}`);
    if (!was) pulse.count("who:fresh");
  }
  if (place === PLACE.pult && old < PLACE.pult) pulse.count("who:pult");
  if (place >= PLACE.saw && old === PLACE.pult) pulse.count("who:pult", -1);
  if (place >= PLACE.saw && old < PLACE.saw) pulse.count("who:saw");
  if (place >= PLACE.stayed && old < PLACE.stayed) pulse.count("who:stayed");
  return `${today} ${day + DAY - now}`;
}

/** Песни каталога по номеру клипа */
export type Songs = ReadonlyMap<string, Song>;
/** Какая песня не открылась. Номер от гостя только ищем в каталоге, в журнал идёт то, что лежит там.
 *  Старые страницы номера не шлют: о них ничего и не говорим */
function which(clip: unknown, sec: unknown, songs: Songs) {
  if (clip === undefined) return { own: "", same: "" };
  const song = typeof clip === "string" ? songs.get(clip) : undefined;
  const name = song ? `${song.artist} — ${song.title}, ${song.clip}` : "Не песня из каталога";
  const at = typeof sec === "number" && Number.isInteger(sec) && sec >= 0 && sec < 36_000 ? `, ${sec} с` : "";
  return { own: name + at, same: song ? song.clip : "" };
}

/** false: такое не принимаем. Строка: это ответ странице */
export function hear(x: unknown, agent: string, ip: string, songs: Songs = new Map()): boolean | string {
  if (typeof x !== "object" || x === null || isBot(agent)) return false;
  const { here, was, touch, tour, of, fail, at, page, tag, clip, sec } = x as Record<string, unknown>;
  const kind = kindOf(agent, "", touch === true);
  if (here !== undefined) {
    if (!Object.values(PLACE).some((x) => x === here) || typeof was !== "string") return false;
    const [, date] = /^(\S+)( [0-3])?$/.exec(was) ?? [];
    if (was && was !== "бывал" && (!date || dayFrom(date) === null)) return false;
    return visit(here as number, was, kind);
  }
  if (typeof tag === "string") {
    const name = tags.admit(tag);
    if (!name) return false;
    pulse.tally(`tag:come:${name}`);
  } else if (typeof tour === "string") {
    // Начали, прошли до конца или бросили. of: сколько всего кнопок, у другой версии туториала счёт свой
    const small = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n < 64;
    if (!small(of) || !["start", "done", "quit"].includes(tour) || (tour === "quit" && !small(at))) return false;
    pulse.tally(`tour:${of}:${tour === "quit" ? String(at) : tour}`);
  } else if (typeof fail === "string" && fail) {
    if (!errors.ok(ip)) return true;
    const source = typeof page === "string" && Object.hasOwn(PAGES, page) ? PAGES[page] : null;
    if (!source) return false;
    const spot = /^(?!.*\d(?:\.\d{1,3}){3})[\w.-]{1,60}:\d{1,7}(:\d{1,7})?$/.test(String(at)) ? `${String(at)}, ` : "";
    const { own, same } = which(page === "clip" ? clip : undefined, sec, songs);
    // Испорченный файл и обрыв связи у одной песни это разные записи: вторая не должна затереть первую
    const reason = same && `${same} ${/^(ABORTED|NETWORK|DECODE|SOURCE)\b/.exec(fail)?.[0] ?? "OTHER"}`;
    // За VPN клипы часто рвутся не по нашей вине. Область и провайдера в журнал не пишем
    const far = where(ip)?.host ? `, ${FAR}` : "";
    const place = `${spot}${browserOf(agent)}, ${DEVICE[kind]}${far}`;
    // Новая версия посреди вечера не вышла: играет прежняя, зритель ничего не заметил. Будить дежурного незачем
    if (fail.startsWith("Fresh page: ")) {
      journal.note("info", "Новая версия", fail.slice(0, 400), place, true, "Осталась прежняя страница");
      return true;
    }
    // Запись голоса замолчала раньше конца, дочитал субтитрами. Сеть у зрителя, но без следа мы узнавали бы об этом из жалоб
    if (fail.startsWith("Voice cut: ")) {
      journal.note("info", "Голос", fail.slice(0, 400), place, true, "Реплика оборвалась на экране");
      return true;
    }
    // Телевизор не открыл запись из памяти, страница поставила её по адресу (web/tape.ts). Оборвётся и так: придёт «Voice cut»
    if (fail.startsWith("Voice by address: ")) {
      journal.note("info", "Голос", fail.slice(0, 400), place, true, "Из памяти запись не открылась, играем по адресу");
      return true;
    }
    // Ответ с клипом замолчал, и страница попросила его заново. Само по себе это чужая сеть, но часто: повод взглянуть
    if (page === "clip" && fail.startsWith("Clip went silent: ")) {
      journal.note(
        "info",
        "Клип замолчал",
        fail.slice(0, 400),
        place,
        true,
        "Данные перестали приходить, просим клип заново",
      );
      return true;
    }
    // Клип ехал по капле, и страница забирала его по новым связям (detour в web/ahead.ts). Дорога чужая, но след нужен
    if (page === "clip" && fail.startsWith("Clip took a detour: ")) {
      journal.note("info", "Клип в обход", fail.slice(0, 400), place, true, "Клип еле ехал, брали его по новой связи");
      return true;
    }
    // Проба зеркала не прошла (taste в web/ahead.ts): дорога чужая или медленная, песни идут с главного сервера, зритель
    // ничего не заметил. Подвело посреди клипа («mirror let us down»): это уже предупреждение
    if (page === "clip" && fail === "mirror is out of reach") {
      journal.note("info", "Зеркала", fail, place, true, "Экран до зеркала не дошёл, берёт клипы с главного сервера");
      return true;
    }
    // Ни наш файл, ни сервер ни при чём, и песня тоже любая: одна тихая запись на браузер
    if (page === "clip" && SHUT.test(fail)) {
      const why = "Не пускает видео: сервер отдал, а браузер не взял. Блокировщик, запрет в настройках или робот";
      journal.note("info", "Браузер зрителя", fail.slice(0, 400), place, true, why, "shut");
    } else if (page === "clip" && fail === SKEW) {
      const why = "Берёт куски клипа не с того места. Отдаём ему клипы по особому адресу";
      journal.note("info", "Браузер зрителя", fail, place, true, why, "skew");
    } else if (ALIEN.test(spot)) {
      const why = `${source}, споткнулся чужой скрипт: расширение, сам браузер или приложение, где открыли ссылку`;
      journal.note("info", "Браузер зрителя", fail.slice(0, 400), place, true, why, "alien");
    } else journal.note("warn", source, fail.slice(0, 400), place, true, own, reason);
  } else return false;
  return true;
}

/** Лендинг открыт, свёрнут или закрыт */
function reads(x: unknown, agent: string) {
  if (typeof x !== "object" || x === null || isBot(agent)) return false;
  const { reading, room, touch, gone } = x as Record<string, unknown>;
  return readers.hear(reading, kindOf(agent, "", touch === true), room, gone === true);
}

export async function beat(req: Request, ip: string, songs?: Songs) {
  const answer = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });
  const origin = req.headers.get("origin");
  if (origin && (!URL.canParse(origin) || new URL(origin).host !== req.headers.get("host"))) return answer(403);
  const here = new URL(req.url).searchParams.has("here");
  if (!(here ? heres : calls).ok(ip)) return answer(429);
  if (Number(req.headers.get("content-length") ?? 0) > HEAVY) return answer(413);
  const text = await req.text().catch(() => "");
  if (text.length > HEAVY) return answer(413);
  try {
    const agent = req.headers.get("user-agent") ?? "";
    if (here) return answer(reads(JSON.parse(text), agent) ? 204 : 400);
    const said = hear(JSON.parse(text), agent, ip, songs);
    if (typeof said === "string") return new Response(said, { headers: { "Cache-Control": "no-store" } });
    return answer(said ? 204 : 400);
  } catch {
    return answer(400);
  }
}
