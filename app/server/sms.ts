/** СМС-чат: один на всех, кто смотрит клипы. */
import type { FromServer, Sms, SmsLine } from "../shared.ts";
import { readFileSync } from "node:fs";
import { writeJson } from "./files.ts";
import { journal } from "./journal.ts";
import { Limit } from "./limits.ts";
import { type Judge, LATER, NAME, NOBODY, quick, TEXT, tidy, type Why, WHY } from "./moderator.ts";
import { pulse } from "./pulse.ts";

const HOUR = 3600_000;
/** Столько часов сообщение ходит по экранам, и столько штук помнит каждый экран */
export const FRESH = 6 * HOUR;
export const ROUND = 40;
const KEEP = 3 * 24 * HOUR;
const SHELF = 500;

type Kept = SmsLine & { key: string };
export type Answer = Extract<FromServer, { type: "sent" }>;

export class SmsChat {
  private list: Kept[] = [];
  private on = true;
  /** За одним адресом сидит целый дом, поэтому на телефон предел строже, чем на адрес */
  private phones: Limit;
  private homes: Limit;
  private busy = new Set<string>();
  /** Куда сообщать, что список изменился */
  tell: (news: Sms) => void = () => {};

  constructor(
    private file: string,
    private judge: Judge,
    private now: () => number = Date.now,
  ) {
    // Человек в эти пределы не упрётся, пусть болтают. Они от роботов: каждое сообщение проверяет платная нейросеть
    this.phones = new Limit(60, 20 / 60, now);
    this.homes = new Limit(300, 1, now);
    try {
      const { on = true, list = [] } = JSON.parse(readFileSync(file, "utf8")) as { on?: boolean; list?: Kept[] };
      Object.assign(this, { on, list });
    } catch {
      // первый запуск
    }
    this.sweep();
    setInterval(() => this.sweep(), HOUR).unref();
  }

  private sweep() {
    this.list = this.list.filter((x) => this.now() - x.at < KEEP).slice(-SHELF);
    this.phones.sweep();
    this.homes.sweep();
  }
  private save() {
    try {
      writeJson(this.file, { on: this.on, list: this.list });
    } catch (e) {
      journal.note("error", "СМС-чат", e);
    }
  }
  private changed() {
    this.save();
    this.tell(this.air());
  }

  /** Что идёт на экранах: свежее в конце */
  air(): Sms {
    const good = this.list.filter((x) => x.why === null && this.now() - x.at < FRESH);
    return {
      type: "sms",
      on: this.on,
      list: this.on ? good.slice(-ROUND).map(({ id, name, text }) => ({ id, name, text })) : [],
    };
  }

  async send(rawName: unknown, rawText: unknown, me: string, ip: string): Promise<Answer> {
    const later = (why: keyof typeof LATER): Answer => ({ type: "sent", ok: false, say: LATER[why] });
    if (!this.on) return later("off");
    const text = tidy(rawText, TEXT);
    const name = tidy(rawName, NAME) || NOBODY;
    const plain = (x: string) => x.toLowerCase().replace(/[^\p{L}\d]/gu, "");
    // «С Новым годом!» пишут все, поэтому повтор это та же подпись с тем же текстом
    const key = plain(text) && `${plain(name)}:${plain(text)}`;
    const refuse = (why: Why): Answer => ({ type: "sent", ok: false, say: WHY[why], refused: true });
    if (!key) return refuse("empty");
    if (this.busy.has(me) || !this.phones.ok(me) || !this.homes.ok(ip)) return later("often");
    const same = () => this.list.some((x) => x.why === null && x.key === key && this.now() - x.at < FRESH);
    if (same()) return refuse("again");
    this.busy.add(me);
    let why: Why | "ok" | null = quick(name, text);
    try {
      why ??= await this.judge(name, text);
    } finally {
      this.busy.delete(me);
    }
    if (why === null) return later("silent");
    if (!this.on) return later("off");
    if (why === "ok" && same()) return refuse("again");
    const ok = why === "ok";
    pulse.count(ok ? "sms" : "sms:no");
    this.list.push({ id: crypto.randomUUID(), name, text, key, at: this.now(), why: why === "ok" ? null : why });
    if (this.list.length > SHELF) this.list.shift();
    if (!ok) {
      this.save();
      return refuse(why as Why);
    }
    this.changed();
    return { type: "sent", ok: true, say: "Прошло модерацию. Смотрите под часами, пока идёт клип" };
  }

  // Хозяину

  /** Последние сообщения, новые сверху */
  report() {
    const list = this.list.slice(-40).reverse();
    return {
      on: this.on,
      list: list.map(({ id, name, text, at, why }) => ({
        id,
        name,
        text,
        at,
        why: why && why in WHY ? WHY[why as Why] : why,
      })),
    };
  }
  /** Убрать с экранов. Уже едущее исчезнет сразу */
  drop(id: string) {
    const x = this.list.find((x) => x.id === id && x.why === null);
    if (!x) return;
    x.why = "убрано хозяином";
    this.changed();
  }
  turn(on: boolean) {
    this.on = on;
    this.changed();
  }
}
