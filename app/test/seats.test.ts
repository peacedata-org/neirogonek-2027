import { expect, test } from "vite-plus/test";
import { type Door, seats, STUDIO } from "../server/limits.ts";

const now = 10 * STUDIO.idle;
const door = (who: string, ago: number, on = false): Door => ({ who, at: now - ago, on });

test("место занимают начатые вечера и те, что открыли недавно", () => {
  const doors = [door("a", STUDIO.idle * 5, true), door("a", 1000), door("b", STUDIO.idle + 1)];
  expect(seats(doors, "a", now)).toEqual({ taken: 2, unlit: 1 });
});

test("за одним адресом считаем только не начатые вечера", () => {
  const doors = [...Array(30).fill(door("район", 1000, true)), ...Array(5).fill(door("район", 1000))] as Door[];
  expect(seats(doors, "район", now).unlit).toBe(5);
  expect(seats(doors, "сосед", now).unlit).toBe(0);
});
