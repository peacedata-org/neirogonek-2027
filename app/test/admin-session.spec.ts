import { expect, test } from "bun:test";
import { ticket, valid } from "../server/admin.ts";
import { DAY } from "../server/pulse.ts";

test("сессия хозяина действует 30 дней и прекращается при смене ключа", () => {
  const now = Date.UTC(2026, 11, 23);
  const key = crypto.randomUUID();
  const cookie = ticket(key, now);
  expect(valid(key, cookie, now)).toBe(true);
  expect(valid(key, cookie, now + 30 * DAY - 1)).toBe(true);
  expect(valid(key, cookie, now + 30 * DAY)).toBe(false);
  expect(valid(crypto.randomUUID(), cookie, now)).toBe(false);
});
