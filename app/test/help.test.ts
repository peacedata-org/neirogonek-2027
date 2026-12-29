import { expect, test } from "vite-plus/test";
import { existsSync, globSync, readFileSync } from "node:fs";
import { HELP, TOPICS } from "../help.ts";
import { parseAnswer } from "../server/brain.ts";
import { type Aid, assignment, chosen, first, type Now, pickTopics, spoken, UNKNOWN } from "../server/help.ts";
import { paths } from "../web/paths.ts";

/** Как пишут люди: без знаков, с опечатками, кто как умеет */
const ASKED: [string, string][] = [
  ["где поменять песню", "sleduyushchaya"],
  ["как переключить песню", "sleduyushchaya"],
  ["как перелючить писню", "sleduyushchaya"],
  ["надоела песня, как включить другую", "sleduyushchaya"],
  ["включи следующую песню", "sleduyushchaya"],
  ["как подключить телефон", "telefon-pult"],
  ["как подключть тилефон", "telefon-pult"],
  ["внук хочет тоже пульт, как подключить второй телефон", "telefon-pult"],
  ["где qr код", "telefon-pult"],
  ["камера не читает код", "kod"],
  ["какой пароль вводить", "kod"],
  ["нет звука", "zvuk"],
  ["Нету звука!!", "zvuk"],
  ["звук пропал", "zvuk"],
  ["ничего не слышно", "zvuk"],
  ["как сделать погромче", "gromkost"],
  ["как убавить громкость", "gromkost"],
  ["как заказать песню", "zakaz"],
  ["где найти песню", "zakaz"],
  ["хочу поставить песню", "zakaz"],
  ["как вставить свою ссылку с ютуба", "ssylka"],
  ["моей песни нет в списке что делать", "ssylka"],
  ["как убрать субтитры", "slova"],
  ["слова отстают от песни, что делать", "slova"],
  ["где тут игры", "igry"],
  ["как начать игру", "igry"],
  ["как выйти из игры", "igry"],
  ["Как тебя выключить?", "tiho"],
  ["аркадий тихо", "tiho"],
  ["как сделать чтобы ты не болтал между песнями", "tiho"],
  ["как поставить на паузу", "pauza"],
  ["кнопки не нажимаются", "ne-nazhimaetsya"],
  ["пульт не работает", "ne-nazhimaetsya"],
  ["как включить второй телевизор", "vtoroy-televizor"],
  ["как включить куранты", "polnoch"],
  ["что будет в полночь", "polnoch"],
  ["можно посмотреть обращение президента?", "polnoch"],
  ["как выбрать настроение", "nastroenie"],
  ["как сделать без рэпа", "nastroenie"],
  ["хотим только новогодние песни", "nastroenie"],
  ["что такое кнопка на тв", "tishina"],
  ["как включить мы едим", "my-edim"],
  ["как стереть память", "pamyat"],
  ["что ты о нас помнишь", "pamyat"],
  ["все тормозит", "tormozit"],
  ["почему клип не грузится", "tormozit"],
  ["пишет нет связи", "svyaz"],
  ["написано студия полна", "studiya-polna"],
  ["как открыть на весь экран", "ves-ekran"],
  ["как смотреть клип в окошке", "okoshko"],
  ["как включить караоке", "karaoke"],
  ["где получить тайное задание", "missii"],
  ["как прислать новость", "novosti"],
  ["как добавить свой вопрос", "svoi-voprosy"],
  ["можно без телевизора смотреть", "na-telefone"],
  ["куда нажимать", "vkladki"],
  ["как этим пользоваться", "vkladki"],
  ["почему часы врут", "chasy"],
  ["нужно ли скачивать приложение", "ustanovka"],
  ["куда пожаловаться", "napisat-nam"],
  ["как перемотать песню", "peremotka"],
  ["как убрать песню из очереди", "ochered"],
  ["аркаша, а как песню сменить то", "sleduyushchaya"],
  ["чё делать если звука нет", "zvuk"],
  ["где кнопка пауза", "pauza"],
  ["как дочке свой телефон подключить", "telefon-pult"],
  ["не могу найти Пугачеву", "zakaz"],
  ["как включить Высоцкого", "zakaz"],
  ["у нас другая песня нужна, где искать", "zakaz"],
  ["а можно убрать этот текст внизу", "slova"],
  ["слишком громко, как сделать потише", "gromkost"],
  ["помоги, ничего не нажимается", "ne-nazhimaetsya"],
  ["как закончить эту игру", "igry"],
  ["как вернуться к песням", "my-edim"],
  ["куда вводить код", "kod"],
  ["телефон не подключается к телевизору", "telefon-pult"],
  ["где посмотреть пароль", "kod"],
  ["как позвать ещё гостей", "telefon-pult"],
  ["где гости", "vkladki"],
  ["как мне сделать предложение любимой", "osobyy-moment"],
  ["как отменить песню которую я заказал", "ochered"],
  ["нажал на тв и всё пропало", "tishina"],
  ["как включить кошку", "my-edim"],
  ["что делает кнопка прошептать", "prosheptat"],
  ["как добавить клип с рутуба", "ssylka"],
  ["экран черный что делать", "tormozit"],
  ["видео зависло", "tormozit"],
  ["где настройки", "vkladki"],
  ["не вижу где меню", "vkladki"],
  ["как поменять команду", "igry"],
  ["можно ли смотреть с айфона", "na-telefone"],
  ["как выключить песни на английском", "nastroenie"],
  ["эфир не на весь экран", "ves-ekran"],
  ["нас выкинуло", "svyaz"],
  ["как удалить то что ты запомнил про меня", "pamyat"],
  ["как играть в кино наоборот", "kino"],
  ["кто ставит очки", "igry"],
  ["как связаться с разработчиками", "napisat-nam"],
  ["песня не нравится, дальше", "sleduyushchaya"],
  ["перемотай на припев, как это", "peremotka"],
  ["включи русские песни", "zakaz"],
  ["как переставить на другой телевизор", "pereezd"],
  ["как начать новый вечер", "novyy-vecher"],
  ["как сбросить вечер", "novyy-vecher"],
  ["как вернуть прошлый вечер", "novyy-vecher"],
  ["ребенок всё стёр что делать", "novyy-vecher"],
  ["как начать всё сначала", "novyy-vecher"],
];
/** Обычный разговор. Половина нарочно задевает слова из справки */
export const CHAT = [
  "Расскажи короткий новогодний анекдот.",
  "Скажи тост для нашей компании.",
  "Скажи пару слов про песню, которая сейчас играет.",
  "Поздравь нас всех с наступающим.",
  "Предложи нам шуточное задание на одну минуту, без реквизита.",
  "Сделай шуточное предсказание на две тысячи двадцать седьмой год.",
  "Как тебя зовут?",
  "Почему ты лысый?",
  "Сколько тебе лет?",
  "Какая у тебя любимая песня?",
  "Ты любишь караоке?",
  "Вера печёт пирог, запомни",
  "Бабушке подарили новый телефон",
  "Кто победит в битве, Оливье или Шуба?",
  "Мы едим оливье, а ты?",
  "Соня очень красивая кошка",
  "Как приготовить оливье?",
  "Где живёт Дед Мороз?",
  "Что подарить маме на Новый год?",
  "У нас игра закончилась ничьей",
  "Какой фильм посмотреть с детьми?",
  "Папа поёт громче телевизора",
  "Не грусти, усы у тебя отличные",
  "Почему снег белый?",
  "Мама спрашивает, ты женат?",
  "Спой нам что-нибудь",
  "привет",
  "ты классный ведущий",
  "как дела у мамы",
  "кто убил кенни",
  "какой сегодня день",
  "сколько осталось до нового года",
  "что такое любовь",
  "поздравь бабушку Нину с юбилеем",
  "нам нравится эта песня!",
  "можно я тебя обниму?",
  "у меня закончилось шампанское, что делать",
  "ты робот?",
  "почему в студии картон",
  "где ты купил такую бабочку",
  "расскажи про свою карьеру",
  "как правильно чистить мандарины",
  "спасибо, было весело",
  "хочу спать",
  "папа заснул в салате",
  "нет, Аркадий, вы не правы",
  "какие планы на следующий год",
  "ты нас видишь?",
  "Коля играет на гитаре",
  "кто твой любимый актёр",
  "помоги выбрать имя коту",
  "мы вчера ходили на каток, было весело",
  "что наденешь на бал",
  "скажи тост за друзей на другом конце страны",
  "открывай шампанское",
  "включи свет в студии",
];

test("вопросов и обычных реплик достаточно", () => {
  expect(ASKED.length).toBeGreaterThanOrEqual(40);
  expect(CHAT.length).toBeGreaterThanOrEqual(20);
});
test("живой вопрос находит свою тему", () => {
  const wrong = ASKED.flatMap(([text, id]) => {
    const got = pickTopics(text).map((t) => t.id);
    return got[0] === id ? [] : [`${text}: ${got.join(", ") || "ничего"} вместо ${id}`];
  });
  expect(wrong).toEqual([]);
});
test("обычный разговор справку не зовёт", () => {
  expect(CHAT.flatMap((x) => pickTopics(x).map((t) => `${x}: ${t.id}`))).toEqual([]);
});

const text = (t: (typeof TOPICS)[number]) =>
  [t.a, t.solo ?? "", ...(t.steps ?? []), ...(t.more ?? []), ...(t.keys ?? []).flat()].join("\n");
test("темы целые: якоря, ссылки, показы и дороги к кнопкам на месте", () => {
  const ids = TOPICS.map((t) => t.id);
  expect(new Set(ids).size).toBe(ids.length);
  const scenes = readFileSync("web/help/scenes.ts", "utf8");
  const bad: string[] = [];
  for (const t of TOPICS) {
    for (const [, to] of text(t).matchAll(/\]\(#([^)]*)\)/g)) if (!ids.includes(to!)) bad.push(`${t.id}: ссылка ${to}`);
    if (t.show && !(paths(true)[t.show] && paths(false)[t.show])) bad.push(`${t.id}: дорога ${t.show}`);
    if (t.scene && !new RegExp(`^  ${t.scene}: `, "m").test(scenes)) bad.push(`${t.id}: показ ${t.scene}`);
    if (t.film && !(existsSync(`web/guide/${t.film}.mp4`) && existsSync(`web/help/film-${t.film}.webp`)))
      bad.push(`${t.id}: ролик ${t.film}`);
    for (const a of [t.a, t.solo ?? ""])
      if (a.length > 230 || /[*[\]#]|https?:/.test(a)) bad.push(`${t.id}: краткий ответ не для голоса, ${a.length}`);
    if (/—/.test(text(t))) bad.push(`${t.id}: длинное тире`);
  }
  expect(bad).toEqual([]);
});

/** Выделено звёздочками, но это не подпись в файлах: адреса, клавиши, примеры и подписи, собранные из частей */
const FREE = /dorblustudio|^Заказ \d$/;
test("кнопки в справке называются так же, как на пульте", () => {
  const files = ["web/*.html", "web/*.ts", "web/parts/*.ts", "server/**/*.ts", "tiles.ts"].flatMap((g) => globSync(g));
  const real = files
    .filter((f) => !/help|paths\.ts|aid\.ts/.test(f))
    .map((f) => readFileSync(f, "utf8"))
    .join("\n");
  const names = `${real}\n${real.replace(/<[^>]*>/g, " ")}`.replace(/\s+/g, " ").toLowerCase();
  const lost = TOPICS.flatMap((t) =>
    [...text(t).matchAll(/\*([^*]+)\*/g)]
      .map((m) => m[1]!)
      .filter((x) => !FREE.test(x) && !names.includes(x.toLowerCase()))
      .map((x) => `${t.id}: ${x}`),
  );
  expect(lost).toEqual([]);
});

const now: Now = { on: true, mode: "clip", paused: false, mute: false, doing: "", solo: false, tvs: 1 };
const aid = (said: string, more: Partial<Now> = {}): Aid => ({ topics: pickTopics(said), now: { ...now, ...more } });
test("подсказка учитывает, что сейчас в эфире", () => {
  const [next] = pickTopics("где поменять песню");
  expect(first(next!, now)).toBe("");
  expect(first(next!, { ...now, on: false })).toContain("Поехали");
  expect(first(next!, { ...now, on: false, solo: true })).toContain("Включить эфир");
  expect(first(next!, { ...now, paused: true })).toContain("пауза");
  expect(first(next!, { ...now, mode: "game" })).toContain("идёт игра");
  expect(spoken(aid("нет звука", { mute: true }))).toContain("Без звука");
  expect(spoken(aid("нет звука", { mode: "tv", solo: true }))).toContain("Тишина");
});
test("модели уходит короткая записка, адреса в ней нет", () => {
  for (const [said] of ASKED) {
    const note = assignment(aid(said));
    expect(note.length, said).toBeLessThan(4500);
    expect(note).not.toMatch(/https?:|\/help/);
  }
  expect(assignment({ topics: [UNKNOWN], now })).toContain("такой темы нет");
});
test("номер темы от модели сверяем со списком", () => {
  const a = aid("нет звука");
  expect(parseAnswer('{"say":"Так","remember":[],"help":" zvuk "}').help).toBe("zvuk");
  expect(parseAnswer('{"say":"Так","remember":[],"help":null}').help).toBeNull();
  expect("help" in parseAnswer('{"say":"Так","remember":[],"help":7}')).toBe(false);
  expect(chosen(a, "zvuk")?.id).toBe("zvuk");
  expect(chosen(a, "../etc")?.id).toBe("zvuk");
  expect(chosen(a, undefined)?.id).toBe("zvuk");
  expect(chosen(a, null)).toBeNull();
});
