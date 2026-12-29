/** Лендинг: плашка про политику и Яндекс Метрика. Метрика считает с открытия страницы, «Принять» только прячет плашку.
 *  Метрика считает и эфир (air.ts), на пульте её нет. Плашка только на лендинге */

import type { Kind } from "../server/device.ts";

/** Номер счётчика Яндекс Метрики, он публичный. 0: не подключена, тогда и абзац в privacy.html другой */
export const COUNTER: number = 115407143;
/** Дата политики и номер редакции за этот день. Сменились: спрашиваем заново */
const POLICY = "2026-12-30 1";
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

/** Адрес страницы для Метрики: после # лежит номер комнаты, из параметров нужны только метки рекламы */
function here() {
  const from = new URLSearchParams(location.search);
  const tags = new URLSearchParams();
  for (const name of ["utm_source", "utm_medium", "utm_campaign", "utm_content"])
    if (from.get(name)) tags.set(name, from.get(name)!);
  // Не tags.size: он только с Chrome 113 и Safari 17, на старых метки пропали бы молча
  const query = tags.toString();
  return location.origin + location.pathname + (query && `?${query}`);
}
/** Откуда пришли: только сайт, без страницы. Телеграм на Android называет себя android-app://…, у него origin пустой */
function whence(url: string) {
  if (!document.referrer) return url;
  const { protocol, host } = new URL(document.referrer);
  // Пустое значение тег сам подменил бы на полный document.referrer
  return host === location.host ? url : `${protocol}//${host}/`;
}

let counting = false;
/** Цель в Метрике. Счётчик не запущен: ничего не делает */
export function goal(name: "start" | "air" | `live_${Kind}` | `watch_s${30 | 60 | 180}` | "watch5" | "watch30") {
  if (counting) (window as unknown as { ym?: Ym }).ym?.(COUNTER, "reachGoal", name);
}

/** Страницу сменили на эфир, не загружая заново: Метрики там нет */
export function hangUp() {
  if (counting) (window as unknown as { ym?: Ym }).ym?.(COUNTER, "destruct");
  counting = false;
}

export function count() {
  // Кто попросил браузер «Не отслеживать», того не считаем
  const veto =
    navigator.doNotTrack === "1" || (navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
  if (!COUNTER || veto || location.host !== HOME || top !== window) return;
  const w = window as unknown as { ym?: Ym };
  counting = true;
  // Страницу сменили, не загружая заново (leap.ts): тег уже здесь, второй раз не качаем
  if (!w.ym) {
    const queue: Ym = (...x) => void (queue.a ??= []).push(x);
    queue.l = Date.now();
    w.ym = queue;
    const s = document.createElement("script");
    s.async = true;
    s.referrerPolicy = "no-referrer";
    s.src = `https://mc.yandex.ru/metrika/tag.js?id=${COUNTER}`;
    document.head.append(s);
  }
  const ym: Ym = (...x) => w.ym!(...x);
  const url = here();
  const referrer = whence(url);
  // Записи экрана нет: на странице живой пульт. Кто пробыл 15 секунд, тот не отказ
  const quiet = { webvisor: false, clickmap: false, trackLinks: false, trackHash: false, accurateTrackBounce: true };
  ym(COUNTER, "init", { url, referrer, defer: true, ...quiet });
  ym(COUNTER, "hit", url, { referrer });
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
