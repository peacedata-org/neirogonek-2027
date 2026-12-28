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
  return path === "/"
    ? "hello"
    : path === "/m"
      ? "phone"
      : path === "/tv" || path === "/pc"
        ? "screen"
        : path === "/admin"
          ? "admin"
          : "remote";
};
const sent: string[] = [];
/** clip и sec: какой клип не открылся и на какой секунде. Та же беда у другой песни это новая ошибка */
export function complain(fail: string, at = "", from = page(), clip?: string, sec?: number) {
  const same = fail + at + (clip || "");
  if (!fail || sent.length >= 5 || sent.indexOf(same) >= 0) return;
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
export function fails() {
  window.addEventListener("error", (e) => {
    if (ours(e)) complain(e.message, `${e.filename.split(/[?#]/)[0]!.split("/").pop()}:${e.lineno}:${e.colno}`);
  });
  window.addEventListener("unhandledrejection", (e) => report(e.reason));
}
