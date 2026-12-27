/** Игры-викторины: вопрос на экране, команды совещаются, ведущий открывает ответ и отдаёт очко. */
import { createHash } from "node:crypto";
import type { Game, GameName, Line, Media, Song } from "../shared.ts";
import { framePools } from "./frames.ts";
import { potterRounds } from "./potter.ts";
import { decks, faceCards, finals } from "./table.ts";
import { ART } from "./art.ts";
import { readable } from "./voice.ts";
import { REACTIONS } from "./reactions.ts";
import { RUBRICS, RULES, rulesNote, rulesSpeech } from "./rules.ts";
import { BROKEN, MOVIES, NO_CONTINUE, OFFICIAL, REBUS, REVIEWS } from "./questions.ts";

export type Question = {
  id: string;
  kind: string;
  topic?: string;
  /** Что за фрагмент показывает ведущий. Название, выдающее ответ, остаётся в note. */
  source?: string;
  text: string;
  /** Крупный текст, который Аркадий не читает вслух */
  big?: boolean;
  answer: string;
  /** Подводка к званию в «Кто из нас?». */
  lead?: string;
  /** Разговорная версия ситуации в «Загибай пальцы». */
  line?: string;
  note?: string;
  picture?: string;
  /** Полный кадр остаётся на сервере до раскрытия. */
  reveal?: string;
  /** Беззвучное задание актёрам до показа вариантов. */
  pose?: string;
  /** Что играет, пока думают, и что после ответа */
  ask?: Media;
  open?: Media;
  /** Реплики об исходе именно этого вопроса */
  react?: Reaction;
};
export type Reaction = { none: string; hit: string };
export type Saved = {
  name: GameName;
  list: Question[];
  i: number;
  phase: Game["phase"];
  score: [number, number];
  /** Сколько раз просили повторить правила */
  again?: number;
  /** Что Аркадий говорит об исходе вопроса */
  react?: string;
  /** В «Кто из нас?» ноль — сигнал показать на гостя. */
  count?: number;
};
type Random = () => number;

/** Имя отрывка из фильма: 11 знаков, как у остальных клипов. Ответа не выдаёт */
export const sceneId = (film: string) => createHash("sha256").update(`кино ${film}`).digest("base64url").slice(0, 11);
/** Собирает вопросы. `used`: то, что эта компания уже видела. */
export type Quiz = (name: GameName, used: string[], random: Random) => Question[];

export const TEAMS: [string, string] = ["Оливье", "Шуба"];

function shuffled<T>(list: T[], random: Random) {
  return list
    .map((x) => ({ x, at: random() }))
    .sort((a, b) => a.at - b.at)
    .map(({ x }) => x);
}

const plain = (t: string) =>
  t
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Самая повторяющаяся строка песни вместе со следующей: почти всегда это припев. */
export function chorus(lines: Line[]): [Line, Line] | null {
  const count = new Map<string, number>();
  const key = (a: Line, b: Line) => `${plain(a.text)}|${plain(b.text)}`;
  const pairs = lines.slice(1).map((b, i) => [lines[i]!, b] as [Line, Line]);
  const good = pairs.filter(
    ([a, b]) =>
      plain(a.text) !== plain(b.text) &&
      b.start - a.start < 12 &&
      [a, b].every((l) => /[а-яё]/i.test(l.text) && l.text.split(" ").length >= 3 && l.text.length < 70),
  );
  for (const [a, b] of good) count.set(key(a, b), (count.get(key(a, b)) ?? 0) + 1);
  let best: [Line, Line] | null = null;
  for (const p of good) if (!best || count.get(key(...p))! > count.get(key(...best))!) best = p;
  return best;
}

/** scene: версия отрывка из фильма, если он лежит в data/clips */
export function makeQuiz(
  songs: Song[],
  words: Map<string, Line[]>,
  scene = (_film: string): string | null => null,
): Quiz {
  const named = (s: Song) => (s.artist ? `${s.artist} — ${s.title}` : s.title);
  const media = (s: Song, at: number, mute = false): Media => ({
    clip: s.clip,
    at: Math.max(0, at),
    gain: s.gain,
    mute,
    v: s.v,
  });
  /** Узнаваемое место песни */
  const best = (s: Song) => {
    const lines = words.get(s.clip) ?? [];
    return (chorus(lines)?.[0].start ?? lines[Math.floor(lines.length / 3)]?.start ?? 41) - 1;
  };
  const about = (kind: string, list: [string, string][], big = false) =>
    list.flatMap(([title, text]): Question[] => {
      const s = songs.find((x) => x.title === title);
      return s
        ? [
            {
              id: `${kind}:${s.id}`,
              kind,
              text,
              big,
              answer: named(s),
              open: media(s, best(s)),
              react: REACTIONS[`${kind}:${title}`],
            },
          ]
        : [];
    });
  const next = songs.flatMap((s): Question[] => {
    const pair = s.words && !NO_CONTINUE.includes(s.title) && chorus(words.get(s.clip) ?? []);
    if (!pair) return [];
    const kind = "Продолжи песню";
    const line = (x: Line) => x.text.replace(/ [-–] /g, " — ").replace(/[\s,.:;–—-]+$/, "");
    const text = `${line(pair[0]).replace(/^./, (c) => c.toUpperCase())}…`.replace(/([!?])…$/, "$1..");
    const at = pair[0].start + s.shift - 0.7;
    return [
      { id: `${kind}:${s.id}`, kind, text, big: true, answer: line(pair[1]), note: named(s), open: media(s, at) },
    ];
  });
  const silent = songs.flatMap((s): Question[] => {
    if (s.still) return [];
    const kind = "Немой клип";
    const lines = words.get(s.clip) ?? [];
    const at = lines[Math.floor(lines.length * 0.4)]?.start ?? 60;
    return [
      {
        id: `${kind}:${s.id}`,
        kind,
        text: "Что это за песня?",
        big: true,
        answer: named(s),
        ask: media(s, at, true),
        open: media(s, best(s)),
      },
    ];
  });
  const riddles = (kind: string, list: [string, string, string][]) =>
    list.map(([answer, text, note]): Question => ({
      id: `${kind}:${answer}`,
      kind,
      text,
      answer,
      note,
      react: REACTIONS[`${kind}:${answer}`],
    }));

  const battle = [
    about("Песня языком чиновника", OFFICIAL),
    next,
    about("Ребус", REBUS, true),
    silent,
    about("Переводчик сломался", BROKEN),
  ];
  const reviews = riddles("Угадайте покупку", REVIEWS);
  const movies = riddles("Угадайте фильм", MOVIES).map((q): Question => {
    const v = scene(q.answer);
    return v ? { ...q, open: { clip: sceneId(q.answer), at: 0, gain: 1, mute: false, v } } : q;
  });
  const art = ART.map(({ file, text, answer, note }): Question => {
    return {
      id: `art:${file}`,
      kind: "Странная живопись",
      text,
      answer,
      note,
      picture: file,
      react: REACTIONS[`art:${file}`],
    };
  });

  return (name, used, random) => {
    /** Когда вопрос здесь звучал: чем больше, тем позже. -1: ещё не звучал */
    const seen = new Map(used.map((id, i) => [id, i]));
    const at = (q: Question) => seen.get(q.id) ?? -1;
    const take = (list: Question[], n: number, skip = new Set<string>()) => {
      const mixed = shuffled(
        list.filter((q) => !skip.has(q.answer) && !skip.has(q.note ?? "")),
        random,
      );
      // Сначала новые, а кончились: самые давние
      return mixed.sort((a, b) => at(a) - at(b)).slice(0, n);
    };
    if (name === "who") return take(decks.who, 8);
    if (name === "faces") return shuffled(faceCards(random), random);
    if (name === "potter")
      return potterRounds.flatMap((pools) =>
        shuffled(
          pools.flatMap((pool) => take(pool, 1)),
          random,
        ),
      );
    if (name === "frame") {
      const { movies, cartoons, other } = framePools;
      return shuffled([...take(movies, 3), ...take(cartoons, 3), ...take(other, 4)], random);
    }
    if (name === "world" || name === "percent" || name === "fib" || name === "fingers") return take(decks[name], 10);
    if (Object.hasOwn(decks, name)) return shuffled(decks[name as keyof typeof decks], random);
    if (name !== "battle") return take(name === "reviews" ? reviews : name === "art" ? art : movies, 8);
    // Из каждого вида по два вопроса, одна песня не встречается дважды
    const out: Question[] = [];
    for (let round = 0; round < 2; round++)
      for (const kind of battle) {
        const [q] = take(kind, 1, new Set(out.flatMap((x) => [x.answer, x.note ?? "-"])));
        if (q && !out.includes(q)) out.push(q);
      }
    // Рубрики идут подряд: у каждой своя заставка
    const kinds = [...new Set(out.map((q) => q.kind))];
    return kinds.flatMap((k) => out.filter((q) => q.kind === k));
  };
}

/** То, что можно показать. Ответ до раскрытия никуда не отправляем. */
export function viewGame(g: Saved): Game {
  const q = g.list[g.i]!;
  const final = finals[g.name];
  const pose = g.phase === "pose";
  const finish = g.phase === "end" && final;
  const open = g.phase === "answer" || g.phase === "react";
  const picture = open ? q.reveal : null;
  const rules =
    g.phase === "rules" ? RULES[g.name] : g.phase === "title" ? { ...RUBRICS[q.kind]!, title: q.kind } : null;
  return {
    name: g.name,
    ...(g.phase === "ask" && q.source ? { source: q.source } : {}),
    ...(!rules && g.phase !== "end" && q.topic ? { topic: q.topic } : {}),
    ...(g.count !== undefined ? { cue: g.count ? String(g.count) : COUNTDOWN[0] } : {}),
    ...(final
      ? {
          casual: true,
          nextLabel: pose ? "Я актёр" : g.name === "faces" && g.phase === "ask" ? "Показать ответ" : "Дальше",
        }
      : {}),
    kind:
      rules?.title ??
      (pose ? "Кто в кадре?" : g.name === "faces" && g.phase === "ask" ? "Мотор! Что играет актёр?" : q.kind),
    text:
      finish ||
      rules?.text ||
      (pose
        ? "Актёр, возьмите телефон и нажмите «Я актёр». Остальные, не подглядывайте!"
        : open && q.lead
          ? q.lead
          : q.text),
    big: !rules && !!q.big,
    answer: open ? q.answer : null,
    note:
      finish && g.name === "fingers"
        ? "Звание получает тот, кто загнул больше всех пальцев"
        : g.phase === "title"
          ? null
          : rules
            ? rulesNote(g.again ?? 0)
            : g.phase === "react"
              ? readable(g.react ?? "")
              : open
                ? (q.note ?? null)
                : null,
    again: g.phase === "rules" && !!g.again,
    step: g.i,
    total: g.list.length,
    phase: g.phase,
    score: g.score,
    teams: TEAMS,
    media: (g.phase === "end" || rules ? null : open ? q.open : q.ask) ?? null,
    picture: g.phase === "end" || rules ? null : (picture ?? q.picture ?? null),
    soon: (g.phase !== "end" && g.list[g.phase === "rules" ? 0 : g.i + 1]?.picture) || null,
  };
}

// Номера нужны для голосования, а вслух отделяем варианты паузами.
// Убираем только метки в начале строк, не числа в самих ответах.
const unnumber = (line: string) => line.replace(/^[123]\. /, "");
function choices(q: Question) {
  const lines = q.text.split("\n");
  if (q.source) lines[0] = q.source + ". " + lines[0];
  return lines.map((line) => unnumber(line).replace(/([^.!?…])$/, "$1.")).join(" ");
}

/** Правила вида уже прозвучали на заставке, здесь только сам вопрос. */
function announce(q: Question, first: boolean): string {
  if (q.kind === "Ребус") return first ? "Что это за песня?" : "И ещё один. Какая песня спряталась здесь?";
  if (q.kind === "Немой клип") return first ? "Смотрим внимательно. Узнали?" : "А этот клип узнаёте?";
  return q.text.includes("\n2. ") ? choices(q) : q.text;
}

/** Новая рубрика открывается заставкой с правилами, остальные вопросы идут сразу. */
export const opening = (g: Pick<Saved, "list" | "name">, i: number): "title" | "ask" | "pose" =>
  g.name === "faces" ? "pose" : RUBRICS[g.list[i]!.kind] && g.list[i - 1]?.kind !== g.list[i]!.kind ? "title" : "ask";

/** Запас на случай, если реплики к вопросу нет: песни эфира и вопросы от своих. */
const NONE = [
  (a: string) => `Мимо! Никто не узнал, а это ${a}. Ничего, вопрос был вредный.`,
  (a: string) => `${a}! Вот и весь секрет. А лица у вас сейчас, хоть фотографируй!`,
  (a: string) => `Правильно было: ${a}. Очков не дам, зато переглядывались вы душевно.`,
  (a: string) => `Мимо все, и как дружно! Это ${a}. Через год спрошу ещё раз, готовьтесь.`,
  (a: string) => `Тишина. Я чуть сам не крикнул, что это ${a}. Еле удержался!`,
];
const HIT = [
  (a: string) => `${a}, точно! Ничего себе скорость, я моргнуть не успел.`,
  (a: string) => `Да, ${a}! Признавайтесь: знали или подсмотрели?`,
  (a: string) => `Есть! ${a}. Вот за это и держим вас в команде!`,
  (a: string) => `${a}, засчитано! Соперники делают вид, что тоже знали.`,
  (a: string) => `Верно, это ${a}! Хлопаю одной рукой, во второй мандарин.`,
];
/** У каждой песни своя пара запасных реплик, иначе все битвы вечера звучат одинаково */
const own = (id: string) => [...id].reduce((sum, c) => sum + c.charCodeAt(0), 0);
/** Реплика об исходе: team = -1, если не угадал никто, 2, если угадали обе команды. */
export function reaction(g: Saved, team: 0 | 1 | -1 | 2): string {
  const q = g.list[g.i]!;
  if (g.name in decks) {
    if (team === -1) return "Счёт остаётся прежним.";
    if (team === 2) return "По очку обеим командам!";
    return `Очко команде «${TEAMS[team]}»!`;
  }
  const answer = (q.kind === "Продолжи песню" ? q.note! : q.answer).replace(/[.!?]+$/, "");
  const text =
    q.react?.[team < 0 ? "none" : "hit"] ?? (team < 0 ? NONE : HIT)[(own(q.id) + g.i) % NONE.length]!(answer);
  if (team === 2) return `Угадали все! По очку обеим командам. ${text}`;
  return team === -1 ? text : `Очко команде «${TEAMS[team]}»! ${text}`;
}

export const COUNTDOWN = ["Показывайте!", "Один!", "Два!", "Три!"];

/** Что Аркадий читает вслух на этом шаге. Музыкальные ответы не читает: за него звучит песня. */
export function speech(g: Saved, i = g.i, phase = g.phase): string | null {
  const q = g.list[i];
  if (!q) return null;
  if (phase === "end" && g.name === "fingers")
    return "Покажите обе руки! У кого больше всего загнутых пальцев? Перед нами человек, который умеет жить! Если вас несколько, обнимайтесь!";
  if (phase === "end") return finals[g.name] ?? verdict(g);
  if (phase === "pose")
    return i
      ? "Следующая проба! Кто готов сыграть? Берите пульт!"
      : "Тишина на площадке! Первый актёр, ваша роль на телефоне.";
  if (phase === "ask" && g.name === "faces")
    return [
      "Камера! Мотор! Господа зрители, что сейчас происходит?",
      "Крупный план! Следим за бровями. Есть версии?",
      "Мотор! Актёр работает без дублёра. Что он играет?",
      "Внимание на лицо! Какая из трёх историй перед нами?",
      "Снимаем! Руки оставьте на столе, пусть глаза говорят.",
      "Финальная сцена! Зал, ваш последний шанс угадать!",
    ][i]!;
  if (phase === "answer" && g.name === "faces") return `${q.pose}! ${q.note ?? "Снято! Аплодисменты!"}`;
  if (phase === "ask" && q.line) return q.line;
  if (g.name === "who" && phase === "ask" && i === g.i && g.count !== undefined) return COUNTDOWN[g.count]!;
  if (phase === "answer" && q.lead) return `${q.lead} «${q.answer}»!`;
  if (phase === "ask" && g.name === "minority") return q.text + ". Три, два, один!";
  if (phase === "ask" && g.name === "percent") return q.text + " Первыми отвечают " + TEAMS[i % 2] + ".";
  if (phase === "rules") return rulesSpeech(g.name, g.again ?? 0);
  if (phase === "answer") {
    const answer = q.text.includes("\n2. ") ? unnumber(q.answer) : q.answer;
    return q.open && RUBRICS[q.kind] ? null : `${answer.replace(/[.!?]+$/, "")}. ${q.note ?? ""}`.trim();
  }
  if (phase === "react") return g.react ?? null;
  if (phase === "title") return RUBRICS[q.kind]?.say ?? null;
  return announce(q, g.list[i - 1]?.kind !== q.kind);
}

const PRAISE = [
  "Судья не подсуживал. Мандарины просто так лежат!",
  "Проигравшие режут торт. Победители показывают, где резать!",
  "Требуете реванша? Я уже тасую вопросы!",
];
export function verdict(g: Saved): string {
  const [a, b] = g.score;
  const end = PRAISE[(a + b) % PRAISE.length]!;
  if (a === b) return `Ничья! Спорили, кричали, а всё поровну. Требуете реванша? Я уже тасую вопросы!`;
  return `Победила команда «${TEAMS[a > b ? 0 : 1]}»! ${end}`;
}
