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
