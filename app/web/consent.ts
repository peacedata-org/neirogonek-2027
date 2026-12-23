/** Лендинг: плашка про политику и Яндекс Метрика. Метрика считает с открытия страницы, «Принять» только прячет плашку.
 *  На эфире, пульте и телевизоре нет ни того, ни другого */

/** Номер счётчика Яндекс Метрики. 0: не подключена. Появился номер: абзац для privacy.html лежит в docs/admin.md */
export const COUNTER: number = 0;
/** Дата политики. Сменилась: спрашиваем заново */
const POLICY = "2026-12-23";
const KEY = "policy";
const HOME = "neirogonek.dorblustudio.ru";

const read = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};
type Ym = { (...x: unknown[]): void; a?: unknown[][]; l?: number };

function count() {
  // Кто попросил браузер «Не отслеживать», того не считаем
  const veto =
    navigator.doNotTrack === "1" || (navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
  if (!COUNTER || veto || location.host !== HOME || top !== window) return;
  const w = window as unknown as { ym?: Ym };
  const ym: Ym = (...x) => void (ym.a ??= []).push(x);
  ym.l = Date.now();
  w.ym = ym;
  const s = document.createElement("script");
  s.async = true;
  s.referrerPolicy = "no-referrer";
  s.src = `https://mc.yandex.ru/metrika/tag.js?id=${COUNTER}`;
  document.head.append(s);
  // Только адрес страницы: после # лежит номер комнаты. Записи экрана нет, на странице живой пульт
  const url = location.origin + location.pathname;
  const quiet = { webvisor: false, clickmap: false, trackLinks: false, trackHash: false, accurateTrackBounce: false };
  ym(COUNTER, "init", { url, referrer: url, defer: true, ...quiet });
  ym(COUNTER, "hit", url, { referrer: url });
}

export function consent() {
  count();
  if (read() === POLICY) return;
  const box = document.createElement("aside");
  box.id = "policy";
  box.ariaLabel = "Политика конфиденциальности";
  box.innerHTML = `<p>Используя наш сайт, вы соглашаетесь с <a href="/privacy">политикой конфиденциальности</a>.${COUNTER ? " На сайте есть cookie и Яндекс Метрика." : ""}</p><button class="btn" type="button">Принять</button>`;
  box.querySelector("button")!.onclick = () => {
    try {
      localStorage.setItem(KEY, POLICY);
    } catch {
      // запомнить негде: спросим и в следующий раз
    }
    box.remove();
    document.body.classList.remove("asking");
  };
  document.body.append(box);
  document.body.classList.add("asking");
}
