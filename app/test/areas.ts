/** Какие проверки в браузере нужны после правки: `bun run test:light`. Здесь только таблицы и выбор, запускает run.ts.
 *  Новая часть живёт отдельно от эфира: её файлы дописываем в AREAS, иначе они считаются общими и тянут ядро.
 *  Старое целиком проверяет полный прогон по расписанию, здесь только то, что нужно до пуша.
 *  Таблица не стареет молча: areas.test.ts сверяет её с файлами и импортами */

/** нет: браузер не нужен. часть: все файлы известны таблице. ядро: задет общий код. полный: задето то, на чём стоит всё */
export type Tier = "нет" | "часть" | "ядро" | "полный";
export type Pick = { names: string[]; tier: Tier; why: string[] };
type Row = [files: RegExp, checks: string[]];

/** Страницу хозяина смотрят двое: по изменениям хватает входа и пустой страницы. Вид с числами и графики за сутки
 *  (admin-look, admin-days) идут в полном прогоне по расписанию, графики ещё и при правке самих графиков */
const ADMIN = ["admin-flow", "admin-bare"];

/** Что проверять, когда изменились только эти файлы. Пути от app/. Подошло несколько строк: проверки складываются.
 *  Общее имя («swap») означает все части. Строки пишем плоско, без скобок в скобках: так тест видит каждое имя файла */
export const AREAS: Row[] = [
  // Лендинг, справка, витрина, страница хозяина
  [/^web\/(hello|toons)\.(ts|css|html)$/, ["hello", "same", "tour", "metrika"]],
  [/^web\/(ways|here|leap|drum|rope|grow|snowfall|pair)\.ts$|^web\/hello\//, ["hello", "same", "tour", "metrika"]],
  [/^web\/(hello|leap)\.ts$/, ["lock", "back"]],
  [/^web\/(consent|visit|tag|air)\.ts$|^web\/privacy\.html$/, ["metrika", "hello"]],
  [/^server\/seo\.ts$/, ["hello"]],
  [/^web\/hello\.(html|css)$/, ["tips"]], // блок «Аркадию на мандарины» на лендинге
  [/^web\/tips\.(ts|css|html)$|^server\/tips\.ts$|^web\/tips\//, ["tips"]],
  [/^(help|find)\.ts$|^server\/help\.ts$|^web\/help(\.|\/)/, ["help"]],
  [/^vitrina\.ts$|^server\/(vitrina|vitrina-scenes)\.ts$|^web\/vitrina(\.|\/)/, ["vitrina"]],
  [
    /^server\/(admin|period|span|card|gaps|guests|viewers|studio|forecast|online|watch|readers|geo|stalls|idle)\.ts$/,
    ADMIN,
  ],
  [/^web\/(admin|admin-music|ask|card|chart|graph|gaps|guests|viewers|studio|online|links|music-poster)\.ts$/, ADMIN],
  // Сами графики: карточки за сутки смотрит admin-days, общий график «Сколько людей» смотрит admin-look
  [/^web\/(chart|graph|card|ask)\.ts$/, ["admin-days"]],
  [/^web\/(graph|online)\.ts$/, ["admin-look"]],
  [/^web\/(admin|admin-music)\.css$|^web\/admin\.html$|^test\/mmdb\.ts$/, ADMIN],
  [
    /^server\/(beat|pulse|store|journal|health|sentry|tags|device|machine)\.ts$|^(tags|day)\.ts$|^web\/beat\.ts$/,
    [...ADMIN, "drops", "stall"],
  ],
  [/^server\/(watch|stalls|idle|online|readers)\.ts$/, ["drops"]],
  [/^server\/(watch|weak)\.ts$/, ["stall"]],
  [/^server\/(journal|pulse|sentry)\.ts$/, ["deploy"]],
  [/^server\/device\.ts$/, ["metrika"]],
  [/^web\/qr\.ts$|^web\/glyphs\.json$|^web\/brand\/(logo-dark|logo-light|zero)\.svg$/, ["qr", "hello", "admin-look"]],
  [/^tags\.ts$/, ["qr", "tour"]],

  // Телефон и пульт
  [/^server\/(sms|moderator)\.ts$|^web\/(texting|bubble)\.ts$/, ["sms", "sms-stars", "same"]],
  [/^web\/(phone|solo)\.(ts|css)$/, ["mobile", "lock", "same"]],
  [/^ad\.ts$|^server\/ad\.ts$|^web\/ad\.(ts|css)$|^web\/ad-cheese\.webp$/, ["ad"]],
  [/^web\/lock\.ts$|^web\/cover\//, ["lock", "mobile"]],
  [/^web\/(press|pace)\.ts$/, ["slow", "blink", "music", "same"]],
  [/^web\/(music|moods|search|said|hand|paths|plural)\.ts$/, ["music", "hearts"]],
  [/^web\/(moods|paths|aid|channels|dishes)\.ts$/, ["help"]],
  [
    /^web\/(learn|legend|tour|share|copy|tuning|beat)\.ts$|^web\/tuning\.css$|^lessons\.ts$|^web\/guide\//,
    ["tour", "guide", "help", "back"],
  ],
  [/^web\/(legend|tour|tuning)\.ts$|^web\/tuning\.css$/, ["mobile"]],
  [/^web\/tour\.ts$/, ["admin-flow"]],
  [
    /^web\/(remote|aid)\.css$/,
    ["music", "hearts", "same", "slow", "party", "sms", "sms-stars", "tour", "mobile", "help"],
  ],
  [/^web\/sure\.(ts|css)$/, ["mobile", "sms", "moment", "party", "buttons"]],
  [/^web\/old\.ts$/, ["hello", "mobile", "music", "party", "sms", "help"]],
  [/^web\/(back|arrows)\.ts$/, ["back", "help", "hello", "pair"]],

  // Экран телевизора
  [/^web\/air\/|^air\.ts$/, ["fit", "game", "frame", "art", "pair", "party", "news", "opener-start"]],
  [
    /^web\/(rubrics|dial|channels|dishes|rest|intro|karaoke|monitor)\.ts$/,
    ["fit", "game", "frame", "art", "pair", "party", "news", "opener-start"],
  ],
  [/^web\/air\/|^air\.ts$|^web\/(dial|snow)\.ts$/, ["privacy", "subs"]],
  [/^web\/bubble\.ts$/, ["sms"]],
  [/^web\/(karaoke|rest|monitor)\.ts$/, ["e2e"]],
  [/^web\/(monitor|stall)\.ts$/, ["lone"]],
  [/^web\/(channels|dishes)\.ts$/, ["same", "mobile"]],
  [/^web\/standby\.svg$|^web\/brand\/(icon|logo-still)\.svg$|^web\/fonts\//, ["fit", "hello", "same"]],
  [/^web\/fonts\/vow/, ["moment"]],
  [/^web\/snow\.ts$/, ["vitrina"]],
  [/^web\/pieces\.ts$/, ["subs", "mobile", "vitrina"]],
  [/^web\/(time|clock|zone)\.ts$/, ["midnight", "privacy", "two", "lag"]],
  [/^web\/early\.ts$/, ["early"]],
  [/^(server|web)\/song-link\.ts$/, ["song-link"]],
  [/^server\/gift\.ts$/, ["song-link", "help"]],

  // Клипы, запас, звук
  [/^web\/(ahead|stock|haul)\.ts$/, ["ahead", "stock", "stall", "mirrors", "lag", "opener-start"]],
  [/^web\/ahead\.ts$/, ["midnight", "speech"]], // запись полуночи лежит в том же запасе, адрес голоса тоже оттуда
  [/^web\/(heads|ahead)\.ts$|^server\/fresh\.ts$/, ["heads"]], // рубильник начал лежит рядом с метками
  [/^web\/heads\.ts$/, ["mobile", "stock"]],
  [/^web\/stall\.ts$/, ["stall", "lag", "mirrors", "lock", "mobile"]],
  [/^web\/prelude\.ts$/, ["lone"]],
  [/^web\/(sound|prelude)\.ts$/, ["sound", "opener", "mobile", "moment", "midnight", "swap-telly"]],
  [/^web\/(tape|aloud|mixed)\.ts$/, ["speech", "sound"]], // запись перебивки, взятая заранее, когда её начинать и голос мимо плеера
  [/^web\/tape\.ts$/, ["midnight"]], // оттуда полночь узнаёт, открывает ли телевизор звук из памяти
  [/^web\/pins\.ts$/, ["sound", "lock"]],
  [/^web\/gap\.ts$|^server\/(gaps|stalls|idle)\.ts$/, ["gap", "swap"]],
  [/^server\/(keyframes|taste|first|ties)\.ts$|^artists\.json$/, ["e2e", "dup", "links", "mirrors", "ahead"]],
  [/^server\/taste\.ts$/, ["music"]], // настроения на пульте
  [/^server\/first\.ts$/, ["opener-start", "hello"]],
  [/^server\/skips\.ts$/, ["music", "e2e"]],
  [/^server\/(links|tint|rate|spawn|errors)\.ts$|^sites\.ts$/, ["links", "dup"]],
  [/^server\/(links|errors)\.ts$|^sites\.ts$/, ["music"]],
  [/^server\/(spawn|tune)\.ts$/, ["game", "lock", "mobile", "opener-start"]],
  [/^server\/mirrors\.ts$/, ["mirrors", "admin-flow"]],

  // Игры и передачи
  [/^server\/(rules|questions)\.ts$|^letters\.json$/, ["fit", "game", "frame", "art", "leak", "buttons"]],
  [/^server\/(questions|letters|voice|spoken)\.ts$|^server\/parts\/news-texts\.ts$|^letters\.json$/, ["vitrina"]],
  [/^server\/letters\.ts$/, ["game", "fit"]],
  [/^server\/(brain|trivia|reactions)\.ts$|^facts\.json$/, ["game", "fit"]],
  [/^server\/reactions\.ts$/, ["art"]], // реплики к картинам art ставит на экран все
  [/^server\/art\.ts$|^web\/art\/p\d+\.webp$/, ["art", "vitrina"]],
  [
    /^server\/potter\.ts$|^web\/art\/potter\d+\.webp$|^web\/air\/potter(?:-[a-z]+\.svg|\.(?:css|ts))$/,
    ["potter", "fit"],
  ],
  [/^server\/frames\.ts$|^web\/art\/(frame|scene)\d+\.webp$|^web\/brand\/frame-club\.webp$/, ["frame", "fit"]],
  [/^server\/parts\/(news|news-texts)\.ts$|^server\/letters\.ts$|^web\/parts\/news\./, ["news"]],
  [/^server\/parts\/(awards|missions|party)\.ts$|^web\/parts\/(party|prizes)\./, ["party"]],
  [/^server\/parts\/(moment|moment-slides)\.ts$|^web\/parts\/moment/, ["moment", "sound"]],
  [
    /^server\/midnight\.ts$|^server\/parts\/midnight-plan\.ts$|^web\/parts\/midnight|^web\/parts\/tower\.ts$/,
    ["midnight", "ready", "sound", "subs"],
  ],
  [/^web\/parts\/(midnight|tower)\.ts$/, ["help"]],
  [/^server\/parts\/guide\.ts$/, ["guide"]],
  [/^server\/parts\/(index|part)\.ts$/, ["guide", "news", "party", "moment", "e2e"]],

  // Слова Аркадия и нейросеть
  [/^server\/(voice|spoken|llm|hello|openings|own-comment|brain)\.ts$/, ["subs", "sound", "budget", "help"]],
  [/^server\/(voice|spoken)\.ts$/, ["news", "party", "midnight"]],
  [/^server\/(llm|own-comment)\.ts$/, ["sms", "news"]],
  [/^server\/(hello|openings)\.ts$/, ["opener-start", "e2e"]],

  // Гости, выкладка
  [/^server\/(limits|gate)\.ts$/, ["guard", "evening", "full", "budget", "mirrors", "sms"]],
  [/^server\/limits\.ts$/, ["admin-flow", "drops"]],
  [/^mark\.ts$|^server\/(fresh|shelf)\.ts$|^web\/(fresh|ripe|swap|shell|heir|pins)\.ts$/, ["fresh", "swap", "deploy"]],

  // Помощники проверок
  [/^test\/story-fit\.ts$/, ["news", "party"]],
  [/^test\/old\.ts$/, ["hello", "mobile", "music", "party", "sms"]],
  [/^test\/menu\.ts$/, ["art", "e2e", "frame", "game", "lone", "news", "pair", "party"]],
  [/^test\/release\.ts$/, ["fresh", "swap", "deploy", "buttons", "stock"]],
  [/^test\/firefox\.ts$/, ["mobile", "music", "slow", "stock", "swap-fox"]],
  [/^test\/sure\.ts$/, ["mobile", "sms", "moment", "party", "buttons", "fresh", "deploy", "midnight"]],
  [/^test\/skip\.ts$/, ["same", "sms", "sms-stars"]],
  [
    /^test\/site\.ts$/,
    [
      "evening",
      "frame",
      "guide",
      "hearts",
      "hello",
      "lag",
      "music",
      "potter",
      "privacy",
      "slow",
      "song-link",
      "tour",
      "two",
    ],
  ],
  [/^test\/midnight-clock\.ts$/, ["midnight", "swap-wait"]],
  [/^test\/mirrors-clock\.ts$/, ["mirrors"]],
  [/^test\/refuse\.ts$/, ["speech", "midnight"]],
];

/** Эти файлы проверяет быстрая, или страницы и сервер эфира их не подключают */
export const QUIET =
  /\.md$|\.(test|spec)\.ts$|^test\/(run|checks|areas|queue|studio|served|sms-live|help-live|helpshots|phones|toons|flood|load|mirror-caddy)\.ts$|^server\/(phrases|record|main|block)\.ts$|^web\/(digits|ledges)\.ts$|^web\/hello\/gift\.jpg$|^start\.sh$/;

/** На этом стоит каждая страница и каждая проверка: выбирать нечего, нужны все */
export const THROUGH =
  /^(vite\.config\.ts|package\.json|bun\.lock|tsconfig\.json)$|^web\/(dom|storage|lazy)\.ts$|^test\/(port|hold)\.ts$/;

/** Дымовой набор для общего кода: по одной проверке на беду, которая сорвала бы эфир. Эфир с пультом, игра, зависание,
 *  телефон с Firefox, звук, сопряжение, обрыв, выкладка на ходу, чужие тайны и защита. Около минуты на пяти местах.
 *  Имена здесь точные, без общих: «e2e» или «swap» привели бы все части, за этим следит areas.test.ts.
 *  Всё остальное по общему коду смотрит полный прогон по расписанию (решение Саши, 30 декабря 2026) */
export const CORE = [
  ...["e2e-air", "game", "stall", "mobile-phone", "sound"],
  ...["pair", "blink", "swap-air", "leak", "guard"],
];
/** Общие файлы и что добавить к ядру: только то, что ломалось именно от них. Файла нет ни в одной таблице: идёт ядро */
export const EXTRA: Row[] = [
  // От tv.ts ломались пауза после выкладки, экран после обрыва связи и раннее ОК на пульте телевизора
  [/^web\/tv\.ts$|^web\/index\.html$/, ["fit", "opener-start", "swap-rest", "lag-pair", "early"]],
  // Полночь это главный миг первого эфира: до него проверяем её при каждой правке экрана и комнаты
  [/^web\/tv\.ts$|^server\/(rooms|show)\.ts$/, ["midnight"]],
  // Перезапуск сервера и второй экран обрывали Аркадия на полуслове
  [/^server\/(rooms|show)\.ts$/, ["speech"]],
  [/^web\/tv\.css$/, ["fit", "frame", "art", "privacy"]],
  // На них стоят и телевизор, и пульт, и лендинг: связь со сменой страницы, жалобы, плееры
  [/^web\/(home|fail|guard)\.ts$/, ["fresh", "deploy", "early"]],
  [/^web\/fail\.ts$/, ["admin-flow"]], // страница хозяина жалуется через него же
  // Отказ зеркала останавливал песню
  [/^web\/players\.ts$/, ["fresh", "swap-rest", "mirrors-life"]],
  // От remote.ts ломались кнопки на плохой связи и вопрос о прежнем вечере после «Начать новый вечер»
  [/^web\/remote\.ts$|^web\/p\.html$/, ["music", "hearts", "tour", "slow", "evening"]],
  // Чужая миссия и чужое избранное не должны утечь соседу по комнате
  [/^server\/(rooms|show|soon)\.ts$|^shared\.ts$/, ["two", "party-missions", "sms-stars"]],
  [/^web\/live\.ts$|^server\/(index|root)\.ts$/, ["fresh", "two"]],
  // Игра, каталог и сохранённая комната: без них не живёт ни одна комната
  [/^server\/(game|library)\.ts$/, ["fit", "frame", "art", "buttons"]],
  [/^server\/(songs|files)\.ts$/, ["dup", "links", "ready", "stock", "vitrina"]],
  // Эти проверки подключают файл сами: его правка может сломать их, а не эфир
  [/^server\/files\.ts$/, ["mirrors", "heads"]],
  [/^server\/songs\.ts$/, ["same"]],
  [/^tiles\.ts$/, ["art", "frame", "help", "lag"]],
];
/** Вне app/ проверки смотрят только это. Пути от корня репозитория */
export const OUTSIDE: Row[] = [[/^deploy\/(watch|duty)\.py$|^deploy\/timer\.sh$/, ["duty"]]];
/** Столько общих файлов разом это уже не правка, а переделка */
const MANY = 8;

const matching = (rows: Row[], file: string) => rows.filter(([where]) => where.test(file)).flatMap(([, x]) => x);

/** Файлы одной строкой. Длинный список читать некому */
const said = (files: string[]) =>
  files.length > MANY ? `${files.slice(0, MANY).join(", ")} и ещё ${files.length - MANY}` : files.join(", ");

/** files: изменённые файлы от корня репозитория. all: проверки полного прогона. own: у каждой проверки её файл от app/ */
export function pick(files: string[], all: string[], own: Record<string, string>): Pick {
  const picked = new Set<string>();
  const add = (names: string[]) => {
    for (const x of all) if (names.some((name) => x === name || x.startsWith(`${name}-`))) picked.add(x);
  };
  const known: string[] = [];
  const common: string[] = [];
  const strange: string[] = [];
  const through: string[] = [];
  const apart: string[] = [];
  for (const full of new Set(files)) {
    if (!full.startsWith("app/")) {
      // Документы, выкладка и tools: их проверки не смотрят, кроме записанного в OUTSIDE
      const outside = matching(OUTSIDE, full);
      add(outside);
      if (outside.length) known.push(full);
      continue;
    }
    const file = full.slice(4);
    // Правили саму проверку: она и запускается. Та, что в полный не входит, остальных не касается
    const mine = Object.keys(own).filter((name) => own[name] === file);
    if (mine.length) {
      const ours = mine.filter((name) => all.includes(name));
      for (const x of ours) picked.add(x);
      if (ours.length) known.push(file);
      else apart.push(...mine);
      continue;
    }
    if (QUIET.test(file)) continue;
    if (THROUGH.test(file)) {
      through.push(file);
      continue;
    }
    const areas = matching(AREAS, file);
    if (areas.length) {
      add(areas);
      known.push(file);
      continue;
    }
    common.push(file);
    const extra = matching(EXTRA, file);
    if (!extra.length) strange.push(file);
    add(extra);
  }

  const why: string[] = [];
  let tier: Tier = "нет";
  if (through.length || common.length >= MANY) {
    tier = "полный";
    for (const x of all) picked.add(x);
    if (through.length) why.push(`Затронуты сквозные файлы, нужен полный прогон: ${said(through)}`);
    if (common.length >= MANY)
      why.push(`Общих файлов задето много (${common.length}), нужен полный прогон: ${said(common)}`);
  } else if (common.length) {
    tier = "ядро";
    add(CORE);
    why.push(`Ядро: задет общий код ${said(common)}. Остальное смотрит полный прогон по расписанию`);
  } else if (picked.size) {
    tier = "часть";
    why.push(`Часть: хватает проверок того, что изменилось: ${said(known)}`);
  } else why.push("Проверок в браузере по изменениям нет");
  if (strange.length) why.push(`Нет в таблице test/areas.ts, поэтому считаем общими: ${said(strange)}`);
  if (apart.length) why.push(`В полный прогон не входят, при нужде запустите сами: ${apart.sort().join(", ")}`);
  return { names: [...picked].sort(), tier, why };
}
