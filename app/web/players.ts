/** Плееры эфира: видео и все источники звука. Часть телевизоров разрешает звук каждому плееру отдельно, поэтому новая
 *  версия страницы (swap.ts) своих не заводит, а получает те, что уже открыло нажатие.
 *  Они рождаются во внешнем окне и там же лежат: будь плеер из рамки, он держал бы в памяти всю ушедшую страницу.
 *  В рамку переезжает только видео, его надо показать. Звуку место в документе не нужно, он играет и так */
import { $ } from "./dom.ts";
import { heir, home } from "./home.ts";

/** Окно бывает старше страницы на несколько выкладок. Поменялся смысл полей: номер другой, и страница в эфир не просится */
const VERSION = 1;
export type Players = {
  v: number;
  /** Номер экрана. Страница сменилась, а экран для сервера тот же */
  screen: string;
  all: Record<string, HTMLMediaElement>;
  /** Источники, которые нажатие ещё не открыло */
  shut: HTMLAudioElement[];
  /** Как снять то, что повесили через addEventListener */
  ties: (() => void)[];
};
declare global {
  interface Window {
    players?: Players;
  }
}

const random = () =>
  String.fromCharCode(...Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => 97 + (x % 26)));
const given = heir && home.players && home.players.v === VERSION ? home.players : null;
/** Чего нам не хватило у прежней страницы. Пусто: всё на месте */
export let lack = heir && !given ? "players of another version" : "";
export const players: Players =
  given || (window.players = { v: VERSION, screen: random(), all: {}, shut: [], ties: [] });

/** Плеер по его роли. Новой странице он достаётся от прежней. Такой роли там не было: свой плеер телевизор мог бы и не
 *  пустить, поэтому в эфир не выходим. Пока рамка ждёт очереди, плееры она не трогает: они играют у прежней страницы */
export function role<T extends HTMLMediaElement>(name: string, make: () => T) {
  const had = players.all[name];
  if (had) return had as T;
  const x = make();
  if (heir) lack ||= `no player: ${name}`;
  else players.all[name] = x;
  return x;
}

/** Слушатель, который не достанется следующей странице. Возвращает, как его снять */
export function tie(x: HTMLMediaElement, type: string, work: () => void) {
  const off = () => {
    x.removeEventListener(type, work);
    players.ties = players.ties.filter((t) => t !== off);
  };
  x.addEventListener(type, work);
  players.ties.push(off);
  return off;
}

/** Отпускает файл и декодер */
export function unload(x: HTMLMediaElement) {
  x.pause();
  x.removeAttribute("src");
  x.load();
}
/** Плеер как новый: ни файла, ни обработчиков, ни настроек. Остаётся одно разрешение на звук */
function blank(x: HTMLMediaElement) {
  const any = x as unknown as Record<string, unknown>;
  for (const key in x) if (key.indexOf("on") === 0 && any[key]) any[key] = null;
  if (x.srcObject) x.srcObject = null;
  unload(x);
  // Переносим уже пустым: с файлом браузер начал бы его загрузку заново. Останься видео в документе рамки, её не
  // отпустила бы память
  if (x.ownerDocument !== home.document) home.document.adoptNode(x);
  x.remove();
  while (x.attributes.length) x.removeAttribute(x.attributes[0]!.name);
  x.defaultPlaybackRate = x.playbackRate = x.volume = 1;
  x.muted = false;
}
/** Забирает плееры у страницы, как бы она ни кончила: зовёт и она сама, и внешнее окно, когда новая не вышла */
export function clear() {
  for (const off of players.ties) off();
  for (const name in players.all) blank(players.all[name]!);
}

/** Страница отдаёт плееры. На месте видео остаётся пустое такое же: по нему она потом поставит своё обратно */
export function lift(video: HTMLVideoElement) {
  unload(video);
  video.replaceWith(video.cloneNode());
  clear();
}
/** Ставит видео на место того, что в разметке, и с его же настройками */
export function seat(video: HTMLVideoElement) {
  const place = $("v");
  for (const { name, value } of Array.from(place.attributes)) video.setAttribute(name, value);
  place.replaceWith(video);
}
