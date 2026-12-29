/** Ошибки браузера уходят в журнал хозяина. Не больше пяти со страницы, одинаковые один раз */
export function send(what: Record<string, unknown>) {
  try {
    navigator.sendBeacon("/beat", JSON.stringify(what));
  } catch {
    // не ушло и ладно
  }
}
const page = () => {
  const path = location.pathname;
  return path === "/" || path === "/podarok"
    ? "hello"
    : path === "/m"
      ? "phone"
      : /^\/(tv|pc)$|^\/swap\//.test(path) // третий у страницы в рамке, web/swap.ts
        ? "screen"
        : path === "/admin"
          ? "admin"
          : "remote";
};
/** Новая страница, пока эфир не у неё (heir.ts), в журнал не пишет: зритель её беды не увидит, а о неудаче скажет окно */
let mute = false;
export const silent = (on: boolean) => void (mute = on);
const sent: string[] = [];
/** clip и sec: какой клип не открылся и на какой секунде. Та же беда у другой песни это новая ошибка */
export function complain(fail: string, at = "", from = page(), clip?: string, sec?: number) {
  const same = fail + at + (clip || "");
  if (mute || !fail || sent.length >= 5 || sent.indexOf(same) >= 0) return;
  sent.push(same);
  send({ fail: fail.slice(0, 400), at, page: from, clip, sec });
}
/** Обещание, которое не сбылось */
export function report(x: unknown) {
  const place = x instanceof Error ? /([\w.-]+\.js:\d+:\d+)/.exec(x.stack ?? "") : null;
  complain(x instanceof Error ? `${x.name}: ${x.message}` : String(x), place ? place[1]! : "");
}
/** Ошибка в нашем коде. Без имени файла: чужое расширение или картинка, к нам не относится.
 *  ResizeObserver loop: браузер перенёс замер на следующий кадр, это не поломка */
export const ours = (e: ErrorEvent) => !!e.message && !!e.filename && !/^ResizeObserver loop/.test(e.message);
/** Файл и место. У главной имени в адресе нет, а без него сервер место не примет. Имя страницы вместо файла значит,
 *  что код вставлен снаружи, например приложением, внутри которого открыли ссылку */
export const spotOf = (e: Pick<ErrorEvent, "filename" | "lineno" | "colno">) =>
  `${e.filename.split(/[?#]/)[0]!.split("/").pop() || "hello"}:${e.lineno}:${e.colno}`;
export function fails() {
  window.addEventListener("error", (e) => {
    if (ours(e)) complain(e.message, spotOf(e));
  });
  window.addEventListener("unhandledrejection", (e) => report(e.reason));
}
