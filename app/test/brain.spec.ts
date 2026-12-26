import { expect, test } from "bun:test";
import { Brain, parseAnswer, plain } from "../server/brain.ts";
import { readable } from "../server/voice.ts";

const song = (artist: string, title: string) => ({ id: `${artist} — ${title}`, artist, title }) as never;

test("без модели подводка не заканчивается на названии следующей песни", async () => {
  const pair = { prev: song("Кто-то", "Первая"), next: song("Другой", "Вторая") };
  expect(await new Brain({}).between(pair, [], [])).toBeNull();
  for (let i = 0; i < 20; i++) {
    const text = plain(pair);
    const rest = text.split("Другой, «Вторая».")[1];
    expect(rest!.trim().length).toBeGreaterThan(20);
  }
});

test("ударения и метки голоса на экран не попадают", () => {
  expect(readable("Мишел Тело\u0301, <short pause> ёлка и чай.")).toBe("Мишел Тело, ёлка и чай.");
});

test("перебивку модель пишет кусками, в эфир идёт целиком", () => {
  const raw = JSON.stringify({
    ideas: ["а", "б"],
    say: ["Полез за звездой.", "Высоко!", "Держите цветок."],
    remember: [],
  });
  expect(parseAnswer(raw, 500).say).toBe("Полез за звездой. Высоко! Держите цветок.");
});
