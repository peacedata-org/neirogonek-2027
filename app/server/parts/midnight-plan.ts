/** Полночь по секундам. Один и тот же расчёт на сервере и на телевизоре: кто знает время, тот знает, что на экране. */

export const COUNTRIES = { ru: "Россия", by: "Беларусь", kz: "Казахстан", ua: "Украина" } as const;
export type Country = keyof typeof COUNTRIES;
export const lands = Object.keys(COUNTRIES) as Country[];
/** show: Аркадий, обращение президента и куранты. bells: Аркадий и наши часы. tv: эфир молчит, смотрим обычный канал */
export type Choice = "show" | "bells" | "tv";
export const CHOICES: Choice[] = ["bells", "show", "tv"];
/** Пока никто не выбрал: подходит любой стране и не нужна запись. Почему так, написано в docs/midnight.md */
export const DEFAULT: Choice = "bells";
export const NAMES: Record<Choice, string> = {
  bells: "Аркадий и куранты",
  show: "Президент и куранты",
  tv: "Тишина: смотрим ТВ",
};

/** Готовая запись, `tools/midnight/ready.ts` кладёт её описание в data/midnight */
export type Rec = {
  /** Имя клипа, 11 знаков. Отпечаток содержимого: новая запись всегда по новому адресу */
  id: string;
  /** Какой год встречаем: прошлогодняя запись в эфир не попадёт */
  year: number;
  size: number;
  /** На какой секунде записи наступает 00:00:00 */
  mark: number;
  /** Где заканчиваем показ */
  end: number;
  gain: number;
  source: string;
  /** Только для репетиций */
  test?: boolean;
};
/** Реплика: голос может быть не готов, тогда остаются субтитры */
export type Said = { text: string; voice: string | null; seconds: number };
export type Eve = {
  choice: Choice;
  country?: Country;
  confirmed?: boolean;
  announcement?: { from: number; said: Said };
  canSkip?: boolean;
  skippedAt?: number;
  reminder?: "choose" | "missing";
  /** Выбрали сами или стоит по умолчанию */
  picked: boolean;
  /** Момент полуночи, миллисекунды по серверу */
  at: number;
  rec: Rec | null;
  speech: Said[];
  cheer: Said;
  drill: boolean;
  /** Из этой полуночи вышли */
  off: boolean;
};

const MINUTE = 60_000;
/** За сколько до полуночи эфир замолкает сам, если выбран обычный канал */
export const HUSH = 6 * MINUTE;
/** За сколько до полуночи телевизор получает запись и слова */
export const HORIZON = 4 * 60 * MINUTE;
/** Наши часы на экране перед полуночью, секунд */
const DIAL = 60;
/** Пауза между репликами и вокруг речи */
const GAP = 0.9;
const LEAD = 3;
/** Двенадцать ударов наших часов: первый ровно в полночь */
export const STROKE = 3;
export const STROKES = Array.from({ length: 12 }, (_, i) => i * STROKE);

/** Ближайшая полночь Нового года по часам телевизора. Первый час января ещё относится к прошедшей. */
export function newYear(now: number, zone: number) {
  const year = new Date(now + zone * MINUTE).getUTCFullYear();
  const at = (y: number) => Date.UTC(y, 0, 1) - zone * MINUTE;
  return now - at(year) < 60 * MINUTE ? at(year) : at(year + 1);
}
export const yearOf = (at: number, zone: number) => new Date(at + zone * MINUTE).getUTCFullYear();

/** Телевизор говорит свой пояс и свои часы. Пояс часто забыт, а время подведено руками: тогда верим времени на экране.
 *  Часы врут на минуты: это уже наша забота, пояс не трогаем. */
export function trueZone(zone: number, tvClock: number, now: number) {
  const off = (tvClock - now) / MINUTE;
  const hours = Math.round(off / 60) * 60;
  const fixed = zone + hours;
  return hours && Math.abs(off - hours) <= 5 && fixed >= -12 * 60 && fixed <= 14 * 60 ? fixed : zone;
}

export type Scene = "" | "host" | "film" | "clock" | "party";
export type Plan = {
  announcement?: Eve["announcement"];
  from: number;
  /** Начало записи, null: идут наши часы */
  film: number | null;
  clock: number;
  party: number;
  to: number;
  /** Когда звучит каждая реплика */
  lines: { from: number; said: Said }[];
};

/** Раскладывает полночь от конца к началу: всё отсчитывается от 00:00:00. broken: запись на телевизоре не открылась */
export function plan(e: Eve, broken = false): Plan | null {
  if (e.off || e.choice === "tv") return null;
  const wanted = e.choice === "show" ? e.rec : null;
  const rec = broken ? null : wanted;
  const next = wanted ? e.at - wanted.mark * 1000 : e.at - DIAL * 1000;
  let t = next - 1000 * (LEAD + e.speech.reduce((sum, x) => sum + x.seconds + GAP, 0));
  const from = t;
  t += LEAD * 1000;
  const lines = e.speech.map((said) => {
    const line = { from: t, said };
    t += (said.seconds + GAP) * 1000;
    return line;
  });
  const party = e.skippedAt ?? (rec ? next + rec.end * 1000 : e.at + (STROKES[11]! + STROKE) * 1000);
  lines.push({ from: party + 1200, said: e.cheer });
  if (e.announcement) lines.unshift(e.announcement);
  return {
    announcement: e.announcement,
    from,
    film: rec ? next : null,
    clock: next,
    party,
    to: party + (e.cheer.seconds + 6) * 1000,
    lines,
  };
}
export function sceneAt(p: Plan | null, now: number): Scene {
  if (!p) return "";
  const a = p.announcement;
  if (a && now >= a.from - 1500 && now < a.from + a.said.seconds * 1000 + 500) return "host";
  if (now < p.from || now >= p.to) return "";
  if (now < p.clock) return "host";
  if (now >= p.party) return "party";
  return p.film === null ? "clock" : "film";
}

/** Когда эфир уступает место полуночи */
const startOf = (e: Eve) => (e.choice === "tv" ? e.at - HUSH : plan(e)!.from);
/** О полуночи вот-вот предупредят, уже предупредили, или она идёт: другим плашкам на экране не место */
export const eveNear = (e: Eve, now: number) => !e.off && now > startOf(e) - 11 * MINUTE && now < (plan(e)?.to ?? e.at);
const presidentOf = { ru: "России", by: "Беларуси", kz: "Казахстана", ua: "Украины" };
export const unavailable = (country: Country) => `Обращения президента ${presidentOf[country]} в нашем эфире не будет.`;
export function noAddress(e: Eve) {
  return !!e.country && e.country !== "ru" && !e.drill && !e.off && (!e.picked || e.choice === "show");
}
export const announcement = (country: Country) =>
  `Друзья, через полчаса Новый год! К сожалению, президент ${presidentOf[country]} в нашу студию сегодня не заглянет. Видимо, выбрал канал покрупнее. Я не обижаюсь! Если хотите послушать его поздравление, переключайтесь на телевидение, а потом бегом обратно! Ну а кто остаётся — того поздравлю лично я, Аркадий Мандаринов!`;

export function reminder(e: Eve, now: number): Eve["reminder"] {
  if (e.drill || e.off || e.at <= now || (e.picked && e.choice !== "show")) return;
  const left = (e.at - now) / MINUTE;
  if (left > 30) return;
  if (noAddress(e) || (e.choice === "show" && !e.rec && left <= 15)) return "missing";
  if (e.confirmed === false) return "choose";
}
export function alertText(e: Eve, kind: NonNullable<Eve["reminder"]>) {
  if (noAddress(e))
    return `${unavailable(e.country!)} Посмотрите его по ТВ и возвращайтесь! Здесь вас поздравит Аркадий.`;
  const name = COUNTRIES[e.country ?? "ru"];
  return kind === "choose"
    ? `В полночь · ${name}. Проверьте страну и выберите, что смотреть.`
    : `${name}: записи обращения пока нет. Хотите услышать президента — включите местный телеканал. У нас будут Аркадий и куранты.`;
}
/** Предупреждаем заранее, чтобы ничего не оборвать на полуслове */
export function warning(e: Eve, now: number, busy: boolean): string {
  if (e.off || now >= e.at) return "";
  const left = (startOf(e) - now) / MINUTE;
  const near = [10, 3].find((x) => left <= x && left > x - 0.25);
  if (!near) return "";
  const when = near === 10 ? "Через 10 минут" : "Через 3 минуты";
  if (e.choice === "tv") return `${when} эфир замолчит: можно включать обычный канал`;
  const what = e.choice === "show" && e.rec ? "Аркадий, обращение президента и куранты" : "Аркадий и куранты";
  const after = busy ? ". Игру сохраним, продолжите с того же места" : "";
  return `${when}: ${what}${after}`;
}

/** Последняя реплика речи своя у каждого варианта */
export const SPEECH = [
  "Друзья, весь вечер я шутил. А сейчас минутку без шуток.",
  "Вы накрыли стол, зажгли огни, нашли время побыть рядом. Из таких вечеров и складывается счастье, просто мы не всегда замечаем его сразу.",
  "Если кто-то из ваших близких сегодня далеко, позвоните ему. А если вы встречаете праздник вдвоём со мной, знайте: я очень рад такой компании.",
  "Пусть в новом году у вас будет больше поводов обняться, больше спокойных утр и добрых новостей. И пусть сбудется то, о чём вы пока никому не говорите. Спасибо, что пустили меня в свой дом.",
];
export const BEFORE = {
  show: "Сейчас обращение президента, а за ним куранты. Наполните бокалы.",
  bells: "До Нового года одна минута. Наполните бокалы: сейчас пробьют часы.",
};
export const CHEER =
  "Ура! С Новым годом, дорогие мои! С новым счастьем! Обнимайте всех, до кого дотянетесь. А теперь музыка: праздник только начинается!";
export const EVE_LINES = [
  ...SPEECH,
  BEFORE.show,
  BEFORE.bells,
  CHEER,
  ...lands.filter((c) => c !== "ru").map(announcement),
];
