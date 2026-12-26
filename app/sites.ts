/** Площадки, с которых берём клипы по ссылке. Одни и те же для сервера и для поля на пульте. */
const SITES = new Map([
  ["youtube.com", "YouTube"],
  ["youtu.be", "YouTube"],
  ["vk.com", "VK Видео"],
  ["vk.ru", "VK Видео"],
  ["vk.cc", "VK Видео"],
  ["vkvideo.ru", "VK Видео"],
  ["vksport.vkvideo.ru", "VK Видео"],
  ["rutube.ru", "Rutube"],
  ["ok.ru", "OK"],
]);
/** Подпись, пока названия ролика ещё нет: «Клип с YouTube», «Клип из OK» */
export const clipFrom = (site: string) => `Клип ${site === "YouTube" || site === "Rutube" ? "с" : "из"} ${site}`;

function parse(text: string) {
  try {
    const url = new URL(/^https?:/i.test(text) ? text : `https://${text}`);
    const host = url.hostname.replace(/^(www|m|music|new)\./, "");
    return [{ url, host, site: (!url.port && !url.username && SITES.get(host)) || null }];
  } catch {
    return [];
  }
}
/** Ссылка в тексте: приложения часто «делятся» ею вместе с названием. Наша площадка важнее остальных.
 *  Без https:// узнаём по пути после адреса, иначе ссылкой был бы и «mr.president». site = null: площадка чужая */
export function linkIn(raw: string) {
  const text = raw.slice(0, 2000);
  const found = text.match(/https?:\/\/\S+/gi) ?? text.match(/(?:[\w-]+\.)+[a-z]{2,}(?::\d+)?\/\S*/gi) ?? [];
  const links = found.flatMap((x) => parse(x.replace(/[)\]}>»"'.,;:!]+$/, "")));
  return links.find((x) => x.site) ?? links[0] ?? null;
}
