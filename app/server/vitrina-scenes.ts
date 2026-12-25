/** Номера витрины: что показать, что сказать и в каком порядке. Ни сети, ни диска: всё приходит готовым.
 *  Осторожно, спойлеры: здесь собираются ответы. */
import { type Frame, type Scene, THINK } from "../vitrina.ts";
import { ART } from "./art.ts";
import { STORIES } from "./parts/news-texts.ts";
import { MOVIES, OFFICIAL, REBUS, REVIEWS } from "./questions.ts";

export type Track = { id: string; artist: string; title: string; adult: boolean };
type Picked = { id: string; artist?: string; title?: string; videos?: { id: string }[] };
export type Playlist = {
  state: { votes: Record<string, string>; alt: Record<string, number>; own?: Picked[] };
};

/** Песни эфира из файлов отбора. Тот же отбор, что в songs.ts, но без него: он дописывает data и чинит клипы */
export function tracks(
  page: string,
  { state }: Playlist,
  tags: Record<string, { adult?: boolean }>,
  has: (clip: string) => boolean,
): Track[] {
  const all = JSON.parse(page.split("const SONGS=")[1]!.split(";\n")[0]!) as Picked[];
  return [...all, ...(state.own ?? [])].flatMap(({ id, artist = "", title, videos }) => {
    const vote = state.votes[id];
    if ((vote !== "must" && vote !== "yes") || !videos?.length) return [];
    if (!has(videos[(state.alt[id] ?? 0) % videos.length]!.id)) return [];
    return [{ id, artist, title: title || id, adult: !!tags[id]?.adult }];
  });
}

type Kind = "art" | "rebus" | "official" | "reviews" | "movies";
/** key: по нему помним показанное. song: ответ это песня, шутку к ней берём из TAILS */
type Riddle = { key: string; text: string; answer: string; note?: string; picture?: string; song?: Track };
type Letter = { key: string; text: string; speak: string; song: Track };
type Story = { key: string; tag: string; title: string; text: string; note: string };
export type Pools = Record<Kind, Riddle[]> & { letter: Letter[]; news: Story[] };

/** Табак и прочее на площадку не несём */
const RISKY = /курит|опиум/i;
/** По закону об иноагентах упоминания этих артистов в открытом эфире нужно помечать. На стриме их просто нет */
export const MARKED =
  /Би-2|Земфир|Монеточк|Little Big|Литтл Биг|Машин[аеуы] времени|Макаревич|Аквариум|Гребенщиков|Каста(?![а-яё])|Noize MC|Oxxxymiron|Моргенштерн/;
/** Письмо обещает, что песня заиграет, или говорит про пульт. Здоровье и суды тоже мимо */
const PROMISES =
  /пульт|сейчас|сегодня|теперь|звуч|включ|слуша|в эфире|переда|пока |ставлю|играет|громк|высыла|на экране|пациент|поликлиник|адвокат/i;
export const LETTER = "Письма в редакцию";

/** letter: письмо вместе с названием рубрики, так оно и озвучено */
export function makePools(all: Track[], letter: (song: string) => string | null): Pools {
  const songs = all.filter((s) => !s.adult && !RISKY.test(s.title) && !MARKED.test(s.artist));
  const about = (kind: Kind, list: [string, string][]) =>
    list.flatMap(([title, text]): Riddle[] => {
      const song = songs.find((s) => s.title === title);
      return song ? [{ key: `${kind}:${title}`, text, answer: named(song), song }] : [];
    });
  const riddles = (kind: Kind, list: [string, string, string][]) =>
    list.map(([answer, text, note]): Riddle => ({ key: `${kind}:${answer}`, text, answer, note }));
  return {
    art: ART.map(({ file, ...rest }) => ({ key: `art:${rest.answer}`, picture: file, ...rest })),
    rebus: about("rebus", REBUS),
    official: about("official", OFFICIAL),
    reviews: riddles("reviews", REVIEWS),
    movies: riddles("movies", MOVIES),
    letter: songs.flatMap((song) => {
      const speak = letter(song.id);
      if (!speak || RISKY.test(speak) || MARKED.test(speak) || PROMISES.test(speak)) return [];
      return [{ key: `letter:${song.id}`, text: speak.replace(`${LETTER}. `, ""), speak, song }];
    }),
    news: STORIES.map(([tag, title, text, note]) => ({ key: `news:${title}`, tag, title, text, note })),
  };
}
const named = (s: Track) => (s.artist ? `${s.artist} — ${s.title}` : s.title);

/** Рубрика видна и тем, кто зашёл посреди вопроса, поэтому сама говорит, что делать */
const RUBRIC: Record<Kind, { name: string; text: string; intros: string[] }> = {
  art: {
    name: "Странная живопись",
    text: "На картине кое-что спрятано. Пишите ответ в чат",
    intros: [
      "Странная живопись. Нейросеть рисовала, я отговаривал. Смотрите на картину и пишите ответ в чат.",
      "Странная живопись. На картине кое-что спрятано. <short pause> Не мой портрет, его не взяли. Ответ пишите в чат.",
      "Открываем галерею. Вход бесплатный, экскурсовод бесценный. Разгадайте картину и напишите ответ в чат.",
      "Странная живопись. Я смотрел на неё час. <short pause> Она моргнула первой. Ваши версии пишите в чат.",
    ],
  },
  rebus: {
    name: "Ребус: угадайте песню",
    text: "Название песни спрятано в картинках. Пишите ответ в чат",
    intros: [
      "Ребус. Название песни спряталось в картинках. Смотрите на них, а не на меня. <short pause> Понимаю, это трудно. Ответ пишите в чат.",
      "Ребус. Песню записали картинками: буквы в нашей редакции закончились. Название пишите в чат.",
      "Ребус. Разгадайте песню по картинкам и напишите в чат. Петь её не обязательно. Мне вот прямо запретили.",
    ],
  },
  official: {
    name: "Песня языком чиновника",
    text: "Песню пересказали отчётом. Что за песня? Пишите в чат",
    intros: [
      "Песня языком чиновника. Её пересказал человек, который всю жизнь писал отчёты. Название пишите в чат.",
      "Песня языком чиновника. Чувства вычеркнуты, печать поставлена. <short pause> Печать моя, из картошки. Что за песня, пишите в чат.",
      "Песня языком чиновника. Читаю с выражением, хотя выражение не согласовали. Узнали песню? Пишите в чат.",
    ],
  },
  reviews: {
    name: "Угадайте покупку",
    text: "Слушаем странный отзыв. Что человек купил? Пишите в чат",
    intros: [
      "Угадайте покупку. Я читаю отзыв, вы пишете в чат, что человек купил. На меня тоже есть отзыв. <short pause> Мамин.",
      "Угадайте покупку. Отзыв странный, вещь обычная. У меня в карьере наоборот. Ответ пишите в чат.",
      "Угадайте покупку по отзыву и напишите ответ в чат. Меня не предлагайте: я бесценный. <short pause> Так сказали в кассе.",
    ],
  },
  movies: {
    name: "Угадайте фильм",
    text: "О фильме рассказывает вещь, которая всё видела. Пишите ответ в чат",
    intros: [
      "Угадайте фильм. О нём рассказывает вещь, которая всё видела. Название пишите в чат.",
      "Кино наоборот: говорит реквизит, молчат артисты. Я на такое не согласился бы. Угадайте фильм и напишите в чат.",
      "Угадайте фильм по рассказу одной вещи. Меня тоже звали в кино. <short pause> Подержать дверь. Ответ пишите в чат.",
    ],
  },
};
const NEWS = {
  text: "Главное к этому часу. По версии ведущего",
  intros: [
    "Новости Нулевого канала. Самую главную вы уже видите: я в кадре.",
    "Прерываемся на новости. Листы передо мной настоящие. Местами на них даже есть текст.",
    "Новости. Редакция работала не покладая рук. Редакция это я.",
    "Срочные новости. Срочные они потому, что я боюсь забыть.",
  ],
};
/** Что говорим после названия песни. Сами песни на стриме не звучат. Угадал ли кто-то, мы не знаем и не спрашиваем */
export const TAILS = [
  "Целиком песня идёт у нас в «Нейрогоньке». Здесь у меня только голос, зато какой.",
  "Целиком она у нас в «Нейрогоньке». Я бы напел, но берегу соседей.",
  "Саму песню ищите в «Нейрогоньке». Меня ищите там же, я рядом с ёлкой.",
  "Песня ждёт в «Нейрогоньке», от первой ноты до последней. Я подпеваю на последней.",
  "Послушать можно в «Нейрогоньке». Там её поют артисты, поэтому выходит хорошо.",
  "В «Нейрогоньке» она звучит полностью. Мою версию оттуда вырезали. Говорят, по техническим причинам.",
  "Полностью идёт в «Нейрогоньке». Под неё мои усы сами держат ритм.",
  "Она есть у нас в «Нейрогоньке». Я просил поставить рядом мой портрет. Поставили лицом к стене.",
  "Целиком включаем её в «Нейрогоньке». Танцевать можно в тапочках, я под столом всегда так.",
  "За самой песней приходите в «Нейрогонёк». Ведущий прилагается, обмену не подлежит.",
  "В «Нейрогоньке» эта песня поёт сама. От меня требуется не мешать, и это моя лучшая роль.",
  "Вся песня в «Нейрогоньке». Я репетировал её перед зеркалом. Зеркало вышло подышать.",
];
/** Адреса здесь нет нарочно: на TikTok его ни писать, ни говорить нельзя */
export const PROMOS: [title: string, text: string][] = [
  [
    "Бесплатный новогодний телеканал",
    "«Нейрогонёк» это бесплатный новогодний телеканал. Веду его я, поэтому платить пробовали мне. Мандаринами. Ищите «Нейрогонёк».",
  ],
  [
    "Телефон становится пультом",
    "Откройте «Нейрогонёк» на телевизоре, и телефон станет пультом. Настоящий пульт пусть отдыхает под диваном, он там с лета. Ищите «Нейрогонёк».",
  ],
  [
    "Эфир 31 декабря",
    "Тридцать первого декабря я веду новогодний эфир. Готовился целый день: вчера, с обеда. Ищите «Нейрогонёк», это бесплатно.",
  ],
  [
    "Песни, игры и ведущий с усами",
    "В «Нейрогоньке» песни, игры, новости и я. Самое ценное назвал последним. Открывается на телевизоре, денег не просит. Ищите «Нейрогонёк».",
  ],
  [
    "Играйте всей компанией",
    "Такие же загадки есть в «Нейрогоньке», только на большом экране и для всей компании. Очки считаю лично, на калькулятор денег не выделили. Ищите «Нейрогонёк».",
  ],
  [
    "Праздник прямо в телевизоре",
    "Новогодний стол есть, телевизор есть, не хватает ведущего. <short pause> Я свободен. Все эти годы. Ищите «Нейрогонёк» и открывайте на телевизоре.",
  ],
  [
    "Новый год с «Нейрогоньком»",
    "Встречайте Новый год с нами. Эфир тридцать первого декабря, вход бесплатный, ёлка нарисованная, моё самолюбие настоящее. Ищите «Нейрогонёк».",
  ],
  [
    "Ничего покупать не нужно",
    "Для «Нейрогонька» нужны телевизор и телефон. Телевизор показывает меня, телефон работает пультом. Выключить меня тоже можно, но я обижусь. Ищите «Нейрогонёк».",
  ],
];

/** Номера идут по кругу. Между картинами не меньше двух других, между приглашениями четыре-пять */
export const ORDER: (keyof Pools | "promo")[] = [
  "art",
  "letter",
  "rebus",
  "movies",
  "promo",
  "art",
  "official",
  "news",
  "art",
  "reviews",
  "promo",
];

/** Показанное лежит от давнего к недавнему */
export type Memory = { turn: number; seen: string[] };
/** Кадр до озвучки. speak: слова вместе с метками для голоса */
type Sketch = Omit<Frame, "voice" | "say" | "hold"> & { speak?: string };
export type Draft = { id: string; frames: Sketch[] };

/** Одна песня бывает и ребусом, и отчётом, и письмом: рядом они выдали бы друг друга */
const about = (key: string) =>
  key
    .slice(key.indexOf(":") + 1)
    .split(" — ")
    .at(-1)!;
const LATELY = 60; // это номеров пятнадцать

/** Новое в случайном порядке, а кончилось: самое давнее */
function take<T extends { key: string }>(pool: T[], seen: string[], random: () => number): T {
  const age = new Map(seen.map((key, i) => [key, i]));
  const lately = new Set(seen.slice(-LATELY).map(about));
  const fresh = pool.filter((x) => !age.has(x.key));
  const calm = fresh.filter((x) => !lately.has(about(x.key)));
  const from = calm.length ? calm : fresh;
  const found = from.length
    ? from[Math.floor(random() * from.length)]!
    : pool.reduce((a, b) => (age.get(b.key)! < age.get(a.key)! ? b : a));
  if (age.has(found.key)) seen.splice(age.get(found.key)!, 1);
  seen.push(found.key);
  return found;
}

/** Следующий номер и память, какой она станет, когда его покажут */
export function plan(pools: Pools, memory: Memory, random: () => number): { draft: Draft; memory: Memory } {
  const seen = [...memory.seen];
  const line = (name: string, list: string[]) =>
    take(
      list.map((text) => ({ key: `${name}:${text}`, text })),
      seen,
      random,
    ).text;
  // Нет песен или писем: рубрику пропускаем, картины и приглашения есть всегда
  let { turn } = memory;
  let kind = ORDER[turn % ORDER.length]!;
  while (kind !== "promo" && pools[kind].length < 2) kind = ORDER[++turn % ORDER.length]!;
  const frames: Sketch[] = [];

  if (kind === "promo") {
    const promo = take(
      PROMOS.map(([title, text]) => ({ key: `promo:${title}`, title, text })),
      seen,
      random,
    );
    const { title, text } = promo;
    frames.push({ look: "promo", rubric: "Нейрогонёк", title, text: unmarked(text), speak: text });
  } else if (kind === "letter") {
    const { text, speak, song } = take(pools.letter, seen, random);
    const words = line("tail", TAILS);
    frames.push({ look: "card", rubric: LETTER, text, speak });
    frames.push({ look: "card", rubric: LETTER, title: named(song), text: words, speak: `${spoken(song)}. ${words}` });
  } else if (kind === "news") {
    const { tag, title, text, note } = take(pools.news, seen, random);
    frames.push({ look: "title", rubric: "Новости", text: NEWS.text, speak: line("news-intro", NEWS.intros) });
    const rubric = `Новости: ${tag.toLowerCase()}`;
    frames.push({ look: "card", rubric, title, text: `${text}\n${note}`, speak: `${title}. ${text}` });
  } else {
    const { name: rubric, text: rules, intros } = RUBRIC[kind];
    frames.push({ look: "title", rubric, text: rules, speak: line(`${kind}-intro`, intros) });
    for (const first of [true, false]) {
      const { text, answer, picture, song, note } = take(pools[kind], seen, random);
      const words = note ?? line("tail", TAILS);
      // У обычных ответов слова те же, что в играх: они уже озвучены
      const name = song ? spoken(song) : bare(answer);
      const shown = { rubric, text, ...(kind === "rebus" && { big: true }), ...(picture && { picture }) };
      const rebus = first ? "Что это за песня?" : "И ещё один. Какая песня спряталась здесь?";
      frames.push({ look: "ask", ...shown, speak: kind === "rebus" ? rebus : text });
      frames.push({ look: "count", ...shown });
      const speak = `${name}. ${words}`;
      frames.push({ look: "answer", rubric, title: answer, text: words, ...(picture && { picture }), speak });
    }
  }
  return { draft: { id: `${turn}`, frames }, memory: { turn: turn + 1, seen } };
}
const bare = (text: string) => text.replace(/[.!?]+$/, "");
const spoken = (s: Track) => `${s.artist ? `${s.artist}, ` : ""}«${bare(s.title)}»`;
const unmarked = (text: string) => text.replace(/<[^<>]*> ?/g, "");

/** Пауза после голоса: успеть дочитать и улыбнуться */
const PAUSE = { title: 0.8, card: 3, ask: 0.5, count: 0, answer: 3, promo: 2.5 } as const;
const READ = 14; // знаков в секунду
const SHORTEST = 4;
const letters = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** Готовый номер. heard: запись и сколько секунд она звучит, null: голоса нет, держим кадр по длине текста */
export function finish(
  { id, frames }: Draft,
  heard: (speak: string) => { name: string; seconds: number } | null,
  readable: (speak: string) => string,
): Scene {
  return {
    id,
    frames: frames.map(({ speak, ...frame }): Frame => {
      if (frame.look === "count") return { ...frame, voice: null, hold: THINK };
      const { rubric, title = "", text = "" } = frame;
      const voice = speak ? heard(speak) : null;
      const reading = Math.max(SHORTEST, `${title} ${text}`.trim().length / READ);
      const hold = voice ? Math.max(SHORTEST / 2, voice.seconds + PAUSE[frame.look]) : reading;
      const say = voice && speak ? readable(speak) : "";
      const shown = letters(rubric + title + text).includes(letters(say));
      return { ...frame, voice: voice?.name ?? null, ...(!shown && { say }), hold: Math.ceil(hold * 10) / 10 };
    }),
  };
}
