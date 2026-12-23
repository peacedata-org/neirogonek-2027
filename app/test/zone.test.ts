import { afterEach, expect, test, vi } from "vite-plus/test";

afterEach(() => vi.restoreAllMocks());

async function guest(zone: string, offset: number) {
  vi.resetModules();
  vi.spyOn(Date.prototype, "getTimezoneOffset").mockReturnValue(offset);
  const options = { timeZone: zone } as Intl.ResolvedDateTimeFormatOptions;
  vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue(options);
  return (await import("../web/zone.ts")).zone;
}

test("время берём у гостя, а если браузер его прячет, подскажет сервер", async () => {
  expect(await guest("Asia/Yekaterinburg", -300)).toBe("300");
  expect(await guest("Europe/London", 0)).toBe("0");
  expect(await guest("UTC", 0)).toBe("");
  expect(await guest("Atlantic/Reykjavik", 0)).toBe("");
});
