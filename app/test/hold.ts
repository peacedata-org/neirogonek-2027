/** Замки и порты проверок: одни на весь компьютер, на все рабочие копии сразу.
 *  Замок держит ядро Linux, пока жив процесс. Упал он или его убили, замок снят, и чистить нечего. */

const at = (name: string) => `\0neirogonek-test:${Bun.hash(name).toString(36)}`;

export type Lock = { free: () => Promise<void> };
/** Кто делит места, говорит это в ответе. Без метки отвечает прежний код: он считает, что все браузеры его */
const MARK = "seats";

/** Берёт замок, пока его не отпустят. null: он у другого. about: что ответить тому, кто ждёт */
export function take(name: string, about = () => ""): Lock | null {
  try {
    const server = Bun.serve({ unix: at(name), fetch: () => new Response(about(), { headers: { [MARK]: "1" } }) });
    server.unref();
    return { free: () => server.stop(true) };
  } catch (e) {
    if ((e as { code?: string }).code === "EADDRINUSE") return null;
    throw e;
  }
}

/** Берёт замок до конца процесса. false: он у другого */
export const hold = (name: string, about = () => "") => !!take(name, about);

/** Спрашивает того, у кого замок. null: он свободен. old: держит прежний код или не успел ответить */
export const ask = (name: string): Promise<{ about: string; old: boolean } | null> =>
  fetch("http://localhost/", { unix: at(name), keepalive: false, signal: AbortSignal.timeout(2000) }).then(
    async (r) => ({ about: await r.text(), old: !r.headers.has(MARK) }),
    (e: Error) => (e.name === "TimeoutError" ? { about: "", old: true } : null),
  );

/** Места для браузеров, одни на все прогоны. Набирает их только тот, у кого касса: двое, взявшие по половине,
 *  ждали бы друг друга вечно */
export class Desk {
  #till: Lock | null = null;
  #mine: Lock[] = [];
  constructor(
    private size: number,
    private about = () => "",
    private prefix = "",
  ) {}
  /** Всё, у чего можно спросить, кто занял места */
  get names() {
    return [`${this.prefix}касса`, ...Array.from({ length: this.size }, (_, i) => `${this.prefix}место ${i}`)];
  }
  /** choose получает число свободных мест и говорит, сколько взять. null: копим, касса и места остаются у нас */
  async take(choose: (room: number) => number | null): Promise<Lock[]> {
    const [till, ...seats] = this.names;
    this.#till ??= take(till!, this.about);
    if (!this.#till) return [];
    for (const name of seats) {
      const seat = take(name, this.about); // своё накопленное тоже занято
      if (seat) this.#mine.push(seat);
    }
    const count = choose(this.#mine.length);
    if (count === null) return [];
    const got = this.#mine.splice(0, count);
    await Promise.all(this.#mine.splice(0).map((x) => x.free()));
    await this.#till.free();
    this.#till = null;
    return got;
  }
}

/** Свободен ли порт на всех адресах сразу */
function free(port: number) {
  try {
    Bun.listen({ hostname: "0.0.0.0", port, socket: { data() {} } }).stop(true);
    return true;
  } catch {
    return false;
  }
}

/** Сколько портов подряд получает одна проверка */
const ROW = 10;

/** Первый из десяти свободных портов подряд. Они наши, пока жив этот процесс. Живые 2028–2033 сюда не попадают */
export function ports(): number {
  for (let i = 0; i < 500; i++) {
    const first = 20_000 + ROW * Math.floor(Math.random() * 1000);
    if (hold(`порты ${first}`) && Array.from({ length: ROW }, (_, k) => first + k).every(free)) return first;
  }
  throw new Error("Свободных портов не нашлось");
}
