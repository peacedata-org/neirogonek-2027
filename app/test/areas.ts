/** Какие проверки в браузере нужны после правки: `bun run test:light`. Здесь только таблицы и выбор, запускает run.ts.
 *  Новая часть живёт отдельно от эфира: её файлы дописываем в AREAS, иначе они считаются общими и тянут ядро.
 *  Таблица не стареет молча: areas.test.ts сверяет её с файлами и импортами */

/** нет: браузер не нужен. часть: все файлы известны таблице. ядро: задет общий код. полный: задето то, на чём стоит всё */
export type Tier = "нет" | "часть" | "ядро" | "полный";
export type Pick = { names: string[]; tier: Tier; why: string[] };
type Row = [files: RegExp, checks: string[]];

/** Что проверять, когда изменились только эти файлы. Пути от app/. Подошло несколько строк: проверки складываются.
 *  Общее имя («swap») означает все части. Строки пишем плоско, без скобок в скобках: так тест видит каждое имя файла */
export const AREAS: Row[] = [
  // Лендинг, справка, витрина, страница хозяина
  [/^web\/(hello|toons)\.(ts|css|html)$/, ["hello", "same", "tour", "metrika"]],
  [/^web\/(ways|here|leap|drum|rope|grow|snowfall|pair)\.ts$|^web\/hello\//, ["hello", "same", "tour", "metrika"]],
  [/^web\/(hello|leap)\.ts$/, ["lock", "back"]],
  [/^web\/(consent|visit|tag|air)\.ts$|^web\/privacy\.html$/, ["metrika", "hello"]],
  [/^server\/seo\.ts$/, ["hello"]],
  [/^(help|find)\.ts$|^server\/help\.ts$|^web\/help(\.|\/)/, ["help"]],
  [/^vitrina\.ts$|^server\/(vitrina|vitrina-scenes)\.ts$|^web\/vitrina(\.|\/)/, ["vitrina"]],
  [
    /^server\/(admin|period|span|card|gaps|guests|viewers|studio|forecast|online|watch|readers|geo|stalls|idle)\.ts$/,
    ["admin"],
  ],
  [
    /^web\/(admin|admin-music|ask|card|chart|graph|gaps|guests|viewers|studio|online|links|music-poster)\.ts$/,
    ["admin"],
  ],
  [/^web\/(admin|admin-music)\.css$|^web\/admin\.html$|^test\/mmdb\.ts$/, ["admin"]],
  [
    /^server\/(beat|pulse|store|journal|health|sentry|tags|device|machine)\.ts$|^(tags|day)\.ts$|^web\/beat\.ts$/,
    ["admin", "drops", "stall"],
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
  [/^web\/lock\.ts$|^web\/cover\//, ["lock", "mobile"]],
  [/^web\/(press|pace)\.ts$/, ["slow", "blink", "music", "same"]],
  [/^web\/(music|moods|search|said|hand|paths|plural)\.ts$/, ["music", "hearts"]],
  [/^web\/(moods|paths|aid|channels|dishes)\.ts$/, ["help"]],
  [
    /^web\/(learn|legend|tour|share|copy|tuning|beat)\.ts$|^web\/tuning\.css$|^lessons\.ts$|^web\/guide\//,
    ["tour", "guide", "help", "back"],
  ],
  [/^web\/(legend|tour|tuning)\.ts$|^web\/tuning\.css$/, ["mobile"]],
  [/^web\/tour\.ts$/, ["admin"]],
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
  [/^web\/ahead\.ts$/, ["midnight"]], // запись полуночи лежит в том же запасе
  [/^web\/stall\.ts$/, ["stall", "lag", "mirrors", "lock", "mobile"]],
  [/^web\/(sound|prelude)\.ts$/, ["sound", "opener", "mobile", "moment", "midnight", "swap-telly"]],
  [/^web\/pins\.ts$/, ["sound", "lock"]],
  [/^web\/gap\.ts$|^server\/(gaps|stalls|idle)\.ts$/, ["gap", "swap"]],
  [/^server\/(keyframes|taste|first|ties)\.ts$|^artists\.json$/, ["e2e", "dup", "links", "mirrors", "ahead"]],
  [/^server\/taste\.ts$/, ["music"]], // настроения на пульте
  [/^server\/first\.ts$/, ["opener-start", "hello"]],
  [/^server\/(links|tint|rate|spawn|errors)\.ts$|^sites\.ts$/, ["links", "dup"]],
  [/^server\/(links|errors)\.ts$|^sites\.ts$/, ["music"]],
  [/^server\/(spawn|tune)\.ts$/, ["game", "lock", "mobile", "opener-start"]],
  [/^server\/mirrors\.ts$/, ["mirrors", "admin"]],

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
  [/^server\/limits\.ts$/, ["admin", "drops"]],
  [/^mark\.ts$|^server\/(fresh|shelf)\.ts$|^web\/(fresh|ripe|swap|shell|heir|pins)\.ts$/, ["fresh", "swap", "deploy"]],

  // Помощники проверок
  [/^test\/story-fit\.ts$/, ["news", "party"]],
  [/^test\/old\.ts$/, ["hello", "mobile", "music", "party", "sms"]],
  [/^test\/menu\.ts$/, ["art", "e2e", "frame", "game", "news", "pair", "party"]],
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
];

/** Эти файлы проверяет быстрая, или страницы и сервер эфира их не подключают */
export const QUIET =
  /\.md$|\.(test|spec)\.ts$|^test\/(run|checks|areas|queue|studio|served|sms-live|help-live|helpshots|phones|toons|flood|load|mirror-caddy)\.ts$|^server\/(phrases|record|main|block)\.ts$|^web\/(digits|ledges)\.ts$|^web\/hello\/og\.jpg$|^start\.sh$/;

/** На этом стоит каждая страница и каждая проверка: выбирать нечего, нужны все */
export const THROUGH =
  /^(vite\.config\.ts|package\.json|bun\.lock|tsconfig\.json)$|^web\/(dom|storage|lazy)\.ts$|^test\/(port|hold)\.ts$/;

/** Общий код эфира целиком: по одной-две проверки на каждую беду, от фокуса и звука до обрывов и выкладки на ходу */
export const CORE = [
  ...["e2e", "game", "stall", "mobile", "sound", "ahead", "slow", "same"],
  ...["back", "lock", "swap-air", "pair", "blink", "evening", "leak", "guard"],
];
/** Чего ядру мало для любого общего файла: зеркала, чат, гости и «Особый момент» ходят через те же комнаты */
const WIDE = ["mirrors", "sms", "party", "moment"];
/** Общие файлы и что добавить к ядру. Файл не нашёлся ни в одной таблице: он тоже общий, к ядру идёт WIDE */
export const EXTRA: Row[] = [
  [/^web\/tv\.ts$|^web\/index\.html$/, ["fit", "lag", "opener-start", "swap-telly"]],
  [/^web\/tv\.css$/, ["fit", "frame", "art", "news", "opener-start", "privacy", "subs", "midnight", ...WIDE]],
  // На них стоят и телевизор, и пульт, и лендинг: связь со сменой страницы, жалобы, плееры
  [/^web\/(home|fail|guard)\.ts$/, ["fresh", "swap", "deploy", "early", "hello", ...WIDE]],
  [/^web\/fail\.ts$/, ["admin"]], // страница хозяина жалуется через него же
  [/^web\/players\.ts$/, ["fresh", "swap", "deploy", "opener", "lag", ...WIDE]],
  [/^web\/remote\.ts$|^web\/p\.html$/, ["music", "hearts", "tour", ...WIDE]],
  [/^server\/(rooms|show|soon)\.ts$/, ["lag", "two", ...WIDE]],
  [/^web\/live\.ts$|^server\/(index|root)\.ts$/, ["lag", "fresh", ...WIDE]],
  // Игра, каталог и сохранённая комната: без них не живёт ни одна комната
  [/^server\/(game|library)\.ts$/, ["fit", "frame", "art", "buttons", ...WIDE]],
  [/^server\/(songs|files)\.ts$/, ["dup", "links", "ready", "stock", "vitrina", ...WIDE]],
  [/^shared\.ts$/, WIDE],
  [/^tiles\.ts$/, ["art", "frame", "news", "help", "lag", ...WIDE]],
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
    add(extra.length ? extra : WIDE);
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
    why.push(
      `Ядро: задет общий код ${said(common)}. Полный прогон не запускался: он нужен перед пушем сквозных правок`,
    );
  } else if (picked.size) {
    tier = "часть";
    why.push(`Часть: хватает проверок того, что изменилось: ${said(known)}`);
  } else why.push("Проверок в браузере по изменениям нет");
  if (strange.length) why.push(`Нет в таблице test/areas.ts, поэтому считаем общими: ${said(strange)}`);
  if (apart.length) why.push(`В полный прогон не входят, при нужде запустите сами: ${apart.sort().join(", ")}`);
  return { names: [...picked].sort(), tier, why };
}
