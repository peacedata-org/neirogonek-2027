/** Все проверки в браузере. Новая проверка это файл `ИМЯ.e2e.ts`: в таблицу она попадает сама.
 *  Здесь записано то, чего из имени файла не видно: части, места, что передать. Подключают его и run.ts, и модульный тест */
import { readdirSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

/** file: скрипт, а `*.spec.ts` идёт через bun test. args: что передать, без них это папка для снимков.
 *  aside: почему не входит в all.
 *  seats: сколько мест занимает, то есть сколько браузеров держит разом. Не указано: одно. 0: браузер не открывает.
 *  ALL: мерит компьютер, рядом не должно идти ничего */
export type Check = {
  file: string;
  about?: string;
  args?: (shots: string) => string[];
  env?: object;
  aside?: string;
  seats?: number;
};
export const ALL = Infinity;

export const CHECKS: Record<string, Check> = Object.fromEntries(
  readdirSync(dirname(fileURLToPath(import.meta.url)))
    .filter((f) => /(^e2e|\.e2e)\.ts$/.test(f))
    .map((file) => [file.replace(/(\.e2e)?\.ts$/, ""), { file }]),
);

/** У кого проверка из частей: общее имя зовёт их все */
export const GROUPS: Record<string, string[]> = {};

/** Делит проверку на части. Часть это строка «ЧАСТЬ: что проверяет», а нужны ей места или env, то запись.
 *  Имя части скрипт получает первым, папку для снимков вторым. Берёт часть из env или стоит на site.ts, где первым идёт
 *  адрес, а вторым папка: порядок пишем сами в args */
function split(name: string, title: string, parts: Record<string, string | Omit<Check, "file">>) {
  const { file } = CHECKS[name]!;
  delete CHECKS[name];
  GROUPS[name] = Object.keys(parts).map((part) => `${name}-${part}`);
  for (const [part, x] of Object.entries(parts)) {
    const more = typeof x === "string" ? { about: x } : x;
    const about = more.about && `${title}: ${more.about}`;
    CHECKS[`${name}-${part}`] = { file, args: (shots) => [part, shots], ...more, about };
  }
}

split("admin", "Страница хозяина", {
  flow: "вход, счёт, перезапуск",
  look: { about: "вид с месяцем чисел", seats: 2 },
  days: { about: "прошлые сутки", seats: 2 },
  bare: "почти пустая страница",
});
split("opener", "Опенинг", {
  start: { about: "кино с начала, пропуск, меню, лендинг и телефон", seats: 2 },
  film: { about: "кино целиком с песней и без неё", seats: 2 },
  song: "управление после лампы, перемотка",
});
split("e2e", "Эфир в браузере", {
  air: { about: "эфир и пульт", env: { PART: "1" }, args: (s) => [s] },
  host: { about: "Аркадий между песнями и обрыв связи", env: { PART: "2" }, args: (s) => [s] },
});
split("party", "Гости", {
  missions: { about: "тайные миссии", env: { PARTY_PART: "missions" }, args: (s) => [s] },
  awards: { about: "премия", env: { PARTY_PART: "awards" }, args: (s) => [s] },
});
split("moment", "«Особый момент»", {
  yes: "«Да» с голосом",
  back: "без голоса, «к музыке» с перезагрузками",
  again: "короткое «Да»",
});
split("mobile", "Весь вечер на одном телефоне", {
  phone: { about: "всё, кроме стыка", seats: 2 }, // Chrome и рядом Firefox
  seam: "переход песни с дорожки обратно на клип",
});
// Chrome здесь один, но экранов с клипами в нём столько, что с меньшим числом мест они душат соседей
split("lag", "Экраны при плохой связи", {
  fake: { about: "один экран, сервер поддельный", args: (s) => [s, "fake"], seats: 2 },
  pair: { about: "два экрана на настоящем сервере", args: (s) => [s, "pair"], seats: 3 },
});
split("mirrors", "Зеркало клипов", {
  guests: { about: "разные беды разом", seats: 3 },
  frozen: "замерла закачка",
  life: "умерло, вернулось, выключили",
});
split("swap", "Выкладка посреди вечера", {
  air: { about: "звук, полный экран, кнопки и пульт в Chrome", seats: 2 },
  fox: "то же в настоящем Firefox",
  wait: "игра, передача, короткая пауза и другое, посреди чего страницу не меняют",
  rest: "долгая пауза и телевизор, который проспал выкладку",
  telly: "телевизор, где звук разрешают каждому плееру отдельно",
  fail: "новая не открылась, отдали не ту, сервер упал, рубильники",
  back: "новая взяла плееры и не заиграла: они возвращаются. Нажатия, пока новая подключается",
  edge: "неудача в самый неудобный миг: эфир остаётся один и звучит",
});

Object.assign(CHECKS, {
  // Chrome и рядом Firefox, у витрины два Chrome с разными правилами звука
  music: { file: "music.e2e.ts", seats: 2 },
  slow: { file: "slow.e2e.ts", seats: 2 },
  lone: { file: "lone.e2e.ts", about: "Телевизор с одним видео: кино и песня после отрывков в игре", seats: 2 },
  stock: { file: "stock.e2e.ts", seats: 2 },
  // Два экрана с клипами в одном Chrome
  speech: { file: "speech.e2e.ts", about: "Аркадий договаривает: второй экран, перезапуск, обрыв записи", seats: 2 },
  vitrina: { file: "vitrina.e2e.ts", seats: 2 },
  // Только сервер и запросы
  budget: { file: "budget.e2e.ts", seats: 0 },
  drops: { file: "drops.e2e.ts", seats: 0 },
  dup: { file: "dup.e2e.ts", seats: 0 },
  guard: { file: "guard.e2e.ts", seats: 0 },
  leak: { file: "leak.e2e.ts", seats: 0 },
  // Модульные тесты, но долгие: в быстрой им не место, идут здесь через bun test
  ready: { file: "ready.spec.ts", about: "Запись полуночи: ready.ts готовит её из ролика", seats: 0 },
  // Настоящий сервер-помощник: отмена доходит до него через его же отсрочку в 5 секунд
  "links-home": { file: "links-home.spec.ts", about: "Клип через домашний компьютер: название, отмена", seats: 0 },
  // Два десятка python3 и настоящие сроки ответа: быстрее 5 секунд не бывает
  duty: { file: "duty.spec.ts", about: "Сторож и дежурство: deploy/watch.py и deploy/duty.py", seats: 0 },
  sms: { file: "sms.e2e.ts", args: (s) => ["talk", s] },
  "sms-stars": { file: "sms.e2e.ts", about: "СМС-чат: своё раньше чужих, избранное, админ", args: (s) => ["stars", s] },
  qr: { file: "qr.ts" },
  links: { file: "links.ts", about: "Клипы по ссылке: очередь и отказы, без сети", env: { OFFLINE: "1" } },
  helper: { file: "helper.e2e.ts", args: () => [], aside: "качает ролик из сети" },
  "links-live": { file: "links.ts", args: (s) => ["", s], aside: "качает ролик из сети" },
  "help-live": { file: "help-live.ts", args: () => ["--real"], aside: "тратит ключ модели" },
  "sms-live": { file: "sms-live.ts", args: () => [], aside: "тратит ключ модели" },
  load: { file: "load.ts", args: () => [], aside: "мерит процессор и память", seats: ALL },
  flood: { file: "flood.ts", args: () => [], aside: "мерит ответ под нагрузкой", seats: ALL },
  caddy: { file: "caddy.e2e.ts", args: () => [], aside: "нужен Docker" },
  side: { file: "side.e2e.ts", about: "Клип в обход больной связи, HTTP/2", args: () => [], aside: "нужен Docker" },
  "mirror-caddy": { file: "mirror-caddy.ts", args: () => [], aside: "нужен Docker" },
} satisfies Record<string, Check>);

export const NAMES = Object.keys(CHECKS).sort();

/** Общее имя это все его части, обычное это оно само, незнакомое ничего */
export const expand = (name: string): string[] =>
  Object.hasOwn(CHECKS, name) ? [name] : Object.hasOwn(GROUPS, name) ? GROUPS[name]! : [];
