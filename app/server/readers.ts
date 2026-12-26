/** Кто сейчас читает лендинг. Страница сама напоминает о себе (web/here.ts), замолчала: забываем.
 *  Номер случайный, на одно открытие страницы. Живёт только здесь, в памяти: ни в базу, ни в журнал не попадает */
import type { Kind } from "./device.ts";

/** Страница говорит раз в 45 секунд. Одна весть может потеряться, две подряд уже значат, что её закрыли */
const LIFE = 100_000;
const MANY = 5000;
const ID = /^[\w-]{16}$/;
type Reader = { kind: Kind; at: number; room: string };

export class Readers {
  private all = new Map<string, Reader>();
  constructor(
    private clock: () => number = Date.now,
    private many = MANY,
  ) {}

  /** room: комната пробы на этой странице, если проба там бывает. gone: страницу закрыли или свернули. false: такое не принимаем */
  hear(id: unknown, kind: Kind, room: unknown = "", gone = false) {
    if (typeof id !== "string" || !ID.test(id) || typeof room !== "string" || (room && !ID.test(room))) return false;
    if (gone) this.all.delete(id);
    else {
      if (!this.all.has(id) && this.all.size >= this.many) this.sweep();
      if (this.all.has(id) || this.all.size < this.many) this.all.set(id, { kind, at: this.clock(), room });
    }
    return true;
  }
  private sweep() {
    for (const [id, x] of this.all) if (this.clock() - x.at > LIFE) this.all.delete(id);
  }
  /** С чего читают. on: комнаты, экран которых уже посчитан. Проба на странице идёт: это тот же человек */
  kinds(on: ReadonlySet<string>) {
    this.sweep();
    return [...this.all.values()].filter((x) => !on.has(x.room)).map((x) => x.kind);
  }
  get size() {
    return this.all.size;
  }
}
/** Один на весь сервер */
export const readers = new Readers();
