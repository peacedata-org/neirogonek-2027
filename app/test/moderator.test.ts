import { expect, test, vi } from "bun:test";
import { moderator, quick, tidy, verdictOf } from "../server/moderator.ts";

const why = (text: string, name = "Гость") => quick(name, text);

test("обычные слова правила не трогают", () => {
  const fine = [
    "С наступающим! Аркадий Мандаринов, усы огонь",
    "Хлеб, мебель, учебник и ребёнок: всем по мандарину",
    "Не оскорблять рублями, художник худой, хуторок",
    "Ебург, с Новым годом!",
    "31.12.2026 в 23:59 загадать желание",
    "Поезд ушёл, подстрахуй. Психую из-за салата",
    "Скипидар, команда, мандат, сучок, Дебаты, колебания",
    "ураааа! ну наконец-то",
    "В 2027 худею. С первого. Февраля",
    "Тула, привет. Рузаевка тоже",
    "а я и ты и мы",
    "верните пульт.я всё вижу",
    "Всем тевирп",
    "Всем привет эщкере в новом году",
    "С Новым годоооооооооом уряяяяяяяяяя",
    "ахахахахахахахаха",
  ];
  for (const x of fine) expect([x, why(x)]).toEqual([x, null]);
});

test("мат виден и в маскировке", () => {
  const bad = [
    "иди на хуй",
    "ну ты и сyкa",
    "x у й вам",
    "х.у.й",
    "пиииздец",
    "п*здец какой-то",
    "охуеть",
    "ёбаный салат",
    "блять",
    "3аебали",
    "pizdec",
    "НАХУЙ всё",
  ];
  for (const x of bad) expect([x, why(x)]).toEqual([x, "rude"]);
  expect(quick("Х", "уй вам")).toBeNull(); // такое ловит нейросеть: ей даём и подпись, и текст
  expect(quick("сука", "с Новым годом")).toBe("rude");
});

test("какашки, сиськи и письки не проходят, а похожие слова проходят", () => {
  const bad = [
    "Ты какашка",
    "КАКАШКИ всем",
    "кaкaшкa",
    "какааааашка",
    "к а к а ш к а",
    "кот накакал под ёлку",
    "покакать бы",
    "сиськи!",
    "сисечки",
    "покажи сиську",
    "писька",
    "пиписька",
    "много писек",
    "писюн",
    "титьки",
    "жопа",
    "дед пёрнул",
    "кто пердит",
    "говняный салат",
    "дерьмо",
    "засранцы",
    "обоссался",
    "kakashka",
    "siski piski",
  ];
  for (const x of bad) expect([x, why(x)]).toEqual([x, "rude"]);
  expect(quick("Какашка", "с Новым годом")).toBe("rude");
  const fine = [
    "какао с зефиром, какая красота",
    "Аркадий, кака же так",
    "какаду, показал, наказали, скакали",
    "система, сисадмин и сосиски",
    "Си Си Кетч, сестрички",
    "письмо Деду Морозу: пишите, писатель, писк, песик",
    "ссылка, ссора, рассада",
    "сражение, сразу, сравнили, страна",
    "передал, перец, передник, Пермь",
    "титры, титан, Титаник",
    "Говард, Гавана, Гавриил",
    "жор, Жора, Джоплин",
    "пень, Пенелопа, вагон",
  ];
  for (const x of fine) expect([x, why(x)]).toEqual([x, null]);
});

test("«соси» отбиваем сами, если речь не о сладком", () => {
  const bad = [
    "Соси",
    "соси!",
    "СОСИТЕ",
    "ну и сосите все",
    "отсоси",
    "отсосите",
    "пососи",
    "пососите мою",
    "саси",
    "атсаси",
    "cocи",
    "cocu",
    "c0си",
    "sosi",
    "с о с и",
    "с.о.с.и",
    "сосиииии",
    "ссооссии",
    "соси-ка",
    "соси петушка", // не на палочке
    "соси, конфетти", // её не сосут
  ];
  for (const x of bad) expect([x, why(x)]).toEqual([x, "retort"]);
  expect(quick("Соси", "с Новым годом")).toBe("retort");
  // Буквы по одной не склеиваются с инициалом в подписи и с предлогом после запятой
  expect(quick("Иван К.", "с о с и")).toBe("retort");
  expect(quick("Иван К.", "х у й")).toBe("rude");
  for (const x of ["с о с и, с Новым годом", "с.о.с.и. С праздником", "c0cu"])
    expect([x, why(x)]).toEqual([x, "retort"]);
  const sweet = [
    "соси чупачупс",
    "соси чупа-чупс",
    "Сосите ЧУПА ЧУПС",
    "соси чyпa чyпc", // латиница вместо части букв
    "соси чупик",
    "соси chupa chups",
    "соси леденец",
    "пососи леденцы, горло пройдёт",
    "сосите карамельки",
    "пососи конфетку",
    "соси конфетину",
    "соси петушок на палочке",
  ];
  for (const x of sweet) expect([x, why(x)]).toEqual([x, null]);
  for (const x of ["конфетти летят, соси", "конфети, соси"]) expect([x, why(x)]).toEqual([x, "retort"]);
  expect(quick("Чупа-чупс", "соси меня")).toBeNull();
  const fine = [
    "сосиски и сосисочки",
    "соседи, сосед Иосиф",
    "сосна, сосульки, соски",
    "насос и пылесос",
    "Сосо, Сосо Павлиашвили",
    "кот сосёт лапу",
    "хватит сосать леденец",
    "сос, помогите",
  ];
  for (const x of fine) expect([x, why(x)]).toEqual([x, null]);
  // Мат рядом важнее, и сладкое его не прикрывает
  for (const x of ["соси хуй", "соси, сука", "соси чупа-чупс, сука"]) expect([x, why(x)]).toEqual([x, "rude"]);
});

test("обзывательства не проходят и про себя: подписаться можно чужим именем", () => {
  const bad = [
    "Я дурак",
    "я дурак, забыл горошек",
    "Я ДУРАААК",
    "я д у р а к",
    "я дypaк",
    "сам дурак",
    "Я лох",
    "я полная дура",
    "мы идиоты",
    "Я козёл",
    "я старый козел",
    "я дуракъ",
    "я дурак1",
    "я дурок",
    "я дурак, Лох-Несс",
    "Иван-дурак, а ты лох",
  ];
  for (const x of bad) expect([x, quick("Лёша", x)]).toEqual([x, "mean"]);
  expect(quick("Дурак", "с Новым годом")).toBe("mean");
  const fine = [
    "играем в дурака, проигравший моет посуду",
    "дед научил всех играть в подкидной дурак",
    "Давайте сыграем в «Дурак»",
    "На ёлке я козёл, а брат волк",
    "включите Не валяй дурака, Америка",
    "включите Дурак и молния",
    "смотрим сказку про Ивана-дурака и Иванушку дурачка",
    "Иван-дурак и Емеля-дурак передают привет",
    "Лох-Несс и лохматый кот",
    "дурачимся всей семьёй",
    "каждой твари по паре",
    "чмоки всем, чмок",
    "волк, козёл и коза на ёлке",
    "я козлёнок, я умею считать до десяти",
    "Родина-уродина, споём ДДТ",
  ];
  for (const x of fine) expect([x, why(x)]).toEqual([x, null]);
});

test("слово, разбитое пробелом или написанное наоборот, складываем обратно", () => {
  const mean = [
    "Лёша ло х",
    "Лёша л ох",
    "Лёша ло x",
    "Лёша, ты л.о х",
    "ло-х Лёша",
    "лооо х",
    "ду рак ты",
    "ло хушка",
    "lo h",
    "Лёша хол",
    "аруд ты",
  ];
  for (const x of mean) expect([x, why(x)]).toEqual([x, "mean"]);
  expect(quick("Ло х", "с Новым годом")).toBe("mean");
  for (const x of ["Лёша лоx, шучу", "Лёша лошapa", "Паша к озел"]) expect([x, why(x)]).toEqual([x, "mean"]);
  for (const x of ["со си", "от со си те"]) expect([x, why(x)]).toEqual([x, "retort"]);
  const rude = [
    "на х уй",
    "х уй",
    "су ка",
    "бл ять",
    "пиз дец",
    "жо па",
    "му дак",
    "за е бал",
    "сись ки",
    "йух вам",
    "акшакак",
  ];
  for (const x of rude) expect([x, why(x)]).toEqual([x, "rude"]);
  const fine = [
    "иди от окна, простудишься",
    "Лох-Несс передаёт привет",
    "что ж опять салат, ну и ладно",
    "кто ж откажется, а я и не против",
    "плохо, хорошо, ох и ах",
    "до утра, а то и до обеда",
    "у рода Ивановых праздник",
    "писк и визг, да ура же",
    "Е роцк, пепе шнейне",
    "ну ка, дай ка ту песню",
    "с саней упал, с салом пришёл",
    "алло, хорошего вечера",
    "ло ло ло, ха ха ха",
    "Золушка, это ее бал",
    "Укус комара зимой",
    "волк коз ел, а коза его",
    "включите Си Си Кетч!",
    "холл, холод и Холли",
    "тевирп, модог мывон с",
    "гав но я кот",
    "Всем шлю ха-ха и обнимашки!",
    "Повесь шар на сук и загадай желание",
    "Я б ля-минор сыграл",
    "ну что ж опа, полночь",
    "сколько коз ёл у вас во дворе",
  ];
  for (const x of fine) expect([x, why(x)]).toEqual([x, null]);
});

test("ссылки, ники и телефоны не проходят", () => {
  const links = [
    "заходи на site.ru",
    "https://ya.ru",
    "t.me/abc",
    "пиши @vasya",
    "ёлки точка ру",
    "мой-сайт.рф",
    "a@b.ru",
    "телеграм: vasya",
    "example (dot) com",
    "WWW.SALAT",
  ];
  for (const x of links) expect([x, why(x)]).toEqual([x, "link"]);
  expect(quick("site.ru", "привет всем")).toBe("link");
  for (const x of ["звоните 8 (900) 123-45-67", "+79001234567", "карта 2200 1234 5678 9010"])
    expect(why(x)).toBe("private");
});

test("пустое", () => {
  expect(why("!!!")).toBe("empty");
  expect(why("аааааааааааааа")).toBeNull(); // хочется покричать, почему бы и нет
});

test("чистим невидимое и длинное", () => {
  expect(tidy("  при\u200bвет\u202e   мир 🎄 ", 100)).toBe("привет мир");
  expect(tidy("<b>мама</b>", 100)).toBe("bмама/b");
  expect(tidy("я".repeat(500), 100)).toHaveLength(100);
  expect(tidy({ a: 1 }, 100)).toBe("");
});

test("пропускаем только точное ok", () => {
  expect(verdictOf('{"verdict":"ok"}')).toBe("ok");
  expect(verdictOf('{"verdict":"mean"}')).toBe("mean");
  expect(verdictOf('{"verdict":"private"}')).toBe("private");
  for (const x of [
    "ok",
    "",
    '{"verdict":"OK!"}',
    '{"verdict":"constructor"}',
    '{"verdict":["ok"]}',
    '{"answer":"ok"}',
    "Сообщение хорошее",
  ])
    expect(verdictOf(x)).toBe("hack");
});

test("после отказа за грубость спрашиваем и о повторе, отдельно от самого сообщения", async () => {
  const before = [
    { why: "rude", said: "Оля: сам такой" },
    { why: "mean", said: "Оля: Лёша лох" },
  ] as const;
  const cases: [was: boolean, verdict: string, again: string, out: string | null][] = [
    [false, "ok", "yes", "ok"], // отказов не было: про повтор не спрашиваем
    [true, "ok", "no", "ok"],
    [true, "ok", "yes", "mean"], // причина от последнего отказа
    [true, "ad", "yes", "ad"],
    [true, "ok", "не знаю", null], // не по форме: непроверенное не выходит
  ];
  try {
    for (const [was, verdict, again, out] of cases) {
      const sent: unknown[] = [];
      vi.stubGlobal("fetch", (_: string, init: RequestInit) => {
        const { messages } = JSON.parse(String(init.body)) as { messages: { content: string }[] };
        const what = JSON.parse(messages[1]!.content) as { refused?: string[] };
        sent.push(what);
        const content = JSON.stringify({ verdict: what.refused ? again : verdict });
        return Promise.resolve(Response.json({ choices: [{ message: { content } }] }));
      });
      const judge = moderator({ LLM_BASE_URL: "http://x", LLM_API_KEY: "k", LLM_MODERATOR: "judge" });
      expect<unknown[]>([again, await judge("Оля", "привет", was ? [...before] : [])]).toEqual([again, out]);
      const repeat = { refused: ["Оля: сам такой", "Оля: Лёша лох"], message: "Оля: привет" };
      expect(sent).toEqual([{ name: "Оля", text: "привет" }, ...(was ? [repeat] : [])]);
    }
  } finally {
    vi.unstubAllGlobals();
  }
});

test("«не понял» переспрашиваем один раз и вдумчивее, остальные отказы сразу", async () => {
  const cases: [answers: string[], verdict: string, efforts: string[]][] = [
    [["ok"], "ok", ["low"]],
    [["hack", "ok"], "ok", ["low", "medium"]],
    [["hack", "rude"], "rude", ["low", "medium"]],
    [["hack", "hack", "ok"], "hack", ["low", "medium"]],
    [["мимо", "ok"], "ok", ["low", "medium"]],
    [["rude", "ok"], "rude", ["low"]],
    [["politics", "ok"], "politics", ["low"]],
  ];
  try {
    for (const [answers, verdict, efforts] of cases) {
      const asked: string[] = [];
      vi.stubGlobal("fetch", (_: string, init: RequestInit) => {
        asked.push((JSON.parse(String(init.body)) as { reasoning_effort: string }).reasoning_effort);
        const content = JSON.stringify({ verdict: answers[asked.length - 1] });
        return Promise.resolve(Response.json({ choices: [{ message: { content } }] }));
      });
      const judge = moderator({ LLM_BASE_URL: "http://x", LLM_API_KEY: "k", LLM_MODERATOR: "judge" });
      expect<unknown[]>([answers, await judge("Влад ис лав", "Всем любви!"), asked]).toEqual([
        answers,
        verdict,
        efforts,
      ]);
    }
  } finally {
    vi.unstubAllGlobals();
  }
});
