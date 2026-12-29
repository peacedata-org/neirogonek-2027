/** Очередь проверок в браузере: кого запускать следующим и сколько ему ждать. Чистый расчёт, без часов и процессов */

/** Дольше ни одна проверка не идёт: значит, повисла */
export const LIMIT = 6 * 60_000;
/** Столько проверка ждёт своих мест, потом для неё их копят */
export const PATIENCE = 60_000;
/** Столько проверок с браузером идёт рядом с чужим полным прогоном. Ядро с добавками одного общего файла сюда входит */
export const SMALL = 14;

/** Сколько секунд идут самые долгие, пока эта машина не знает сама. Остальные около USUAL */
const SECONDS: Record<string, number> = {
  midnight: 190,
  "mobile-phone": 120,
  "admin-look": 105,
  "mirrors-guests": 60,
  sms: 90,
  "lag-pair": 85,
  "moment-yes": 70,
  "admin-days": 65,
  game: 65,
};
const USUAL = 35;

/** Прошлые длительности: имя проверки и секунды */
export type Times = Record<string, number>;
export const guess = (name: string, past: Times) => past[name] ?? SECONDS[name] ?? USUAL;
/** Один странный прогон не должен перевернуть очередь, поэтому новое подмешиваем */
export const blend = (old: number | undefined, fresh: number) =>
  Math.round((old === undefined ? fresh : 0.7 * old + 0.3 * fresh) * 10) / 10;
/** Свой предел проверки, мс. Сколько она идёт, не знаем: общий */
export const limit = (seconds?: number) =>
  seconds === undefined ? LIMIT : Math.min(LIMIT, Math.max(90_000, Math.round(3000 * seconds)));

/** Те же ли это неудачи. Сценарии внутри проверки идут рядом, поэтому порядок строк не важен. Числа тоже: замеры и порты
 *  у каждой попытки свои */
/** С 23:30 до 00:30 страница в эфире новую версию не берёт (night в web/ripe.ts): проверки смены страницы падали бы
 *  каждую ночь. Запущенной в этот час даём пояс, где сейчас полдень, и серверу, и браузеру. Пояс задали сами: не трогаем.
 *  Нужен он тем, кто выкладывает новую версию через test/release.ts */
export function noon(now: Date, own?: string): { TZ?: string } {
  const minute = now.getHours() * 60 + now.getMinutes();
  // Запас в 10 минут: проверка идёт не дольше LIMIT
  if (own || (minute >= 30 && minute < 23 * 60 + 20)) return {};
  const shift = 12 - now.getUTCHours();
  // В именах Etc знак наоборот: Etc/GMT-3 это UTC+3
  return { TZ: `Etc/GMT${shift > 0 ? "-" : "+"}${Math.abs(shift)}` };
}
export const same = (a: string[], b: string[]) => {
  const [x, y] = [a, b].map((all) => all.map((line) => line.replace(/\d+([.,]\d+)?/g, "#")).sort());
  return x!.join("\n") === y!.join("\n");
};

export type Job = {
  name: string;
  /** Сколько мест занимает. 0: браузера нет, идёт сбоку */
  seats: number;
  seconds: number;
  /** Следит за временем: ждёт, пока кончится быстрая */
  calm?: boolean;
  /** Повтор: идёт раньше остальных */
  first?: boolean;
  /** С какого мига ей не хватает мест */
  since?: number;
};

/** Тяжёлые первыми: лёгкими легко заполнить конец. Равные по имени, чтобы порядок всегда был один */
const order = (a: Job, b: Job) =>
  Number(!!b.first) - Number(!!a.first) ||
  b.seats * b.seconds - a.seats * a.seconds ||
  (a.name < b.name ? -1 : Number(a.name > b.name));

export class Line<J extends Job = Job> {
  #jobs: J[] = [];
  constructor(jobs: J[] = []) {
    for (const x of jobs) this.add(x);
  }
  get size() {
    return this.#jobs.length;
  }
  /** Сколько ждёт тех, кому браузер не нужен */
  get sides() {
    return this.#jobs.filter((x) => !x.seats).length;
  }
  add(job: J) {
    this.#jobs.push(job);
    this.#jobs.sort(order);
  }
  #out(job: J | undefined) {
    if (job) this.#jobs.splice(this.#jobs.indexOf(job), 1);
    return job;
  }
  /** Первая из тех, кому браузер не нужен */
  side() {
    return this.#out(this.#jobs.find((x) => !x.seats));
  }
  /** room: сколько мест свободно, quiet: быстрая кончилась. go: запускай. save: копи места ей, никого не пуская вперёд */
  next(room: number, now: number, quiet = true): { go?: J; save?: J } {
    const able = this.#jobs.filter((x) => x.seats && (quiet || !x.calm));
    const tight = able.find((x) => x.seats > 1 && x.seats > room);
    if (tight) tight.since ??= now;
    const hungry = able.find((x) => x.since !== undefined && now - x.since > PATIENCE);
    if (hungry && hungry.seats > room) return { save: hungry };
    return { go: this.#out(hungry ?? able.find((x) => x.seats <= room)) };
  }
}
