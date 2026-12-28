/** Комната, с которой прежняя версия страницы поставила эту в рамку (shell.ts). Пусто: обычная страница */
export const heir = parent !== window ? /^#fresh-([\w-]{16})$/.exec(location.hash)?.[1] : undefined;
/** Окно, которому принадлежат адрес, история и весь экран */
export const home: Window = heir ? parent : window;

/** Договор между страницей в рамке и окном, которое её держит. Окно бывает старше на несколько выкладок, поэтому слова не
 *  меняем, только добавляем.
 *  Новая внешнему окну: ready (mark: какая я), fail (why), here (эфир у меня, показывайте), plays (песня пошла),
 *  tick (раз в секунду, on: эфир идёт). Внешнее ей: go (kit).
 *  Та, что в эфире, внешнему окну: ask (room, path), drop, pass (kit). Внешнее ей: set (mark), lost, stay, bye.
 *  kit это то, что прежняя страница отдаёт новой. Внешнее окно передаёт его не глядя, а новая берёт, что узнала */
export type Word = { fresh?: string; [more: string]: unknown };
export type Kit = { stock?: unknown; shown?: unknown };
export const tell = (to: Window, fresh: string, more: object = {}) =>
  to.postMessage({ fresh, ...more }, location.origin);
/** Слова, которые пришли из окна from */
export function hear(from: () => unknown, words: Record<string, (m: Word) => void>) {
  const work = (e: MessageEvent<Word | null>) => {
    const word = e.origin === location.origin && e.source === from() && e.data && e.data.fresh;
    if (word && Object.hasOwnProperty.call(words, word)) words[word]!(e.data!);
  };
  addEventListener("message", work);
}
