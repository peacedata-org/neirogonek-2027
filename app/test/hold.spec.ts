/** Замки проверок: их держит ядро, поэтому часть проверок с настоящими процессами */
import { afterEach, expect, test } from "bun:test";
import { ask, Desk, type Lock, take } from "./hold.ts";

const children: Bun.Subprocess[] = [];
afterEach(() => {
  for (const x of children.splice(0)) x.kill("SIGKILL");
});
const fresh = () => `проверка ${crypto.randomUUID()} `;

/** Процесс, который выполнил code, сказал строку и ждёт, пока его не убьют */
async function child(code: string) {
  const source = `import { Desk, take } from ${JSON.stringify(`${import.meta.dir}/hold.ts`)};
    ${code}
    setInterval(() => {}, 1000);`;
  const p = Bun.spawn(["bun", "-e", source], { stdin: "ignore", stdout: "pipe", stderr: "inherit" });
  children.push(p);
  let said = "";
  const decoder = new TextDecoder();
  for await (const chunk of p.stdout) if ((said += decoder.decode(chunk, { stream: true })).includes("\n")) break;
  return { p, said: said.trim() };
}

test("отпустили: имя сразу свободно", async () => {
  const name = fresh();
  for (let i = 0; i < 20; i++) {
    const lock = take(name, () => "я");
    expect(lock).not.toBeNull();
    expect(take(name)).toBeNull();
    if (!i) expect(await ask(name)).toEqual({ about: "я", old: false });
    await lock!.free();
  }
  expect(await ask(name)).toBeNull();
});

test("прежний код узнаём по ответу без метки", async () => {
  const name = fresh();
  const server = Bun.serve({
    unix: `\0neirogonek-test:${Bun.hash(name).toString(36)}`,
    fetch: () => new Response("старая копия"),
  });
  expect(await ask(name)).toEqual({ about: "старая копия", old: true });
  await server.stop(true);
});

test("держателя убили: имя сразу свободно", async () => {
  const name = fresh();
  const { p, said } = await child(`console.log(take(${JSON.stringify(name)}) ? "взял" : "занято");`);
  expect(said).toBe("взял");
  expect(take(name)).toBeNull();
  p.kill("SIGKILL");
  await p.exited;
  const lock = take(name);
  expect(lock).not.toBeNull();
  await lock!.free();
});

test("два процесса не взяли одно место", async () => {
  const prefix = fresh();
  // Каждый просит три места из пяти, пока не получит хоть что-то
  const code = `const desk = new Desk(5, () => "", ${JSON.stringify(prefix)});
    let got = [];
    for (; !got.length; await Bun.sleep(5)) got = await desk.take((room) => Math.min(room, 3));
    console.log(got.length);`;
  const [a, b] = await Promise.all([child(code), child(code)]);
  expect([a.said, b.said].sort()).toEqual(["2", "3"]);
  const left = new Desk(5, () => "", prefix);
  expect(await left.take((room) => room)).toEqual([]);
});

test("четвёрка дождалась при потоке единиц", async () => {
  const prefix = fresh();
  let over = false;
  let used = 0;
  let peak = 0;
  const work = async (seats: Lock[], ms: number) => {
    peak = Math.max(peak, (used += seats.length));
    await Bun.sleep(ms);
    used -= seats.length;
    await Promise.all(seats.map((x) => x.free()));
  };
  /** Прогон, у которого без конца идут проверки на одно место */
  const stream = async () => {
    const desk = new Desk(5, () => "", prefix);
    const busy: Promise<void>[] = [];
    for (; !over; await Bun.sleep(1)) {
      const got = await desk.take((room) => Math.min(room, 1));
      if (got.length) busy.push(work(got, 20));
    }
    await Promise.all(busy);
  };
  const four = async () => {
    const desk = new Desk(5, () => "", prefix);
    let got: Lock[] = [];
    for (const end = Date.now() + 3000; !got.length && Date.now() < end; await Bun.sleep(1))
      got = await desk.take((room) => (room < 4 ? null : 4));
    await work(got, 5);
    over = true;
    return got.length;
  };
  const [, , count] = await Promise.all([stream(), stream(), four()]);
  expect(count).toBe(4);
  expect(peak).toBeLessThanOrEqual(5);
});
