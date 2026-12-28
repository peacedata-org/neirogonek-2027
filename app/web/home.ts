/** Комната, с которой прежняя версия страницы поставила эту в рамку (shell.ts). Пусто: обычная страница */
export const heir = parent !== window ? /^#fresh-([\w-]{16})$/.exec(location.hash)?.[1] : undefined;
/** Окно, которому принадлежат адрес, история, весь экран и плееры (players.ts) */
export const home: Window = heir ? parent : window;

/** Адрес, который видит гость. У рамки свой, служебный */
export const pathname = () => home.location.pathname;

/** Договор между страницей в рамке и окном, которое её держит. Окно бывает старше на несколько выкладок, поэтому слова не
 *  меняем, только добавляем. По порядку:
 *  1. Та, что в эфире, окну: ask (room, path, turn), поставь рамку. Передумала: drop. Новая окну: ready (mark: какая я).
 *     path это особый адрес (shared.ts), на нём сборка, которая договора не знает, ничего не отдаёт.
 *     Окно прежней: set (mark) или lost, рамки больше нет.
 *  2. Песня сменилась. Прежняя освободила плееры и говорит окну pass (kit), окно новой: go (kit).
 *  3. Новая подключилась: here, показывайте. Песня пошла: plays. До этого слова прежняя молча ждёт рядом. Клипу не
 *     хватает данных, но они едут: loads, подождите ещё.
 *  4. Окно прежней: bye, уходи. Новой: yours, теперь эфир твой. Дальше она раз в секунду говорит tick (on: эфир идёт).
 *  Не вышло на любом шаге, оборвалась связь, повернули рубильник: новая говорит fail (why) или молчит слишком долго. Окно
 *  забирает у неё плееры и убирает рамку, а прежней говорит stay: играй дальше.
 *  turn это номер попытки. Окно повторяет его прежней странице в каждом слове: запоздалое, о прошлой рамке, она не слушает.
 *  Новой номер не нужен, у каждой попытки своя рамка.
 *  kit это то, что прежняя страница отдаёт новой. Окно передаёт его не глядя, а новая берёт, что узнала */
export type Word = { fresh?: string; [more: string]: unknown };
export type Kit = { stock?: unknown; shown?: unknown };
export const tell = (to: Window, fresh: string, more: object = {}) =>
  to.postMessage({ fresh, ...more }, location.origin);
/** Слова, которые пришли из окна from */
export function hear(from: () => unknown, words: Record<string, (m: Word) => void>) {
  const work = (e: MessageEvent<Word | null>) => {
    const who = from(); // рамку убрали: слово из неё приходит уже ниоткуда
    const word = !!who && e.origin === location.origin && e.source === who && e.data && e.data.fresh;
    if (word && Object.hasOwnProperty.call(words, word)) words[word]!(e.data!);
  };
  addEventListener("message", work);
}
