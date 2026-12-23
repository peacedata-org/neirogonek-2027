/** Аркадий помогает с приложением: узнаёт вопрос, даёт модели нужную страницу справки и отвечает сам, если модель молчит. */
import { bare, type Topic, topic, TOPICS } from "../help.ts";
import { score, tokens } from "../find.ts";
import { TILES } from "../tiles.ts";
import type { Show } from "./show.ts";

/** Вопрос о приложении, на который в справке темы не нашлось */
export const UNKNOWN: Topic = {
  id: "napisat-nam",
  q: "Справка: всё по порядку",
  a: "Вот этого я не знаю, а выдумывать не стану.",
  words: [],
};
/** Что сейчас в эфире. solo: спросили с телефона, на котором эфир и идёт */
export type Now = Pick<Show["s"], "on" | "mode" | "paused" | "mute"> & { doing: string; solo: boolean; tvs: number };
export type Aid = { topics: Topic[]; now: Now };

const ASK =
  /(^| )(как|кто|где|куда|откуда|почему|чего|можно|нельзя|какой|какая|какие|что|подска|покаж|помог|научи|не|нет|нету|пропал|хочу|хотим|нужн|надо|давай|включи|выключи|отключи|убери|поставь|сделай|верни|останови|переключи|поменяй|смени|закажи|забудь|хватит|ищу)[а-я]*( |$)/;
/** Слова, которые бывают только в разговоре о самом приложении */
const ABOUT = /(^| )(кнопк|приложени|пульт|вкладк|настройк|справк|интерфейс|менюшк|сайт)[а-я]*( |$)/;
/** «Не получилось», «не вижу такой»: это про прошлую подсказку */
const STUCK =
  /(^| )(не (получ|выш|вижу|нашл|наш|помогл|работа|понял|поняла|могу)|где это|где она|где он|а дальше|и что дальше|как это)/;

/** Темы, подходящие к вопросу, самая точная первой. Пусто: обычный разговор. last: о чём была прошлая подсказка */
export function pickTopics(text: string, last?: string): Topic[] {
  const said = tokens(text);
  const line = (
    text
      .toLowerCase()
      .replace(/ё/g, "е")
      .match(/[a-zа-я0-9]+/g) ?? []
  ).join(" ");
  const ask = ASK.test(line) || text.includes("?");
  const found = TOPICS.map((t) => ({ t, n: score(t.words, said, ask) })).filter((x) => x.n > 0);
  found.sort((a, b) => b.n - a.n);
  const old = last ? topic(last) : undefined;
  if (old && said.length < 7 && STUCK.test(line)) return [old];
  if (found.length)
    return found
      .filter((x) => x.n > found[0]!.n - 1.2)
      .map((x) => x.t)
      .slice(0, 3);
  // «Как включить Высоцкого»: имён в справке нет, но ищут явно песню
  if (/(^| )(как (включить|поставить|заказать)|не могу найти) [а-яa-z]/.test(text.toLowerCase()))
    return [topic("zakaz")!];
  return ask && ABOUT.test(line) ? [UNKNOWN] : [];
}

const answer = (t: Topic, solo: boolean) => (solo && t.solo) || t.a;
/** Что сделать сначала: без этого совет из справки не сработает */
export function first(t: Topic, now: Now) {
  if (!now.on) return t.needs ? `Эфир ещё не начат. Сначала нажмите «${now.solo ? "Включить эфир" : "Поехали"}».` : "";
  if (now.paused && now.mode !== "tv" && t.needs && t.id !== "pauza")
    return "Сейчас пауза, пульт заперт. Сначала снимите её на вкладке «Пульт».";
  if (now.paused && t.id === "pauza") return "Пауза уже стоит.";
  if (t.needs === "song" && (now.mode === "game" || now.mode === "story"))
    return `Сейчас ${now.mode === "game" ? "идёт игра" : "идёт передача"}, песня ждёт. Сначала закончите её на вкладке «Пульт».`;
  if (t.needs === "song" && (now.mode === "menu" || now.mode === "tv" || now.mode === "studio"))
    return "Сначала нажмите «Клип» на вкладке «Пульт».";
  if (t.id === "zvuk") {
    if (now.paused) return "Эфир на паузе, поэтому тихо. Снимите её на вкладке «Пульт».";
    if (now.mute) return "Звук выключен на пульте. Нажмите «Без звука» ещё раз, и он вернётся.";
    if (now.mode === "tv")
      return `Сейчас включено «${now.solo ? "Тишина" : "На ТВ"}», поэтому тихо. Нажмите «Клип» на вкладке «Пульт».`;
    if (now.mode === "game") return "В играх музыка молчит нарочно, чтобы думалось.";
  }
  return "";
}
/** Точный ответ из справки. Его видно на телефоне, и его же Аркадий говорит, когда модель молчит */
export function brief(t: Topic, now: Now) {
  const start = first(t, now);
  // Причина тишины уже названа, остальные советы ни к чему
  return start && t.id === "zvuk" ? start : `${start} ${answer(t, now.solo)}`.trim();
}
const sent = (now: Now) =>
  now.solo ? "Подробности оставил на экране, под ответом." : "Подробности прислал на телефон.";
export const spoken = ({ topics: [t], now }: Aid) => `${brief(t!, now)} ${sent(now)}`;

/** Одной строкой: что сейчас на экране */
export function describe({ on, paused, mode, mute, doing, solo, tvs }: Now) {
  const where = solo
    ? "Гость смотрит эфир на этом же телефоне, пульт под кадром."
    : `Гость пишет с телефона-пульта, эфир на ${tvs > 1 ? "нескольких экранах" : "телевизоре или компьютере"}.`;
  const what = !on
    ? "Эфир ещё не начат, на экране код для телефона"
    : {
        clip: "Идёт клип",
        rest: "Включено «Мы едим»: тихая музыка и кошка",
        tv: "Включено «На ТВ»: эфир молчит, пока смотрят обычный канал",
        studio: "На экране студия",
        menu: "Открыто меню с играми",
        game: `Идёт игра «${doing}», песня ждёт`,
        story: `Идёт передача «${doing}»`,
      }[mode];
  return `${where} ${what}.${on && paused ? " Стоит пауза, кнопки на вкладке «Пульт» заперты." : ""}${mute ? " Звук выключен." : ""}`;
}
/** Страница справки для модели. Только подходящие темы: лишнее это время и деньги */
export function assignment({ topics, now }: Aid) {
  const known = topics.filter((t) => t !== UNKNOWN);
  const pages = known.map((t) => {
    const start = first(t, now);
    const steps = (t.steps ?? []).map(bare).join(" ");
    return `[${t.id}] ${t.q}\n${start ? `Сначала: ${start}\n` : ""}Ответ: ${answer(t, now.solo)}${steps ? `\nПо шагам: ${steps}` : ""}`;
  });
  return `Похоже, гость спрашивает, как пользоваться эфиром. ${describe(now)}
${pages.length ? `Подходящие страницы справки:\n${pages.join("\n")}` : "В справке такой темы нет."}
Если вопрос и правда об этом, первым предложением ответь точно и по делу: какая вкладка и какая кнопка. Названия бери из справки слово в слово, своих кнопок не придумывай, учти, что сейчас на экране. Потом можно одну короткую шутку о себе. До 260 знаков. Адрес страницы вслух не читай, скажи, что ${now.solo ? "оставил подробности под ответом" : "прислал подробности на телефон"}. Нет ответа в справке: честно скажи, что не знаешь, и отправь к справке.
Добавь в JSON поле "help": номер страницы из квадратных скобок, по которой отвечал${pages.length ? "" : ', здесь это "napisat-nam"'}. Если гость спрашивал совсем о другом, ответь как обычно и поставь "help": null.`;
}

/** Какую тему показать под ответом. chose: что назвала модель, undefined: ничего. Чужой или выдуманный номер не берём */
export function chosen({ topics }: Aid, chose: string | null | undefined): Topic | null {
  if (chose === null) return null;
  return topics.find((t) => t.id === chose) ?? topics[0]!;
}
export const doing = (s: Show["s"]) =>
  s.mode === "game" ? (TILES.find((t) => t.game === s.game?.name)?.name ?? "Свои вопросы") : (s.story?.title ?? "");
