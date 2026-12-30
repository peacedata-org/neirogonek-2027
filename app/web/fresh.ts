/** Вышла новая версия страницы, а эта открыта. Сервер называет метки своей сборки (server/fresh.ts), своя лежит в разметке.
 *  Пока они совпадают, страница только сравнивает две строки. Когда можно меняться, решает ripe.ts. */
import type { Pages } from "../shared.ts";
import { pathname } from "./home.ts";
import { may, slept, tries } from "./ripe.ts";
import { save, stored } from "./storage.ts";

const KEY = "fresh";
/** Не вышло: столько не пробуем снова, иначе просили бы страницу каждую секунду */
const LATER = 30_000;

const markIn = (page: Document) => page.querySelector<HTMLMetaElement>("meta[name=mark]")?.content ?? "";
/** Метка этой страницы. Пусто: собрали без неё */
export const mine = markIn(document);
let now: Pages | null = null;
/** Сервер назвал метки: мы подключились или хозяин повернул рубильник */
export const news = (x: Pages) => (now = x);

/** Метка новой страницы, если эта устарела. Пусто: всё свежее, меток нет или обновлять не велено.
 *  page: другая страница в рамке внутри этой */
export function stale(kind: "tv" | "remote", page?: Document | null) {
  const own = page === undefined ? mine : page ? markIn(page) : "";
  const mark = now ? now[kind] : "";
  return own && mark !== own ? mark : "";
}

/** Велено ли прямо сейчас перейти на эту страницу посреди вечера. У замены на ходу свой рубильник. Сервер о нём не сказал:
 *  он из прежней выкладки, и его страница в рамке не поймёт, что должна ждать */
export const midway = (mark: string) => !!now && now.swap === true && stale("tv") === mark;

/** Новой странице: сервер всё ещё хочет в эфире именно её */
export const welcome = () => !!now && now.swap === true && !!now.tv && now.tv === mine;

/** Столько после сна считаем экран только что проснувшимся: Wi-Fi возвращается не сразу */
const UP = 2 * 60_000;
let beat = 0;
let up = -Infinity;
/** Зовём раз в секунду. Телевизор спал, значит, замолчали и мы. Спрашиваем часы: performance.now во сне может стоять.
 *  true: только что проснулись */
export function pulse() {
  const rose = slept(beat, Date.now());
  if (rose) up = performance.now();
  beat = Date.now();
  return rose;
}
export const woke = () => performance.now() - up < UP;

/** Брать ли начала следующих песен (heads.ts). Сервер о них не сказал: он из прежней выкладки, обойдёмся */
export const headsOn = () => !!now && now.heads === true;

let turn = { mark: "", at: 0 };
/** Дошла ли до нас очередь. О выкладке триста экранов узнают в одну секунду, а новую страницу качают вразнобой.
 *  Проснувшийся экран не ждёт: просыпаются все в разное время, а страница у него бывает старше на несколько выкладок */
export function queue(mark: string) {
  if (turn.mark !== mark) turn = { mark, at: performance.now() + Math.random() * now!.spread * 1000 };
  if (woke()) turn.at = 0;
  return performance.now() >= turn.at;
}

const memory = () => tries(stored(KEY, "sessionStorage"));
/** Память вкладки бывает закрыта: тогда не узнать, пробовали ли уже, и лучше не начинать */
const remembers = () => save(KEY, stored(KEY, "sessionStorage") ?? "", "sessionStorage");
/** Можно ли пробовать эту метку */
export const free = (mark: string) => may(memory(), mark, Date.now()) && remembers();
/** Запоминает попытку. false: не вышло, значит, не пробуем */
export const note = (mark: string) =>
  save(KEY, JSON.stringify({ at: Date.now(), marks: [...memory().marks, mark].slice(-20) }), "sessionStorage");

let busy = false;
let rest = -Infinity;
/** Обновляет страницу целиком, когда терять нечего. fit: всё ещё можно? go: сам переход, до него страница запоминает своё место.
 *  Сначала берём новую страницу сами: без связи вместо неё появилась бы ошибка браузера, а посредник мог отдать и старую */
export async function renew(kind: "tv" | "remote", mark: string, fit: () => boolean, go: () => void) {
  if (busy || performance.now() < rest || !fit() || !free(mark)) return;
  busy = true;
  const want = now![kind];
  const text = await fetch(pathname(), { cache: "no-store" })
    .then((r) => (r.ok ? r.text() : ""))
    .catch(() => "");
  busy = false;
  rest = performance.now() + LATER;
  // Пока качали, хозяин мог повернуть рубильник, а сервер назвать уже другую сборку
  if (now![kind] === want && text.indexOf(`content="${want}"`) > 0 && fit() && note(mark)) go();
}
