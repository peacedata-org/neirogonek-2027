/** Общее для сервера, телевизора и пульта. */
import type { Seen } from "./ad.ts";
import type { Choice, Eve } from "./server/parts/midnight-plan.ts";

export type Mode = "studio" | "clip" | "rest" | "tv" | "menu" | "game" | "story";
export type GameName = "battle" | "reviews" | "movies" | "own" | "art" | "frame" | "potter";
/** Передачи: Аркадий ведёт, кадры сменяются сами */
export type StoryName = "news" | "missions" | "awards" | "moment" | "guide";
export type PartName = "news" | "party" | "moment" | "guide";
/** Кадры «Особого момента», рисует их web/parts/moment-frame.ts */
export type MomentKind = "dark" | "host" | "name" | "words" | "ask" | "yes";
export type Brief = { id: string; artist: string; title: string };
export type Song = Brief & {
  year: number | null;
  group: string | null;
  must: boolean;
  clip: string;
  shift: number;
  words: boolean;
  gain: number;
  /** В начале клипа тишина: под лампу проектора не годится */
  quietStart?: boolean;
  /** Версия файла клипа, часть его адреса */
  v?: string;
  /** Вместо клипа неподвижная картинка */
  still?: boolean;
  /** Под что песня подходит: язык и настроения */
  tags?: string[];
  /** Не для детских ушей */
  adult?: boolean;
  /** Сама не играет и в списках не видна: её находят в поиске, а дальше заказ или сердечко */
  hidden?: boolean;
  /** Почти все её переключают: стоит ближе к концу очереди (server/skips.ts) */
  dull?: boolean;
};
/** Карточка настройки. late: сколько ещё прибавят песни 18+. want: 1 хочу, -1 не надо, 0 всё равно */
export type Pill = { key: string; name: string; count: number; late: number; want: number };
/** Сколько песен осталось после настройки */
export type Tuning = {
  pills: Pill[];
  fit: number;
  total: number;
  /** Сколько песен 18+ и можно ли им звучать */
  adult: { count: number; on: boolean };
};
/** Отрывок клипа для вопроса */
export type Media = { clip: string; at: number; gain: number; mute: boolean; v?: string };
export type Game = {
  name: GameName;
  kind: string;
  source?: string;
  topic?: string;
  text: string;
  big: boolean;
  answer: string | null;
  note: string | null;
  /** Правила просили повторить, и в note ворчит Аркадий */
  again?: boolean;
  step: number;
  total: number;
  /** rules: Аркадий объясняет правила и ждёт, пока все будут готовы. title: заставка рубрики, вопрос откроется сам. react: говорит об исходе вопроса */
  phase: "rules" | "title" | "ask" | "answer" | "react" | "end";
  score: [number, number];
  teams: [string, string];
  media: Media | null;
  /** Картина для вопроса, файл из web/art */
  picture: string | null;
  /** Следующая картина: телевизор загружает её заранее */
  soon: string | null;
};
/** Кадр передачи */
export type Slide = {
  /** plain: заголовок и текст, big: крупное имя или титр, live: прямое включение кошки Сони, toon: урок с мультиком */
  kind?: "plain" | "big" | "live" | "toon" | MomentKind;
  /** Мультик урока: имя ролика из web/guide */
  toon?: string;
  /** Рубрика мелким золотом над заголовком */
  tag: string;
  title: string;
  text?: string;
  /** Плашка внизу */
  note?: string;
  /** Что Аркадий говорит вслух, до 400 знаков. Смысл должен быть понятен и без звука */
  say?: string;
  /** Сколько секунд держать кадр. Без него считаем по длине текста; 0: ждём «Окей» */
  stay?: number;
};
/** slide = null: Аркадий ещё готовится. help: телефон автора пропал, «Особый момент» ведёт пульт телевизора */
export type Story = {
  name: StoryName;
  title: string;
  step: number;
  total: number;
  slide: Omit<Slide, "say"> | null;
  /** Урок открыт из меню игр на телевизоре. */
  fromMenu?: boolean;
  help?: boolean;
};
export type Line = { start: number; end: number; text: string };

export type State = {
  on: boolean;
  mode: Mode;
  paused: boolean;
  vol: number;
  mute: boolean;
  /** Слова песни на экране */
  kar: boolean;
  /** СМС-чат поверх клипов */
  sms: boolean;
  /** Выбранная плитка меню и открытая карточка */
  sel: number;
  card: number | null;
  qr: boolean;
  /** Растёт, когда «На весь экран» в меню нажали с телефона */
  wide?: number;
  /** Сколько заказанных песен стоит сразу за текущей */
  q: number;
  /** Песни с сердечком: встают сразу за заказами */
  loved: string[];
  /** Номер запуска песни: растёт при каждой смене, по нему отличаем опоздавшие сообщения */
  n: number;
  pos: number;
  dur: number;
  seek: number;
  /** Аркадий говорит между песнями */
  talks: boolean;
  /** Идёт перебивка: песня ждёт, пока он договорит */
  intro: boolean;
  /** null: замолчать сразу. Экран договорил сам: intro уже нет, а слова остаются, пока их не сменят */
  say: string | null;
  sayn: number;
  /** Стрелка, которая ждёт второго нажатия. n растёт, чтобы подсказка показалась снова */
  again: { a: "left" | "right" | "down"; n: number } | null;
  /** Строка в настройках плеера, null: закрыты */
  panel: number | null;
  /** Что будет в полночь. null: не выбирали */
  eve: Choice | null;
};

/** Что Аркадий запомнил о компании в этой комнате */
export type Fact = { id: string; text: string };

/** Песня в списке пульта, ответ /songs. moods: ключи вида «настр:танцы», как в Tuning.pills */
export type Listed = Brief & { moods: string[]; adult?: true; hidden?: true };
/** Клип, который гость попросил по ссылке. mine: добавлен с этого телефона. fail приходит только ему */
export type Asked = Brief & { state: "wait" | "ready" | "fail"; note?: string; mine?: true };
export const OWN_MIN = 3;
export const OWN_MAX = 40;
/** Свой вопрос. Ответ на пульты не отправляем: с них смотрят и игроки */
export type Own = { id: string; text: string };

export type View = State & {
  type: "state";
  /** moved: на сколько секунд гости сдвинули слова этой песни, это часть shift */
  song: Brief & Pick<Song, "clip" | "v" | "gain" | "words" | "shift"> & { moved: number };
  next: View["song"][];
  up: string[];
  hist: [id: string, time: string][];
  game: Game | null;
  story: Story | null;
  remotes: number;
  /** Сколько экранов в этом вечере: телевизоры и телефон, который сам показывает эфир */
  tvs: number;
  /** Ни один экран не играет, все ждут клип из сети: время песни стоит */
  still?: true;
  /** Сколько экранов ждёт клип, пока другие играют дальше. Очнутся и догонят сами */
  late?: number;
  /** Экран развёрнут на весь экран. Поля нет: браузер телевизора этого не умеет или экранов нет */
  full?: boolean;
  /** Запись голоса для say, если готова */
  voice: string | null;
  /** Аркадий придумывает ответ */
  thinking: boolean;
  /** Есть опенинг: вечер открывается им, а не заставкой */
  opener: boolean;
  /** До начала игры телевизору нужно только число вопросов. */
  ownCount?: number;
  /** Приходит только пультам */
  facts?: Fact[];
  own?: Own[];
  asked?: Asked[];
  /** Песни очереди, которые заказал этот телефон. У каждого телефона свои */
  orders?: string[];
  tuning?: Tuning;
  parts?: Partial<Record<PartName, unknown>>;
  /** Сколько мс этому вечеру ещё нельзя писать в СМС-чат. Поля нет: можно */
  smsWait?: number;
  /** Приходит только экранам: все зеркала в деле и какие клипы этому вечеру брать с них, а не с главного сервера.
   *  since: когда сервер признал зеркало годным. Сменилось: оно пропадало и вернулось */
  mirrors?: { host: string; since: number; clips: string[] }[];
  /** Приходит только экранам: запись перебивки или реплики в игре, которая скоро прозвучит. Берут её заранее, пока сеть не занята новым клипом */
  soon?: string;
  /** Приходит только экранам, и всегда: перебивку уже договорили. Кто её не начал, тот и не начинает, а начатую доигрывает.
   *  Поля нет: сервер прежний, команды said он не знает */
  told?: boolean;
  /** Адрес в домашней сети, если телевизор открыл localhost */
  home?: string;
  /** Шесть цифр и пароль из четырёх, чтобы продолжить этот вечер на другом экране. Видны на пультах и на экране рядом с QR-кодом */
  code?: string;
  pin?: string;
  /** На сколько минут часы у телевизора впереди Гринвича */
  zone?: number;
  /** Полночь этого вечера. У пробы на лендинге её нет */
  midnight?: Eve;
  /** Подсказка о слабой связи (server/weak.ts). Приходит только экрану, который ждёт клип, и только пока её показывать */
  weak?: string;
  /** Что сделает кнопка в «Ещё»: new начнёт новый вечер, back вернёт прошлый. Поля нет: сейчас нельзя */
  evening?: "new" | "back";
  /** Какой это вечер в комнате: 0 первый, у остальных время, когда их начали */
  era?: number;
};
export type Progress = { type: "progress"; n: number; pos: number; dur: number };
/** Ответ на код вечера. Не пустили: что сказал Аркадий, сколько попыток осталось и сколько минут ждать */
export type Entry = { room: string | null; say?: string; voice?: string | null; left?: number; minutes?: number };
/** СМС-чат: что идёт на экранах. on: хозяин его не выключил */
export type Sms = { type: "sms"; on: boolean; list: SmsNote[] };
/** Столько мс вечер молчит после своего сообщения, сколько бы телефонов в нём ни было */
export const SMS_PAUSE = 10_000;
/** star: хозяин отметил звёздочкой, не устаревает. boss: написал сам хозяин, подделать нельзя */
type SmsNote = { id: string; name: string; text: string; star?: true; boss?: true };
/** Сообщение глазами хозяина. note: почему его нет на экранах. times: сколько таких же отказов в этой строке.
 *  can: можно ли отметить звёздочкой */
export type SmsLine = SmsNote & { at: number; note: string; times?: number; can?: boolean };
/** Окно хозяина: сколько всего сообщений и последние строки */
type SmsBox = { n: number; list: SmsLine[] };
/** Подсказка к ответу Аркадия о самом приложении. Приходит только тому телефону, с которого спросили */
export type Help = { type: "help"; id: string; title: string; text: string; show?: string };
export type FromServer =
  | View
  | Help
  | Progress
  | Sms
  /** Ответ модератора. refused: не прошло, say: причина. retort: не прошло, say: что он на это сказал */
  | { type: "sent"; ok: boolean; say: string; refused?: boolean; retort?: boolean; id?: string }
  /** Телевизору: это сообщение написали в этой комнате, его показываем раньше чужих */
  | { type: "mine"; id: string }
  /** now: время сервера, по нему телевизор поправляет свои часы. pages приходит при подключении и когда повернули рубильник */
  | { type: "ping"; now: number; pages?: Pages }
  /** Пульту, который нажал: команда дошла и разобрана, даже если менять было нечего. Приходит после нового состояния */
  | { type: "did"; id: number }
  | { type: "gone" }
  | { type: "full" }
  | { type: "move"; room: string };

/** Метки страниц, которые сервер отдаёт сейчас (mark.ts). Пусто: не обновляемся. spread: на сколько секунд страницам разойтись.
 *  swap: можно ли менять страницу посреди вечера. heads: брать ли заранее начала следующих песен */
export type Pages = { tv: string; remote: string; spread: number; swap?: boolean; heads?: boolean };

/** Откуда новую страницу берёт рамка посреди вечера. Версия договора (web/home.ts) и метка в самом адресе: на другой вопрос
 *  другой ответ, и ни старая сборка, ни память посредника не подсунут сюда обычную страницу эфира */
export const swapPath = (mark: string) => `/swap/1/${mark}`;

/** after: у "place" песня, сразу после которой поставить x.
 *  n: какая песня шла, когда нажали (State.n). Идёт уже другая: нажатие опоздало, сервер его отбрасывает.
 *  turn: какой вопрос и шаг видели на пульте или телевизоре. Запоздалое «Дальше» не должно раскрыть ответ.
 *  У play, mute, kar, sms, qr и talks x это то, чего хотят: 1 включить, 0 выключить (у play 1 играть, 0 пауза). Без x переключаем.
 *  У ok x то же, что у play, но только пока на экране песня: в меню, настройках и играх сервер на него не смотрит.
 *  said шлёт только экран: он договорил перебивку с номером x (State.sayn). hush это приказ замолчать всем */
export type Command = { a: string; x?: string | number; after?: string; lesson?: boolean; n?: number; turn?: string };

/** У сервера номер вопроса — i, у экранов и пультов — step. */
export function gameTurn(
  a: string,
  s: { mode: Mode; game: (Pick<Game, "name" | "phase"> & ({ i: number } | { step: number })) | null } | null,
) {
  if (s?.mode !== "game" || !s.game || !/^(open|score|ok|left|right|up|down)$/.test(a)) return;
  const g = s.game;
  return `${g.name}:${"step" in g ? g.step : g.i}:${g.phase}`;
}

/** broken: клип не открылся. Вместе с ended: берём следующий, без него экран ждёт и пробует снова.
 *  stuck: клип должен идти, а стоит, ждёт данных из сети. Пошёл: сразу шлём без него.
 *  empty: вместе со stuck, впереди в буфере пусто. Без него данные есть, а клип не играет: дело, скорее всего, не в связи.
 *  near: до конца песни несколько секунд, пора вступать ведущему. alone: пока не было связи, телевизор сам перешёл к следующей песне.
 *  gap: пауза перед одной из прошлых песен или этой, по одной в отчёте. Страница, открытая до обновления, её не шлёт */
export type Report = {
  n: number;
  pos?: number;
  dur?: number;
  ended?: boolean;
  broken?: boolean;
  alone?: boolean;
  near?: boolean;
  stuck?: boolean;
  empty?: boolean;
  gap?: Gap;
};
/** Пауза между клипами, секунды. all: вся, от конца прежнего или нажатия «дальше» до первого движения нового. wait: из неё
 *  ждали сам клип, хотя ему уже пора было идти. kept: он заранее лежал в запасе. head: в запасе не было, но начало взяли
 *  (web/heads.ts). first: первый клип на этой странице, прежнего не было, all и wait тогда одно и то же. swap: посреди
 *  паузы сменилась страница. lost: клип так и не пошёл. talk: сколько из wait Аркадий объявлял эту песню: зритель слушал
 *  его и паузы не заметил */
export type Gap = {
  all: number;
  wait: number;
  kept: boolean;
  head?: boolean;
  first?: boolean;
  swap?: boolean;
  lost?: boolean;
  talk?: number;
};
/** era: какой вечер был на пульте, когда нажали. В комнате уже другой: сказанное не о нём, и сервер его отбросит */
export type ToServer = { era?: number } &
  /** id: номер нажатия, сервер ответит «did» с ним же */
  (
    | { do: Command; id?: number }
    /** solo: эфир идёт на этом же телефоне, кнопки там стоят иначе */
    | { ask: string; solo?: boolean }
    /** Сообщение в СМС-чат */
    | { sms: { name: string; text: string } }
    /** Рассказать Аркадию на ухо: запомнит, но промолчит */
    | { whisper: string }
    | { forget: string }
    | { link: string }
    | { own: { text: string; answer: string } }
    | { drop: string }
    /** Позвать телевизор в прошлый вечер: код комнаты телефон помнит сам */
    | { move: string }
    /** Начать новый вечер в этой же комнате или вернуть прошлый: то, что предлагал View.evening */
    | { evening: "new" | "back" }
    | { part: PartName; data: unknown }
    /** Экран развернули или свернули */
    | { full: boolean }
    /** Рекламу на пульте увидели или нажали, для счёта */
    | { ad: Seen }
    /** Телевизор начал или закончил реплику после очка. reaction — номер реплики (sayn). */
    | { reaction: number; speaking: boolean }
    | { tv: Report }
  );

export type Tile = {
  name: string;
  about: string;
  icon: string;
  line: string;
  action?: "orders" | "karaoke";
  game?: GameName;
  story?: StoryName;
};

/** Столбики и линии по порядку времени. null: сервер тогда не работал */
export type Lines = (number | null)[];
export type Named = [name: string, n: number];
type Service = { ok: number; bad: number; ms: number | null; streak: number };
/** Среднее и пик */
type Range = [mean: number, max: number] | null;
/** Деление графика «Сколько людей»: начало, разом всего, на лендинге, в эфире, с пультом, и сколько пришло */
export type Moment = [
  at: number,
  all: number | null,
  hello: number | null,
  air: number | null,
  pult: number | null,
  came: number,
];
/** Числа одной метки: переходы, открыли эфир, включили, подключили телефон. days: то же по суткам, начала суток в links.starts */
export type TagLine = { tag: string; sum: number[]; days: number[][] };
export type AdminTrack = Brief & { cover: string; adult: boolean; first: boolean; delayed: boolean };
export type SongDay = { at: number; played: number; skipped: number; lessonSkips: number };
/** Всё, что видит хозяин на /admin. Только числа: ни комнат, ни гостей */
export type AdminData = {
  now: number;
  started: number;
  version: string;
  /** since: когда началось, если сервер это знает */
  signs: { level: "bad" | "warn"; what: string; todo: string; since?: number }[];
  /** Адрес клипа, по которому сторож проверяет, отдаются ли они. Каждый раз другой */
  probe: string;
  /** Вечера и пробы на лендинге складываются в занятые места, занятия в вечера.
   *  Открыли, но за десять минут не включили: места не держит и сюда не входит */
  census: {
    taken: number;
    rooms: number;
    demos: number;
    tv: number;
    pc: number;
    phone: number;
    remotes: number;
    doing: Record<string, number>;
    /** Все, кто сейчас с нами, вместе с лендингом. Откуда, с чего и что делают: каждое в сумме даёт all */
    people: {
      all: number;
      from: { hello: number; air: number; pult: number };
      kinds: Record<"tv" | "pc" | "phone", number>;
      doing: Record<string, number>;
    };
  };
  limit: number;
  /** Зеркала клипов. on: отдают, wait: здоровы, но гостей меньше from, bad: не отвечают, off: выключены.
   *  clips: сколько песен из songs на нём лежит, rate: байт в секунду */
  mirrors: {
    name: string;
    state: "on" | "wait" | "bad" | "off";
    clips: number;
    songs: number;
    rate: number;
    from: number;
  }[];
  /** За какой срок всё, что ниже. То, что творится прямо сейчас, от него не зависит */
  view: {
    /** «day» это сегодня, «week», «month» или прошлые сутки датой: «2026-12-24». «own»: свой период у карточки */
    span: string;
    from: number;
    /** Конец срока, сам он уже не входит. У сегодняшних суток впереди */
    to: number;
    /** Прошлые сутки: показаний «сейчас» в них нет */
    past: boolean;
    /** За эти сутки не записано ничего */
    empty: boolean;
    /** Начало первых суток, о которых есть числа */
    first: number | null;
    /** Первые сутки считали не с утра: с какого часа */
    began: number | null;
  };
  /** Накануне открытых суток. began: считали не с утра, а с этого часа */
  before: { guests: number; began: number | null } | null;
  /** Кто был. За 7 и 30 дней это сумма столбиков, гость считается в каждый день, когда приходил */
  people: {
    /** За сколько суток есть числа */
    days: number;
    /** Это и сумма устройств, и сумма «смотрели», «пульты» и «заглянули» */
    guests: number;
    kinds: { tv: number; pc: number; phone: number };
    /** До 25 декабря 2026 считали вкладки лендинга. known: сколько гостей посчитано уже как разные браузеры,
     *  «впервые» и «пульты» знаем только о них. since: с какого часа, если в сроке есть и те, и другие */
    known: number;
    since: number | null;
    /** Впервые у нас */
    fresh: number;
    /** Эфир шёл минуту и дольше, из них от пяти минут. Раньше: вечер включили, вечер шёл пять минут */
    watched: number;
    stayed: number;
    /** Управляли чужим экраном, а сами не смотрели */
    pults: number;
    looked: number;
  };
  guests: Lines;
  watched: Lines;
  /** Эти столбики посчитаны ещё по вкладкам, примерно */
  rough: boolean[];
  /** Длина столбика, мс, и начало каждого. Пусто: часов за эти сутки уже нет, остались итоги */
  step: number;
  starts: number[];
  /** На какие деления можно разбить этот срок, мс */
  steps: number[];
  /** Прогноз гостей до шести утра. null: срок уже кончился или прошлых суток мало */
  forecast: {
    /** Сколько будет за сегодня: ожидаем, от и до */
    guests: [number, number, number];
    /** Каким кончится идущий столбик и какими будут следующие до шести утра: гости, смотрели. Деление мельче часа: пусто */
    bars: [number, number][];
  } | null;
  /** Карточка «Пауза между клипами» за тот же срок */
  gaps: GapCard;
  /** Карточки «Зрители» и «Студия» за тот же срок */
  ways: WayCard;
  studio: StudioCard;
  /** Скольким пробам на лендинге не хватило места */
  refusedDemo: number;
  /** Откуда смотрят, частые сверху. host: датацентр или VPN, область зрителя за ним не видна */
  geo: {
    area: string;
    net: string;
    host: boolean;
    viewers: number;
    minutes: number;
    drops: number;
    stalls: number;
  }[];
  songDays: SongDay[];
  songs: {
    name: string;
    played: number;
    ordered: number;
    skipped: number;
    later: number;
    recalled: number;
    lessonOrders: number;
    lessonSkips: number;
  }[];
  openings: {
    name: string;
    played: number;
    skipped: number;
    early: number;
    ended: number;
    stayed: number;
    lessonSkips: number;
  }[];
  broken: Named[];
  games: { id: string; n: number; done: number }[];
  tour: Named[];
  asks: number;
  /** Реклама, сколько комнат. first и second: который показ за вечер, skip: сколько из них пропустили.
   *  На пульте: плашка, карточка в «Ещё», окно и переходы по ссылке */
  ad: Record<"first" | "second" | "skip" | "strip" | "card" | "window" | "link", number>;
  /** Ссылки хозяина и чужие метки. hidden: сколько чужих не поместилось, tail: их числа одной строкой */
  links: {
    starts: number[];
    own: (TagLine & { name: string; at: number })[];
    others: TagLine[];
    hidden: number;
    tail: number[];
  };
  machine: {
    cpu: number | null;
    memory: number | null;
    own: number | null;
    disk: number | null;
    free: number | null;
    rate: number | null;
    lag: number | null;
    answer: number | null;
    /** Трафик всей машины. false: только приложения, без клипов, которые раздаёт Caddy */
    whole: boolean;
    sent: number;
    drops: number;
    dropsRemote: number;
    cpuLine: Lines;
    memoryLine: Lines;
    rateLine: Lines;
    answerLine: Lines;
    dropBars: Lines;
    /** Простой: доля времени просмотра. stops: сколько раз клип вставал посреди песни, firsts: самый первый на странице,
     *  hints: сколько раз подсказали зрителю, что у него, похоже, слабая связь */
    idle: number | null;
    stops: number;
    firsts: number;
    hints: number;
    idleLine: Lines;
    /** Прошлые сутки: вместо показаний «сейчас» */
    day: { cpu: Range; memory: Range; rate: Range; answer: Range; disk: Range } | null;
  };
  voice: Service & { queue: number };
  brain: Service & { awake: boolean; models: (Service & { name: string; roles: ("main" | "spare" | "sms")[] })[] };
  /** Что в СМС-чате сейчас, что уже ушло и что не прошло. till: сколько сообщение живёт на экранах, мс */
  sms: {
    on: boolean;
    till: number;
    /** Сколько сообщений помнит экран, сколько отмечено звёздочкой и сколько можно */
    round: number;
    stars: number;
    most: number;
    air: SmsBox;
    gone: SmsBox;
    refused: SmsBox;
  };
  clip: Service & { queue: number; why: Named[] };
  /** Когда числа последний раз ушли в базу */
  saved: number;
};
/** Общее у карточек со своим периодом: срок, деление и начала столбиков */
export type Sliced = Pick<AdminData, "view" | "step" | "starts" | "steps">;
/** Карточка «Гости» */
export type GuestCard = Sliced & Pick<AdminData, "before" | "people" | "guests" | "watched" | "rough" | "forecast">;
/** Обычная пауза и та, дольше которой только каждая десятая, секунды. null: пауз не было */
type Usual = readonly [usual: number | null, worst: number | null];
export type GapLine = {
  /** Сколько раз сменилась песня. Из них: клип лежал в запасе, было взято только его начало, посреди паузы сменилась
   *  страница, клип так и не пошёл */
  n: number;
  kept: number;
  head: number;
  swap: number;
  lost: number;
  /** Клип опоздал, пока Аркадий объявлял песню: зритель слушал его */
  talk: number;
  /** Простой: какую долю просмотра клип стоял, и между песнями, и посреди. null: ещё не смотрели */
  idle: number | null;
  /** Вся пауза и сколько из неё ждали сам клип, см. Gap */
  all: Usual;
  wait: Usual;
  longest: number;
  /** Сколько раз ждали первый клип на странице и как долго */
  first: number;
  start: Usual;
};
/** Карточка «Пауза между клипами» */
export type GapCard = Sliced &
  GapLine & {
    /** Обычная пауза и худшая десятая часть, по столбикам */
    usual: Lines;
    worst: Lines;
    /** То же по версиям страницы, свежие сверху. version: какая выкладка её принесла, since: когда. Не знаем: пусто и 0 */
    pages: (GapLine & { version: string; since: number })[];
  };
/** Карточка «Зрители» */
export type WayCard = Sliced & {
  /** Открыли, подключили пульт, включили, 5, 30 и 60 минут, вернулись: из включивших те, кто включал и в другие сутки */
  kinds: Record<"tv" | "pc" | "phone", number[]>;
  /** С какого времени в этом сроке считаем вернувшихся. null: тогда ещё не считали */
  returns: number | null;
  /** Включили и подключили пульт, по столбикам */
  on: Lines;
  pair: Lines;
  /** До шести утра: сколько включат за сегодня и какими будут столбики, как в прогнозе гостей */
  forecast: { on: [number, number, number]; bars: [number, number][] } | null;
};
/** Карточка «Студия» */
export type StudioCard = Sliced & {
  /** Наибольшее число занятых мест разом: вечера вместе с пробами */
  crowd: number;
  /** Наибольшее число вечеров разом, без проб */
  evenings: number;
  refused: number;
  minutes: number;
  /** Наибольшее число занятых мест, по столбикам */
  peak: Lines;
  /** Прогноз занятых мест до шести утра: наибольшее из всех и пик идущего столбика и каждого следующего */
  forecast: { most: number; bars: number[] } | null;
};

/** Московское время: на сколько минут впереди Гринвича */
export const MOSCOW = 180;
/** Часы и минуты там, где стоит телевизор */
export const hhmm = (zone: number) => new Date(Date.now() + zone * 60_000).toISOString().slice(11, 16);
