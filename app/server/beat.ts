/** Короткие вести со страниц: пришёл гость, метка ссылки, шаг туториала, ошибка в браузере. Кто именно, не спрашиваем и не храним. */
import { DAY, dateOf, dayFrom, dayOf } from "../day.ts";
import { browserOf, isBot, type Kind, kindOf } from "./device.ts";
import { journal } from "./journal.ts";
import { Limit } from "./limits.ts";
import { pulse } from "./pulse.ts";
import { tags } from "./tags.ts";

const HEAVY = 2000;
/** За одним адресом целый район, поэтому с запасом. Ошибок с адреса нужно мало */
const calls = new Limit(200, 1);
const errors = new Limit(20, 1 / 30);
setInterval(() => {
  calls.sweep();
  errors.sweep();
}, 60_000).unref();

const PAGES: Record<string, string> = {
  hello: "Лендинг",
  screen: "Экран",
  remote: "Пульт",
  phone: "Телефон /m",
  admin: "Страница хозяина",
};
const DEVICE = { tv: "телевизор", pc: "компьютер", phone: "телефон" };

/** Разные гости без номеров: браузер сам помнит дату прошлого захода и называет её. Сегодняшняя: уже посчитан.
 *  was: дата, «бывал» (заходил, когда дат ещё не помнили) или пусто, если у нас впервые.
 *  В ответ сегодняшняя дата и сколько миллисекунд она продлится: часам телевизора верить нельзя */
export function visit(who: "guest" | "pult", was: string, kind: Kind, now = Date.now()) {
  const day = dayOf(now);
  const today = dateOf(day);
  if (was !== today) {
    pulse.count(who === "guest" ? `guest:${kind}` : "pult");
    if (who === "guest" && !was) pulse.count(`fresh:${kind}`);
  }
  return `${today} ${day + DAY - now}`;
}

/** false: такое не принимаем. Строка: это ответ странице */
export function hear(x: unknown, agent: string, ip: string): boolean | string {
  if (typeof x !== "object" || x === null || isBot(agent)) return false;
  const { here, was, touch, tour, of, fail, at, page, tag } = x as Record<string, unknown>;
  const kind = kindOf(agent, "", touch === true);
  if (here !== undefined) {
    if (here !== "guest" && here !== "pult") return false;
    if (typeof was !== "string" || (was && was !== "бывал" && dayFrom(was) === null)) return false;
    return visit(here, was, kind);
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
    const spot = /^[\w.-]{1,60}:\d{1,7}(:\d{1,7})?$/.test(String(at)) ? `${String(at)}, ` : "";
    journal.note("warn", source, fail.slice(0, 400), `${spot}${browserOf(agent)}, ${DEVICE[kind]}`, true);
  } else return false;
  return true;
}

export async function beat(req: Request, ip: string) {
  const answer = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });
  const origin = req.headers.get("origin");
  if (origin && (!URL.canParse(origin) || new URL(origin).host !== req.headers.get("host"))) return answer(403);
  if (!calls.ok(ip)) return answer(429);
  if (Number(req.headers.get("content-length") ?? 0) > HEAVY) return answer(413);
  const text = await req.text().catch(() => "");
  if (text.length > HEAVY) return answer(413);
  try {
    const said = hear(JSON.parse(text), req.headers.get("user-agent") ?? "", ip);
    if (typeof said === "string") return new Response(said, { headers: { "Cache-Control": "no-store" } });
    return answer(said ? 204 : 400);
  } catch {
    return answer(400);
  }
}
