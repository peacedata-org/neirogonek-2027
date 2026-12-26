import { expect, test } from "vite-plus/test";
import artists from "../artists.json";
import { ties } from "../server/ties.ts";

const song = (artist: string, year: number | null) => ({ id: artist, artist, title: "Песня", year }) as never;
const years = { Певец: { born: 1975 }, Группа: { since: 1981 } };

test("связи по годам считает сервер", () => {
  expect(ties(song("А", 1990), song("Б", 1990), years)).toEqual(["обе песни одного года, 1990"]);
  expect(ties(song("А", 1975), song("Певец", 1990), years)[0]).toContain("год рождения исполнителя Певец");
  expect(ties(song("Певец", 2003), song("А", 1983), years)).toEqual([
    "когда вышла следующая (1983 год), исполнителю Певец в тот год исполнилось 8",
  ]);
  expect(ties(song("А", 1970), song("Группа", 1984), years)[0]).toContain("Группа ещё не было");
});

test("года нет или связи нет: молчим", () => {
  expect(ties(song("А", null), song("Певец", 2003), years)).toEqual([]);
  expect(ties(song("А", 1999), song("Б", 2003), years)).toEqual([]);
});

test("разница в годах склоняется", () => {
  const gap = (from: number, to: number) => ties(song("А", from), song("Б", to), years)[0];
  expect(gap(1980, 2011)).toContain("между песнями 31 год:");
  expect(gap(1980, 2012)).toContain("между песнями 32 года:");
  expect(gap(1980, 2005)).toContain("между песнями 25 лет:");
  expect(gap(1911, 2022)).toContain("между песнями 111 лет:");
});

test("о певице не говорим в мужском роде", () => {
  const born = { Певица: { born: 1976 } };
  for (const year of [1970, 1976]) {
    const [line] = ties(song("А", year), song("Певица", 1990), born);
    expect(line).toContain("Певица");
    expect(line).not.toContain("родился");
  }
});

test("у артиста одно из двух: год рождения или год создания группы", () => {
  for (const [name, info] of Object.entries(artists)) {
    const [[key, year], ...rest] = Object.entries(info) as [[string, number], ...unknown[]];
    expect(rest, name).toEqual([]);
    expect(["born", "since"], name).toContain(key);
    expect(Number.isInteger(year) && year > 1900 && year < 2027, name).toBe(true);
  }
});
