/** СМС-чат: один на всех, кто смотрит клипы. */
import { type AdminData, type FromServer, type Sms, SMS_PAUSE, type SmsLine } from "../shared.ts";
import { readFileSync } from "node:fs";
import { writeJson } from "./files.ts";
import { journal } from "./journal.ts";
import { Limit } from "./limits.ts";
import { BRIEF, type Judge, LATER, NAME, NOBODY, quick, TEXT, tidy, type Why, WHY } from "./moderator.ts";

const HOUR = 3600_000;
/** Столько часов сообщение ходит по экранам, и столько штук помнит каждый экран */
export const FRESH = 6 * HOUR;
export const ROUND = 40;
/** Отмеченные звёздочкой не устаревают, но место в сорока занимают. Гостям его должно хватать */
export const STARS = 10;
/** Подпись хозяина. Гость тоже может так подписаться, но цвет на экране даёт только boss */
const BOSS = "Админ";
const KEEP = 3 * 24 * HOUR;
/** Столько помним телефону отказ за грубость: следом обычно пишут то же самое, но с пробелом или без буквы */
const SCOLD = 10 * 60_000;
const ROUGH: (string | null)[] = ["rude", "mean", "retort"] satisfies Why[];
const SHELF = 500;

type Kept = Sms["list"][number] & { at: number; why: string | null; key: string };
const DROPPED = "убрано хозяином";
/** Не прошло у модератора. Убранное хозяином сначала прошло */
const refused = (x: Kept) => x.why !== null && x.why !== DROPPED;
export type Answer = Extract<FromServer, { type: "sent" }>;
/** Кто пишет: телефон, адрес и вечер */
type Author = { me: string; ip: string; room: string };

/** Та же подпись, тот же текст и та же причина: одна строка со счётчиком. Время и место в списке у неё от последнего раза */
function folded(list: Kept[]) {
  const rows = new Map<string, Kept & { times: number }>();
  for (const x of list) {
    const id = JSON.stringify([x.name, x.text, x.why]);
    const times = (rows.get(id)?.times ?? 0) + 1;
    rows.delete(id);
    rows.set(id, { ...x, times });
  }
  return [...rows.values()];
}

export class SmsChat {
  private list: Kept[] = [];
  private on = true;
  /** За одним адресом сидит целый дом, поэтому на телефон предел строже, чем на адрес */
  private phones: Limit;
  private homes: Limit;
  private busy = new Set<string>();
  /** Отказы за грубость по телефонам, три последних разных. key тот же, что у повторов: подпись и текст без пробелов и
   *  знаков. judged: решила нейросеть, а не правила. Правила цепляются и к знакам: «С*Новым*годом» */
  private scolded = new Map<string, { at: number; why: Why; key: string; judged: boolean; said: string }[]>();
  /** До какого времени вечер молчит после своего сообщения */
  private pauses = new Map<string, number>();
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
    this.list = this.list.filter((x) => x.star || this.now() - x.at < KEEP);
    this.trim();
    this.phones.sweep();
    this.homes.sweep();
    for (const [room, till] of this.pauses) if (till <= this.now()) this.pauses.delete(room);
    for (const [me, list] of this.scolded) if (this.now() - list[list.length - 1]!.at >= SCOLD) this.scolded.delete(me);
  }
  /** Лишнее старое убираем, отмеченное звёздочкой не трогаем */
  private trim() {
    let extra = this.list.length - SHELF;
    if (extra > 0) this.list = this.list.filter((x) => x.star || extra-- <= 0);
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

  private fresh = (x: Kept) => x.why === null && (!!x.star || this.now() - x.at < FRESH);
  private get stars() {
    return this.list.filter((x) => x.star).length;
  }
  /** Все отмеченные и последние из остальных, вместе не больше ROUND. По порядку, свежее в конце */
  private round(): Kept[] {
    const good = this.list.filter(this.fresh);
    let extra = good.length - ROUND;
    return good.filter((x) => x.star || extra-- <= 0);
  }

  /** Что идёт на экранах */
  air(): Sms {
    return {
      type: "sms",
      on: this.on,
      list: this.on
        ? this.round().map(({ id, name, text, star, boss }) => ({
            id,
            name,
            text,
            ...(star && { star }),
            ...(boss && { boss }),
          }))
        : [],
    };
  }

  /** Сколько мс этому вечеру ещё нельзя писать */
  wait = (room: string) => Math.max(0, (this.pauses.get(room) ?? 0) - this.now());

  /** paused: пауза вечера началась или её сняли, пора сказать пультам */
  async send(rawName: unknown, rawText: unknown, { me, ip, room }: Author, paused = () => {}): Promise<Answer> {
    const later = (why: keyof typeof LATER): Answer => ({ type: "sent", ok: false, say: LATER[why] });
    if (!this.on) return later("off");
    const text = tidy(rawText, TEXT);
    const name = tidy(rawName, NAME) || NOBODY;
    const plain = (x: string) => x.toLowerCase().replace(/[^\p{L}\d]/gu, "");
    // «С Новым годом!» пишут все, поэтому повтор это та же подпись с тем же текстом
    const key = plain(text) && `${plain(name)}:${plain(text)}`;
    const refuse = (why: Why): Answer => ({
      type: "sent",
      ok: false,
      say: WHY[why],
      ...(why === "retort" ? { retort: true } : { refused: true }),
    });
    if (!key) return refuse("empty");
    if (this.wait(room)) return later("pause"); // кнопку обогнали: два телефона разом или старая страница
    if (this.busy.has(me) || !this.phones.ok(me) || !this.homes.ok(ip)) return later("often");
    const same = () => this.list.some((x) => x.key === key && this.fresh(x));
    if (same()) return refuse("again");
    this.busy.add(me);
    const at = this.now(); // модератор отвечает не по порядку, а разговор идёт по порядку
    const before = (this.scolded.get(me) ?? []).filter((x) => at - x.at < SCOLD);
    const was = before.find((x) => x.key === key);
    const plainly = quick(name, text);
    // Те же буквы, что в отказанном: «ло х» после «лох». Нейросеть об этом не спрашиваем
    let why: Why | "ok" | null = plainly ?? (was?.judged ? was.why : null);
    const till = at + SMS_PAUSE;
    if (why !== "empty") {
      this.pauses.set(room, till);
      paused();
    }
    try {
      why ??= await this.judge(
        name,
        text,
        // Те же буквы, а правилам теперь придраться не к чему: значит, дело было в знаках, о повторе не спрашиваем
        before.filter((x) => x !== was).map((x) => ({ why: x.why, said: x.said })),
      );
    } finally {
      this.busy.delete(me);
    }
    if (why === null) {
      // Гость не виноват, пусть повторит. Пока модератор молчал, мог написать сосед: его паузу не трогаем
      if (this.wait(room) && this.pauses.get(room) === till) {
        this.pauses.delete(room);
        paused();
      }
      return later("silent");
    }
    if (!this.on) return later("off");
    if (why === "ok" && same()) return refuse("again");
    const ok = why === "ok";
    const id = crypto.randomUUID();
    const after = this.list.findLastIndex((x) => x.at <= at) + 1;
    this.list.splice(after, 0, { id, name, text, key, at, why: why === "ok" ? null : why });
    this.trim();
    if (!ok) {
      if (ROUGH.includes(why)) {
        const said = was?.said ?? `${name}: ${text}`; // первое написание самое ясное
        const last = { at, why: why as Why, key, judged: !plainly || !!was?.judged, said };
        // Берём память заново: пока модератор думал, хозяин мог пустить прежнее в эфир
        const rest = (this.scolded.get(me) ?? []).filter((x) => x.key !== key && at - x.at < SCOLD);
        this.scolded.set(me, [...rest, last].slice(-3));
      }
      this.save();
      return refuse(why as Why);
    }
    this.changed();
    return { type: "sent", ok: true, say: "Прошло модерацию. Смотрите под часами, пока идёт клип", id };
  }

  // Хозяину

  /** Три окна, новые сверху: что на экранах сейчас, что уже ушло и что не пропустил модератор.
   *  У ушедшего без пометки просто кончилось время. Одинаковые отказы стоят одной строкой, n считает их все */
  report(): AdminData["sms"] {
    const air = new Set(this.round());
    const show = (list: (Kept & { times?: number })[], note: (x: Kept) => string) => ({
      n: list.length,
      list: list
        .slice(-ROUND)
        .reverse()
        .map(({ id, name, text, at, star, boss, times, ...x }): SmsLine => {
          const line = { id, name, text, at, star, boss, times };
          return { ...line, note: note({ ...x, ...line }), can: x.why === null };
        }),
    });
    const bad = this.list.filter(refused);
    return {
      on: this.on,
      till: FRESH,
      round: ROUND,
      stars: this.stars,
      most: STARS,
      air: show([...air], () => ""),
      gone: show(
        this.list.filter((x) => !refused(x) && !air.has(x)),
        (x) => (x.why ? "убрали вы" : this.fresh(x) ? "вытеснили новые" : ""),
      ),
      refused: {
        // Гостю ещё и советуем, как быть, хозяину хватит причины
        ...show(folded(bad), (x) => BRIEF[x.why as Why] ?? (WHY[x.why as Why] ?? x.why!).split(".")[0]!),
        n: bad.length,
      },
    };
  }
  /** Убрать с экранов. Уже едущее исчезнет сразу */
  drop(id: string) {
    const x = this.list.find((x) => x.id === id && x.why === null);
    if (!x) return;
    x.why = DROPPED;
    delete x.star;
    this.changed();
  }
  /** Модератор ошибся: в эфир как новое, на полный срок. Такие же отказы уходят вместе с ним.
   *  false: среди отказов его уже нет */
  pass(id: string) {
    const x = this.list.find((x) => x.id === id && refused(x));
    if (!x) return false;
    const there = this.round().some((o) => o.key === x.key); // гость успел написать ещё раз, и оно на экранах
    this.list = this.list.filter((o) => o.key !== x.key || !refused(o));
    for (const [me, list] of this.scolded) {
      const rest = list.filter((o) => o.key !== x.key);
      if (rest.length) this.scolded.set(me, rest);
      else this.scolded.delete(me);
    }
    if (!there) this.list.push({ ...x, at: this.now(), why: null });
    this.trim();
    this.changed();
    return true;
  }
  /** Звёздочка: сообщение не устаревает, а ушедшее возвращается. false: отмечать больше некуда или нечего */
  star(id: string, on: boolean) {
    const x = this.list.find((x) => x.id === id && x.why === null);
    if (!x || (on && !x.star && this.stars >= STARS)) return false;
    if (on) x.star = true;
    else delete x.star;
    this.changed();
    return true;
  }
  /** Сообщение от хозяина: без модератора. Звёздочку, если нужна, он ставит сам. false: пусто или такое уже идёт */
  say(raw: unknown) {
    const text = tidy(raw, TEXT);
    const key = `!${text.toLowerCase()}`; // у гостей ключ с такого знака не начинается
    if (!/[\p{L}\d]/u.test(text) || this.list.some((x) => x.key === key && this.fresh(x))) return false;
    this.list.push({ id: crypto.randomUUID(), name: BOSS, text, key, at: this.now(), why: null, boss: true });
    this.trim();
    this.changed();
    return true;
  }
  turn(on: boolean) {
    this.on = on;
    this.changed();
  }
}
