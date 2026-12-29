/** По какой ссылке пришли. Метку помнит браузер гостя неделю: ссылку часто открывают днём, а эфир включают вечером.
 *  Номера гостя тут нет, метка одна на всех, кто пришёл по этой ссылке. Стоит одну посылку, и только если метка есть */
import { send } from "./fail.ts";

const WEEK = 7 * 24 * 3600_000;
const PAGES: Record<string, string | undefined> = {
  "/": "hello",
  "/podarok": "hello",
  "/tv": "tv",
  "/pc": "pc",
  "/m": "m",
  "/help": "help",
};
/** Страницу открыла программа: наши проверки и чужие роботы. В счёт не идёт */
export const robot = navigator.webdriver === true;
/** Планшет по строке браузера не отличить от телевизора и компьютера, выдаёт его экран под несколько пальцев */
export const touch = navigator.maxTouchPoints > 1;

try {
  const page = PAGES[location.pathname];
  const from = new URLSearchParams(location.search);
  if (page && from.get("utm_source") && !robot) {
    const part = (x: string) => (from.get(`utm_${x}`) ?? "").replace(/\|/g, "").slice(0, 80);
    const tag = [page, part("source"), part("medium"), part("campaign")].join("|");
    localStorage.setItem("tag", `${Date.now()} ${tag}`);
    // Обновили страницу: это тот же переход
    if (sessionStorage.getItem("tag") !== tag) {
      sessionStorage.setItem("tag", tag);
      send({ tag });
    }
  }
  // Телевизор и закладка запоминают адрес: без метки в нём каждое открытие не станет новым переходом.
  // На лендинге адрес нужен Метрике
  if (page && page !== "hello" && from.get("utm_source")) {
    const song = from.get("s"); // пришли по ссылке на песню
    history.replaceState(null, "", location.pathname + (song ? `?s=${encodeURIComponent(song)}` : "") + location.hash);
  }
} catch {
  // память браузера закрыта: обойдёмся без метки
}

/** Приписка к адресу живой связи: метка и сколько секунд назад по ней пришли */
export function trace() {
  let more = location.pathname === "/m" ? "&via=m" : "";
  if (robot) more += "&robot";
  if (touch) more += "&touch";
  try {
    const m = /^(\d+) (.+)$/.exec(localStorage.getItem("tag") ?? "");
    const ago = m ? Date.now() - Number(m[1]) : WEEK;
    if (m && ago < WEEK) more += `&ago=${Math.max(0, Math.round(ago / 1000))}&tag=${encodeURIComponent(m[2]!)}`;
    else if (m) localStorage.removeItem("tag");
  } catch {
    // памяти нет
  }
  return more;
}
