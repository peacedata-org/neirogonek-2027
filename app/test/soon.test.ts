import { expect, test } from "vite-plus/test";
import { Soon } from "../server/soon.ts";

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

test("первый раз сразу, остальные сливаются в один и берут последнее", async () => {
  let value = 0;
  const seen: number[] = [];
  const soon = new Soon(
    () => seen.push(value),
    () => 40,
  );
  for (value = 1; value <= 50; value++) {
    soon.ask();
    // Сделанное сразу не ждём, отложенное ждём
    expect(soon.waiting).toBe(value > 1);
  }
  value = 50;
  expect(seen).toEqual([1]);
  await sleep(80);
  expect(seen).toEqual([1, 50]);
  expect(soon.waiting).toBe(false);
});

test("при выключении отложенное не теряется, а лишнего нет", async () => {
  let runs = 0;
  const soon = new Soon(
    () => runs++,
    () => 40,
  );
  soon.finish();
  expect(runs).toBe(0);
  soon.ask();
  soon.ask();
  soon.finish();
  expect(runs).toBe(2);
  await sleep(80);
  expect(runs).toBe(2);
});
