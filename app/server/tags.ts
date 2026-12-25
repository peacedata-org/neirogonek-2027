/** Ссылки с метками: какие хозяин завёл и сколько чужих меток пускаем в счёт. */
import { keyOf, parse, REST, STEPS, type Tag } from "../tags.ts";
import { DAY, dayOf, type Pulse, pulse, SPAN } from "./pulse.ts";

/** Ссылка из списка хозяина. name: название кампании так, как он его написал */
export type Link = { tag: string; name: string; at: number };
export type LinkShelf = { links(): Link[]; keepLink(link: Link): void; dropLink(tag: string): void };

const LINKS = 200;
/** Столько разных чужих меток за сутки. Дальше кто-то балуется: лишние идут одной строкой */
const STRANGERS = 30;
/** Столько чужих меток отдаём построчно, остальные одной строкой */
const SHOWN = 30;

/** «tag:open:hello|vk|social|» на шаг и метку */
export function split(name: string) {
  const [, step = "", key = ""] = /^tag:(\w+):(.*)$/.exec(name) ?? [];
  return { step, key };
}

export class Tags {
  private list = new Map<string, Link>();
  private shelf: LinkShelf | null = null;
  private day = 0;
  private seen = new Set<string>();

  constructor(
    private pulse: Pulse,
    private clock: () => number = Date.now,
  ) {}

  open(shelf: LinkShelf) {
    this.list = new Map(shelf.links().map((x) => [x.tag, x]));
    this.shelf = shelf;
  }
  all = () => [...this.list.values()].sort((a, b) => b.at - a.at);

  /** false: список полон. База не пишется: бросает ошибку, и хозяин её увидит */
  save(tag: Tag, name: string) {
    const key = keyOf(tag);
    if (!this.list.has(key) && this.list.size >= LINKS) return false;
    const link = { tag: key, name: name.trim().slice(0, 60), at: this.clock() };
    this.shelf?.keepLink(link);
    this.list.set(key, link);
    return true;
  }
  /** Убирает только из списка: посчитанное остаётся */
  drop(key: string) {
    this.shelf?.dropLink(key);
    this.list.delete(key);
  }

  /** Под каким именем считать присланное. Пусто: это не метка */
  admit(raw: string) {
    const tag = parse(raw);
    if (!tag) return "";
    const key = keyOf(tag);
    if (this.list.has(key)) return key;
    const today = dayOf(this.clock());
    if (today !== this.day) {
      this.day = today;
      // После перезапуска предел тот же: что сегодня уже посчитано, лежит в базе
      this.seen = new Set(this.pulse.read(SPAN.day, today, "tag:").map((r) => split(r.name).key));
      for (const k of [...this.list.keys(), REST]) this.seen.delete(k);
    }
    if (!this.seen.has(key) && this.seen.size >= STRANGERS) return REST;
    this.seen.add(key);
    return key;
  }

  /** Числа по меткам за срок и линия по суткам: за сутки линии нет, поэтому она не короче двух недель.
   *  Срок в прошлом: линия кончается вместе с ним. first: раньше этих суток чисел не было, их не рисуем */
  report(from: number, to = Number.MAX_SAFE_INTEGER, first: number | null = null) {
    const last = Math.min(dayOf(this.clock()), dayOf(to - 1));
    const wide = Math.min(dayOf(from), last - 13 * DAY);
    const start = first === null ? wide : Math.min(last, Math.max(first, wide));
    const starts = Array.from({ length: Math.round((last - start) / DAY) + 1 }, (_, i) => start + i * DAY);
    const found = new Map<string, Map<number, number[]>>();
    for (const r of this.pulse.read(SPAN.day, start, "tag:", to)) {
      const { step, key } = split(r.name);
      const i = (STEPS as readonly string[]).indexOf(step);
      if (i < 0) continue;
      const days = found.get(key) ?? new Map<number, number[]>();
      found.set(key, days);
      const row = days.get(r.at) ?? STEPS.map(() => 0);
      days.set(r.at, row);
      row[i]! += r.sum;
    }
    const line = (key: string) => {
      const days = found.get(key);
      const sum = STEPS.map((_, i) => starts.reduce((s, t) => s + (t >= from ? (days?.get(t)?.[i] ?? 0) : 0), 0));
      return { tag: key, sum, days: starts.map((t) => days?.get(t) ?? [0, 0, 0, 0]) };
    };
    const strangers = [...found.keys()]
      .filter((k) => !this.list.has(k))
      .map(line)
      .filter((x) => x.sum.some(Boolean));
    const weight = (x: { sum: number[] }) => x.sum.reduce((a, b) => a + b, 0);
    strangers.sort((a, b) => weight(b) - weight(a) || (a.tag < b.tag ? -1 : 1));
    const rest = strangers.splice(SHOWN);
    return {
      starts,
      own: this.all().map((x) => ({ ...line(x.tag), name: x.name, at: x.at })),
      others: strangers,
      hidden: rest.length,
      tail: STEPS.map((_, i) => rest.reduce((s, x) => s + x.sum[i]!, 0)),
    };
  }
}
export const tags = new Tags(pulse);
