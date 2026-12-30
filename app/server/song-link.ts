/** Ссылка на песню: /s/НОМЕР ведёт на эфир для этого устройства, а в страницу вписаны название и картинка песни.
 *  Их видят мессенджеры и сама страница: по ним она просит нажать «Играть» (web/song-link.ts) */
import type { Song } from "../shared.ts";
import { SITE } from "../tags.ts";
import type { Kind } from "./device.ts";

const HOMES: Record<Kind, string> = { phone: "/m", pc: "/pc", tv: "/tv" };
/** Метки рекламы и прочее из адреса остаются */
export function songUrl(kind: Kind, clip: string, search = "") {
  const more = new URLSearchParams(search);
  more.delete("s");
  const rest = more.toString();
  return `${HOMES[kind]}?s=${clip}${rest && `&${rest}`}`;
}

const safe = (x: string) =>
  x.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const meta = (key: "name" | "property", name: string, text: string) =>
  `<meta ${key}="${name}" content="${safe(text)}">`;

/** Общие теги страницы убираем: мессенджер берёт первый попавшийся */
export const retag = (html: string, own: string[]) =>
  html
    .replace(/<meta (?:property="og:|name="twitter:)[^>]*>/g, "")
    .replace("</title>", () => `</title>\n${own.join("")}`);

/** card: есть ли у песни широкая картинка. Нет: показываем квадратную обложку */
export function dress(html: string, { clip, artist, title }: Pick<Song, "clip" | "artist" | "title">, card: boolean) {
  return retag(html, [
    meta("property", "og:title", artist ? `${artist} — ${title}` : title),
    meta("property", "og:description", "Нажмите, и песня заиграет. Дальше караоке, игры и Аркадий Мандаринов"),
    meta("property", "og:url", `${SITE}/s/${clip}`),
    meta("property", "og:image", `${SITE}/${card ? "card" : "cover"}/${clip}?2`),
    ...(card ? [meta("property", "og:image:width", "1200"), meta("property", "og:image:height", "630")] : []),
    meta("name", "twitter:card", card ? "summary_large_image" : "summary"),
    meta("name", "song", clip),
    meta("name", "song-title", title),
    meta("name", "song-artist", artist),
  ]);
}
