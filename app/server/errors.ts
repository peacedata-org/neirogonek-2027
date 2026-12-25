/** Почему клип не вышел: гостю коротко и что делать, техническое остаётся в журнале сервера. */
const OTHER_PLACE = "Поищите этот клип на Rutube или VK Видео";

export const SAY = {
  link: "Нужна ссылка на ролик с YouTube, VK Видео, Rutube или OK",
  short: "Короткую ссылку откройте в браузере и вставьте полный адрес ролика",
  list: "Это канал или плейлист. Откройте один ролик и пришлите ссылку на него",
  bot: `YouTube просит подтвердить, что мы не робот. ${OTHER_PLACE}`,
  age: "Ролик 18+, площадка отдаёт его только после входа. Найдите другой",
  private: "Ролик только для своих или по подписке. Найдите открытый",
  geo: "В нашей стране этот ролик недоступен. Найдите другой",
  gone: "Ролик удалён или закрыт. Найдите другой",
  blocked: "Этот ролик убрали по просьбе правообладателя. Найдите другой",
  long: "Ролик длиннее 3 часов. Пришлите покороче",
  heavy: "Ролик слишком тяжёлый. Пришлите покороче",
  live: "Это прямой эфир или премьера. Пришлите обычный ролик",
  format: "Телевизор такое видео не покажет. Найдите этот клип в другом месте",
  slow: "Площадка не ответила вовремя. Отправьте ссылку ещё раз",
  queue: "Очередь полна. Отправьте ссылку через пару минут",
  busy: "Уже качаются два длинных видео. Отправьте своё через несколько минут",
  full: "На сервере кончилось место. Попробуйте позже",
  other: "Не получилось открыть ролик. Попробуйте ещё раз или пришлите другую ссылку",
};
export type Kind = keyof typeof SAY;

export class Fail extends Error {
  constructor(
    public kind: Kind,
    public detail = "",
  ) {
    super(SAY[kind]);
  }
}

/** Порядок важен: YouTube начинает с «Video unavailable» почти любой отказ, поэтому удаление ищем последним.
 *  Страна раньше правообладателя: закрытое только в стране сервера может открыться у помощника */
const SIGNS: [Kind, RegExp][] = [
  ["bot", /not a bot/i],
  ["format", /requested format is not available|DRM protected/i],
  ["age", /confirm your age|age[- ]?(restricted|verification|gate)|inappropriate for some|18\+/i],
  [
    "geo",
    /(not (made this video )?available|blocked( it)?) (in|from) your|geo.?restrict|в вашей стране|вашем регионе/i,
  ],
  ["blocked", /rightholder|copyright|claimed content|правообладател/i],
  [
    "private",
    /private|registered users|log ?in|sign in|access denied|access to this video is restricted|members[- ]only|join this channel|premium|paid|subscri|по подписке|доступ (ограничен|запрещ)/i,
  ],
  ["live", /live (event|stream)|premieres? in|is upcoming/i],
  [
    "gone",
    /deleted|removed|no longer available|does not exist|not (been )?found|video (is )?unavailable|HTTP Error (404|410)|is blocked|has been blocked|temporarily unavailable|not available|изъят|удал[её]н|не найден/i,
  ],
  [
    "slow",
    /timed? ?out|connection (reset|refused|aborted)|unable to connect|network is unreachable|name resolution|getaddrinfo|remote end closed|SSL|HTTP Error (429|5\d\d)/i,
  ],
];

/** Вывод yt-dlp в понятную причину. Смотрим только строки ошибок: в предупреждениях бывает лишнее. */
export function explain(output: string): Fail {
  const lines = output.trim().split("\n");
  const errors = lines.filter((l) => l.startsWith("ERROR"));
  const text = (errors.length ? errors : lines.slice(-3)).join("\n");
  return new Fail(SIGNS.find(([, sign]) => sign.test(text))?.[0] ?? "other", text.slice(0, 600));
}
