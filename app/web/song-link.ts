/** Ссылка на песню. Пришли по ней: эфир ждёт одного нажатия «Играть» и начинается прямо с этой песни.
 *  Пока смотрят, адрес идёт за эфиром: скопировали из строки браузера, и у друга начнётся то же самое.
 *  Название в страницу вписывает сервер (server/song-link.ts) */
import { kindOf } from "../server/device.ts";
import type { View } from "../shared.ts";
import { SITE } from "../tags.ts";
import { home } from "./home.ts";
import { save, stored } from "./storage.ts";
import { touch } from "./tag.ts";

export type Asked = { clip: string; artist: string; title: string };

/** Какую песню эта вкладка сама поставила в адрес. С ней страницу обновили, а не пришли по ссылке: вечер идёт дальше */
const KEY = "song";
const meta = (name: string) => document.querySelector<HTMLMetaElement>(`meta[name=${name}]`)?.content ?? "";

/** Песня, за которой пришли. null: обычный вход, обновили страницу или ссылка ведёт не на это устройство и мы уже уходим */
export function wanted(): Asked | null {
  const clip = meta("song");
  if (!clip || clip === stored(KEY, "sessionStorage")) return null;
  // Адрес скопировали с компьютера, а открыли на телефоне, или наоборот
  const kind = kindOf(navigator.userAgent, "", touch);
  const here = location.pathname === "/m";
  if (here !== (kind === "phone")) {
    location.replace(`${kind === "phone" ? "/m" : kind === "tv" ? "/tv" : "/pc"}?s=${clip}`);
    return null;
  }
  return { clip, artist: meta("song-artist"), title: meta("song-title") };
}

/** Клип, который гость принёс сам, живёт сутки и только в его вечере: ссылки на него нет */
export const linkable = (song: View["song"]) => song.id.indexOf("link:") !== 0;
export const songLink = (song: View["song"]) => `${SITE}/s/${song.clip}`;

let last: string | undefined;
let tail = "";
/** Песня сменилась: меняем адрес. Историю не трогаем, «Назад» работает как раньше.
 *  Запомнить песню негде: в адрес её не пишем, иначе обновление страницы не отличить от прихода по ссылке.
 *  Сверяемся с самим адресом: «Назад» на телефоне возвращает ступеньку, где он ещё прежний */
export function follow(song: View["song"]) {
  const clip = linkable(song) ? song.clip : "";
  if (clip !== last) {
    last = clip;
    tail = save(KEY, clip || null, "sessionStorage") && clip ? `?s=${clip}` : "";
  }
  const { history, location } = home;
  if (location.search !== tail) history.replaceState(history.state, "", location.pathname + tail);
}

const PLAY = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v16l13-8z"/></svg>`;
/** Экран «Играть» на компьютере и телевизоре. Нажать можно куда угодно, с пульта это ОК.
 *  go зовём внутри нажатия: иначе браузер не пустит звук */
export function door(song: Asked, go: () => void) {
  const box = document.createElement("div");
  box.id = "door";
  box.innerHTML = `<img alt=""><div><b></b><span></span><button type="button">${PLAY}<i>Играть</i></button></div>`;
  box.querySelector("img")!.src = `/cover/${song.clip}`;
  box.querySelector("b")!.textContent = song.title;
  box.querySelector("span")!.textContent = song.artist;
  const label = box.querySelector("i")!;
  let gone = false;
  function press() {
    if (gone) return;
    gone = true;
    label.textContent = "Включаю…";
    go();
  }
  box.onclick = (e) => {
    e.stopPropagation(); // под нами кнопки начала вечера
    press();
  };
  const key = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || !/^(Enter| |Arrow.*|MediaPlayPause)$/.test(e.key)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.key.indexOf("Arrow") !== 0) press();
  };
  addEventListener("keydown", key, true);
  document.body.append(box);
  return () => {
    removeEventListener("keydown", key, true);
    box.remove();
  };
}

/** Эфир на компьютере пошёл: показываем в углу код, чтобы телефон стал пультом. Рисует его drawLink(), как и остальные */
export function callPhone() {
  const box = document.createElement("div");
  box.id = "summon";
  box.innerHTML = `<div class="qr"></div><p><b>Телефон станет пультом</b>Наведите камеру на код</p>`;
  document.getElementById("tv")!.append(box);
  return box;
}
