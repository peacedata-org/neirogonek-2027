import { expect, test } from "vite-plus/test";
import { quick, tidy, verdictOf } from "../server/moderator.ts";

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
  // Что рядом с именем, модель пишет для себя, решает только verdict
  expect(verdictOf('{"near":"место","verdict":"ok"}')).toBe("ok");
  expect(verdictOf('{"near":"ok","verdict":"private"}')).toBe("private");
  for (const x of [
    "ok",
    "",
    '{"verdict":"OK!"}',
    '{"verdict":"constructor"}',
    '{"verdict":["ok"]}',
    '{"near":"ok"}',
    "Сообщение хорошее",
  ])
    expect(verdictOf(x)).toBe("hack");
});
