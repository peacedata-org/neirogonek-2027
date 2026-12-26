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
export function complain(fail: string, at = "", from = page()) {
  if (!fail || sent.length >= 5 || sent.indexOf(fail + at) >= 0) return;
  sent.push(fail + at);
  send({ fail: fail.slice(0, 400), at, page: from });
}
/** Обещание, которое не сбылось */
export function report(x: unknown) {
  const place = x instanceof Error ? /([\w.-]+\.js:\d+:\d+)/.exec(x.stack ?? "") : null;
  complain(x instanceof Error ? `${x.name}: ${x.message}` : String(x), place ? place[1]! : "");
}
export function fails() {
  window.addEventListener("error", (e) => {
    // Без имени файла: чужое расширение или картинка, к нам не относится
    if (e.message && e.filename)
      complain(e.message, `${e.filename.split(/[?#]/)[0]!.split("/").pop()}:${e.lineno}:${e.colno}`);
  });
  window.addEventListener("unhandledrejection", (e) => report(e.reason));
}
