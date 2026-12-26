import { expect, test } from "vite-plus/test";
import { ties } from "../server/ties.ts";

const song = (artist: string, year: number | null) => ({ id: artist, artist, title: "Песня", year }) as never;
const years = { Певец: { born: 1975 }, Группа: { since: 1981 } };

test("связи по годам считает сервер", () => {
  expect(ties(song("А", 1990), song("Б", 1990), years)).toEqual(["обе песни одного года, 1990"]);
  expect(ties(song("А", 1975), song("Певец", 1990), years)[0]).toContain("в том же году родился Певец");
  expect(ties(song("Певец", 2003), song("А", 1983), years)).toEqual([
    "когда вышла следующая (1983 год), исполнителю Певец в тот год исполнилось 8",
  ]);
  expect(ties(song("А", 1970), song("Группа", 1984), years)[0]).toContain("Группа ещё не было");
});

test("года нет или связи нет: молчим", () => {
  expect(ties(song("А", null), song("Певец", 2003), years)).toEqual([]);
  expect(ties(song("А", 1999), song("Б", 2003), years)).toEqual([]);
});
