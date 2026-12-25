/** Разные гости за сутки без номеров и cookie. Браузер сам помнит дату прошлого захода и называет её серверу.
 *  Сервер видит: сегодня уже был, был раньше или впервые. Кто именно, не знает. Стоит одну посылку на открытие страницы */
import { robot, touch } from "./tag.ts";

/** Был тут раньше, чем мы начали помнить даты: что-то из нашего в памяти уже лежит. Смотрим, пока страница своего не записала */
const known = (() => {
  try {
    return Object.keys(localStorage).some((k) => k !== "tag"); // метку ссылки кладут прямо сейчас
  } catch {
    return false;
  }
})();
const KEY = { guest: "here", pult: "here-pult" };
const told: string[] = [];

export function visit(who: keyof typeof KEY) {
  // Эфир на лендинге и на /m это та же страница, а не второй гость
  if (robot || top !== self || told.indexOf(who) >= 0) return;
  told.push(who);
  const tell = async () => {
    let was = "";
    try {
      was = localStorage.getItem(KEY[who]) ?? "";
    } catch {
      // памяти нет: каждый раз как новый
    }
    const body = JSON.stringify({ here: who, was: was || (known ? "бывал" : ""), touch });
    const said = await fetch("/beat", { method: "POST", body, keepalive: true })
      .then((r) => (r.ok ? r.text() : ""))
      .catch(() => "");
    const [, today, left] = /^(\S+) (\d+)$/.exec(said) ?? [];
    if (!today) return;
    try {
      localStorage.setItem(KEY[who], today);
    } catch {
      // запомнить негде
    }
    setTimeout(next, Number(left));
  };
  /** Сутки сменились, а страница открыта. Сама по себе она не гость: ждём, пока её тронут или откроют снова */
  const next = () => {
    const signs = ["pointerdown", "keydown", "visibilitychange"];
    const come = () => {
      if (document.hidden) return;
      for (const x of signs) document.removeEventListener(x, come, true);
      void tell();
    };
    for (const x of signs) document.addEventListener(x, come, true);
  };
  void tell();
}
