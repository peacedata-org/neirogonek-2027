import { rmSync } from "node:fs";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { served } from "./served.ts";

let site: Awaited<ReturnType<typeof served>>;
beforeAll(async () => {
  site = await served({ clips: ["fkOtn_o4XNU"] });
}, 20_000); // внутри ffmpeg и запуск сервера, а рядом идут сборка и остальные тесты
afterAll(() => site?.stop());

test("пульт меняет громкость телевизора через /live, сервер видит клип", async () => {
  const room = "test-live-room-1";
  const tv = await site.tv(room);
  const remote = await site.remote(room, "phone-of-anna-01");
  remote.send({ do: { a: "vol", x: 35 } });
  await tv.until((v) => v.vol === 35);
  expect(tv.view().vol).toBe(35);
  expect((await site.admin()).probe).toContain("fkOtn_o4XNU");
  remote.close();
  tv.close();
});

test("перезапуск сервера посреди перебивки: экран возвращается к той же реплике, а «договорил» её заканчивает", async () => {
  const room = "test-live-break1";
  const tv = await site.tv(room);
  tv.send({ do: { a: "ok" } });
  await tv.until((v) => v.on);
  const { n } = tv.view();
  let pos = 150;
  const near = setInterval(() => tv.send({ tv: { n, pos: (pos += 0.2), dur: 200, near: true } }), 200);
  await tv.until((v) => v.intro).finally(() => clearInterval(near));
  const { say, sayn } = tv.view();
  await site.restart();
  const [back, remote] = [await site.tv(room), await site.remote(room, "phone-of-anna-01")];
  expect(back.view()).toMatchObject({ intro: true, say, sayn });
  back.send({ do: { a: "said", x: sayn } });
  await back.until((v) => !v.intro);
  await remote.until((v) => !v.intro);
  expect([back.view().say, remote.view().say]).toEqual([say, null]);
  for (const x of [tv, back, remote]) x.close();
}, 15_000);

test("/tips ведёт на страницу донатов, ссылка меняется без перезапуска, а без неё открывается сайт", async () => {
  const file = `${site.data}/tips.txt`;
  const leads = async () => {
    const r = await fetch(`${site.base}/tips`, { redirect: "manual" });
    expect(r.status).toBe(302);
    expect(r.headers.get("cache-control")).toBe("no-store");
    return r.headers.get("location");
  };
  try {
    expect(await leads()).toBe("/");
    await Bun.write(file, "https://pay.cloudtips.ru/p/abc123\n");
    expect(await leads()).toBe("https://pay.cloudtips.ru/p/abc123");
    await Bun.write(file, "https://pay.cloudtips.ru/p/other\r\n");
    expect(await leads()).toBe("https://pay.cloudtips.ru/p/other");
    for (const bad of ["", "потом впишу", "http://pay.cloudtips.ru/p/abc123", "javascript:alert(1)"]) {
      await Bun.write(file, bad);
      expect(await leads(), bad).toBe("/");
    }
  } finally {
    rmSync(file, { force: true });
  }
});
