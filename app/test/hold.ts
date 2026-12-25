/** Замки и порты проверок: одни на весь компьютер, на все рабочие копии сразу.
 *  Замок держит ядро Linux, пока жив процесс. Упал он или его убили, замок снят, и чистить нечего. */

const at = (name: string) => `\0neirogonek-test:${Bun.hash(name).toString(36)}`;

/** Берёт замок. false: он у другого. about: что ответить тому, кто ждёт */
export function hold(name: string, about = () => ""): boolean {
  try {
    Bun.serve({ unix: at(name), fetch: () => new Response(about()) }).unref();
    return true;
  } catch (e) {
    if ((e as { code?: string }).code === "EADDRINUSE") return false;
    throw e;
  }
}

/** Что говорит о себе тот, у кого замок */
export const holder = (name: string) =>
  fetch("http://localhost/", { unix: at(name), signal: AbortSignal.timeout(2000) }).then(
    (r) => r.text(),
    () => "",
  );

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
