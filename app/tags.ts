/** Метки ссылок: откуда пришли. Общее для сервера и страницы хозяина. Метка говорит о ссылке, а не о человеке. */

/** Ссылку раздают гостям, поэтому в ней всегда настоящий адрес, откуда бы хозяин ни открыл страницу */
export const SITE = "https://neirogonek.dorblustudio.ru";
/** Её рассылает «Поделиться»: тот же лендинг, а в мессенджере открытка «Вам подарок!» (server/gift.ts) */
export const GIFT = "/podarok";

/** Страницы, на которые можно дать ссылку */
export const PLACES = {
  hello: { path: "/", name: "Лендинг" },
  tv: { path: "/tv", name: "Телевизор /tv" },
  pc: { path: "/pc", name: "Компьютер /pc" },
  m: { path: "/m", name: "Телефон /m" },
  help: { path: "/help", name: "Справка" },
} as const;
export type Place = keyof typeof PLACES;

/** Готовые варианты. medium это вид площадки, Метрика по нему складывает отчёты */
export const SOURCES: Record<string, { name: string; medium: string }> = {
  telegram: { name: "Телеграм", medium: "social" },
  vk: { name: "ВК", medium: "social" },
  threads: { name: "Threads", medium: "social" },
  youtube: { name: "YouTube", medium: "video" },
  tiktok: { name: "TikTok", medium: "video" },
  paper: { name: "QR на бумаге", medium: "qr" },
};

export type Tag = { page: Place; source: string; medium: string; campaign: string };
/** Чужих меток за сутки было слишком много: лишние складываем сюда */
export const REST = "other";
/** Что посчитали по метке: переходы, открыли эфир, включили, подключили телефон */
export const STEPS = ["come", "open", "on", "pair"] as const;

const LONG = 40;
/** Метку может прислать кто угодно, поэтому только буквы, цифры и три знака */
export const tidy = (x: string) =>
  x
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_")
    .replace(/[^a-zа-яё0-9._-]/g, "")
    .slice(0, LONG);

export const keyOf = (t: Tag) => [t.page, t.source, t.medium, t.campaign].join("|");
/** Из присланного или сохранённого. null: метки нет или страница незнакомая */
export function parse(x: string): Tag | null {
  const [page = "", ...rest] = x.slice(0, 400).split("|");
  const [source = "", medium = "", campaign = ""] = rest.map(tidy);
  return Object.hasOwn(PLACES, page) && source ? { page: page as Place, source, medium, campaign } : null;
}

const LATIN: Record<string, string> = Object.fromEntries(
  "а-a б-b в-v г-g д-d е-e ё-e ж-zh з-z и-i й-y к-k л-l м-m н-n о-o п-p р-r с-s т-t у-u ф-f х-h ц-ts ч-ch ш-sh щ-sch ъ- ы-y ь- э-e ю-yu я-ya"
    .split(" ")
    .map((x) => x.split("-") as [string, string]),
);
/** Русские буквы в адресе превращаются в длинные %D0…, а код для камеры становится гуще */
export const latin = (x: string) => tidy(tidy(x).replace(/[а-яё]/g, (c) => LATIN[c] ?? ""));

export function make(page: Place, from: string, campaign: string): Tag {
  const known = Object.keys(SOURCES).find((k) => k === latin(from) || SOURCES[k]!.name === from.trim());
  return {
    page,
    source: known ?? latin(from),
    medium: known ? SOURCES[known]!.medium : "link",
    campaign: latin(campaign),
  };
}
export function urlOf(origin: string, t: Tag) {
  const q = new URLSearchParams({ utm_source: t.source, utm_medium: t.medium });
  if (t.campaign) q.set("utm_campaign", t.campaign);
  return `${origin}${PLACES[t.page].path}?${q.toString()}`;
}
