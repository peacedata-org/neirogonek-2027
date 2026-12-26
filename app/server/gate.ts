/** Вход в прошлый вечер: код и пароль. Три ошибки, потом отдых, чтобы чужой вечер нельзя было подобрать. */
export const TRIES = 3;
/** За одним серым адресом сидит целый район, поэтому на весь адрес запас больше */
export const CROWD = 30;
/** Один и тот же вечер ломают с разных адресов: вечер отдыхает для всех, кроме своих телефонов */
export const SIEGE = 15;
export const REST = 15 * 60_000;

type Mark = { misses: number; at: number };
export type Try = { room: string } | { room: null; left: number; wait: number };

export class Gate {
  private marks = new Map<string, Mark>();

  constructor(
    private find: (code: string, pin: string) => string | null,
    private now: () => number = Date.now,
  ) {}

  private misses(key: string) {
    const mark = this.marks.get(key);
    return mark && this.now() - mark.at < REST ? mark.misses : 0;
  }
  private miss(key: string) {
    this.marks.set(key, { misses: this.misses(key) + 1, at: this.now() });
  }
  private wait(key: string, limit: number) {
    return this.misses(key) >= limit ? this.marks.get(key)!.at + REST - this.now() : 0;
  }

  /** Не говорим, что именно неверно, код или пароль */
  enter(ip: string, device: string, code: string, pin: string): Try {
    const keys: [string, number][] = [
      [`я ${ip} ${device}`, TRIES],
      [`адрес ${ip}`, CROWD],
      [`вечер ${code}`, SIEGE],
    ];
    const wait = Math.max(...keys.map(([key, limit]) => this.wait(key, limit)));
    if (wait > 0) return { room: null, left: 0, wait };
    const room = this.find(code, pin);
    if (room) {
      this.marks.delete(keys[0]![0]);
      return { room };
    }
    for (const [key] of keys) this.miss(key);
    const left = Math.max(0, TRIES - this.misses(keys[0]![0]));
    return { room: null, left, wait: left ? 0 : REST };
  }

  sweep() {
    for (const [key, { at }] of this.marks) if (this.now() - at >= REST) this.marks.delete(key);
  }
}

/** Аркадий про каждую ошибку */
export const GRUMBLES: Record<"two" | "one" | "rest" | "again", string[]> = {
  two: [
    "Не тот пароль! Цифры хорошие, просто не отсюда. Ещё две попытки, я отвернулся. Ну, почти!",
    "Мимо! Но жали уверенно, мне понравилось. Попробуйте ещё, у вас две попытки.",
  ],
  one: [
    "Опять мимо! Осталась одна попытка. Барабанную дробь изображу сам: др-р-р!",
    "Снова не то! Последняя попытка. Подсказка: пароль написан на пульте. Я ничего не говорил!",
  ],
  rest: [
    "Три раза мимо! Всё, перерыв пятнадцать минут. Вы ищите пароль на пульте, а я сбегаю за мандарином.",
    "Сейф обиделся! Дадим ему пятнадцать минут остыть. А пароль, кстати, всё это время был на пульте.",
  ],
  again: ["Рано-рано! Сейф ещё дуется. Подождите чуть-чуть, я с ним поговорю."],
};
export const grumble = (left: number, fresh: boolean, random = Math.random) => {
  const list = GRUMBLES[left === 2 ? "two" : left === 1 ? "one" : fresh ? "rest" : "again"];
  return list[Math.floor(random() * list.length)]!;
};
