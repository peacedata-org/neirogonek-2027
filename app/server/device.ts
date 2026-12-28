/** Чем открыли страницу. Саму строку браузера не храним, только это */
export type Kind = "tv" | "pc" | "phone";

const TV = /smart-?tv|tizen|web0s|webos|bravia|mitv|mibox|(google|android) ?tv|hbbtv|netcast|vidaa|crkey|\baft[a-z]/i;

/** via: страница сама говорит, что эфир идёт внутри телефона (/m).
 *  touch: у неё сенсорный экран. Планшет по строке браузера не узнать: iPad называет себя Маком, Android молчит */
export function kindOf(agent: string, via = "", touch = false): Kind {
  if (via === "m") return "phone";
  if (TV.test(agent)) return "tv";
  if (touch && /android|macintosh/i.test(agent)) return "phone"; // планшеты считаем вместе с телефонами
  if (/iphone|ipad|ipod|mobile/i.test(agent)) return "phone";
  if (/windows nt|macintosh|x11|cros/i.test(agent)) return "pc";
  return "tv"; // Android без слова Mobile: приставка или телевизор
}

export const isBot = (agent: string) => !agent || /bot\b|crawl|spider|slurp|preview|lighthouse|headless/i.test(agent);

/** «Chrome 79»: по версии видно, старый ли телевизор. У Яндекса своя версия, а видео показывает движок, и на телевизоре он
 *  бывает на годы старше: «YaBrowser 26 (Chrome 101)». Без него два разных телевизора в журнале выглядят одним */
export function browserOf(agent: string) {
  const engine = /Chrome\/(\d+).* YaBrowser\//.exec(agent);
  const m =
    /(YaBrowser|Edg|OPR|SamsungBrowser|Firefox|FxiOS|CriOS|Chrome)\/(\d+)/.exec(
      agent.replace(/Chrome\/\S+ (?=.*(YaBrowser|Edg|OPR)\/)/, ""),
    ) ?? /(Version)\/(\d+).*Safari/.exec(agent);
  if (!m) return "браузер неизвестен";
  return `${m[1] === "Version" ? "Safari" : m[1]} ${m[2]}${engine ? ` (Chrome ${engine[1]})` : ""}`;
}
