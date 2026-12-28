/** Список зеркал и deploy/mirror.sh. Вместо главного сервера подставной ssh: выполняет команду прямо здесь */
import { afterAll, beforeEach, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";

const dir = mkdtempSync(`${tmpdir()}/mirror-sh-`);
const list = `${dir}/main/mirrors.json`;
for (const d of ["bin", "main", "data/clips"]) mkdirSync(`${dir}/${d}`, { recursive: true });
/** cut: столько байт доходит, дальше связь рвётся */
const ssh = (cut = "") => {
  const text = `#!/bin/sh\necho x >>${dir}/calls\nfor cmd; do :; done\n${cut && `head -c ${cut} | `}sh -c "$cmd"\n`;
  writeFileSync(`${dir}/bin/ssh`, text);
  chmodSync(`${dir}/bin/ssh`, 0o755);
};
const m = (name: string) => ({ name, host: `${name}.example.org`, ssh: "192.0.2.1", mbit: 500, on: true });
const read = () => JSON.parse(readFileSync(list, "utf8")) as { from: number; list: ReturnType<typeof m>[] };
async function run(...args: string[]) {
  const env = { ...process.env, PATH: `${dir}/bin:${process.env.PATH}`, SHOW_DATA: `${dir}/data`, MIRROR_LIST: list };
  const p = Bun.spawn([`${import.meta.dir}/../../deploy/mirror.sh`, ...args], { env, stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  return { ok: (await p.exited) === 0, said: out + err };
}
beforeEach(() => {
  ssh();
  rmSync(`${dir}/calls`, { force: true });
  writeFileSync(list, JSON.stringify({ from: 100, list: ["m1", "m2", "m3", "m4"].map(m) }));
});
afterAll(() => rmSync(dir, { recursive: true }));

test("команды разом: ни одна не возвращает то, что сделала другая", async () => {
  const all = await Promise.all([
    run("off", "m1"),
    run("drop", "m2"),
    run("from", "0"),
    run("off", "m3"),
    run("drop", "m4"),
  ]);
  expect(all.map((x) => x.ok)).toEqual([true, true, true, true, true]);
  expect(read()).toMatchObject({
    from: 0,
    list: [
      { name: "m1", on: false },
      { name: "m3", on: false },
    ],
  });
  expect(readdirSync(`${dir}/main`)).toEqual(["mirrors.json"]);
});

test("файл дошёл не целиком: прежний список цел, и команда об этом говорит", async () => {
  const was = readFileSync(list, "utf8");
  ssh("60");
  const { ok, said } = await run("off", "m1");
  expect([ok, said.includes("прежний цел"), readFileSync(list, "utf8")]).toEqual([false, true, was]);
  expect(readdirSync(`${dir}/main`)).toEqual(["mirrors.json"]);
});

test("add не отменяет off и drop, сделанные, пока он шёл, а давний off отменяет", async () => {
  const edit = async (...args: string[]) => {
    const p = Bun.spawn(["bun", `${import.meta.dir}/../../deploy/mirror/list.ts`, ...args], {
      stdin: Bun.file(list),
      stdout: "pipe",
    });
    const text = await new Response(p.stdout).text();
    if (args[0] !== "one") writeFileSync(list, text);
    return text.trim();
  };
  const ip = "192.0.2.9";
  const add = (was: string) => edit("add", "new.example.org", ip, "300", "on", was);
  const mine = () => read().list.find((x) => x.ssh === ip);
  // Новой машины в списке ещё нет
  await add(await edit("one", ip));
  expect(mine()).toMatchObject({ name: "m5", on: true, mbit: 300 });
  // Никто не трогал: и давно выключенное включает
  await edit("turn", "m5", "off");
  await add(await edit("one", ip));
  expect(mine()!.on).toBe(true);
  // Выключили по ходу, в том числе ещё раз уже выключенное
  for (const before of ["on", "off"]) {
    await edit("turn", "m5", before);
    const was = await edit("one", ip);
    await Bun.sleep(5);
    await edit("turn", "m5", "off");
    await add(was);
    expect(mine()!.on).toBe(false);
  }
  // Убрали по ходу
  const was = await edit("one", ip);
  await edit("drop", "m5");
  await add(was);
  expect(mine()).toBeUndefined();
  expect(read().list.length).toBe(4);
});

test("песни везут, а off срабатывает сразу", async () => {
  mkdirSync(`${dir}/data/server`, { recursive: true });
  const hold = Bun.spawn(["sh", "-c", `exec 9>${dir}/data/server/.mirror.lock; flock 9; exec sleep 20`]);
  await Bun.sleep(200);
  const from = Date.now();
  expect((await run("off", "m1")).ok).toBe(true);
  expect(Date.now() - from).toBeLessThan(5000);
  hold.kill();
});

test("неверный адрес, канал, имя и порог видно сразу, до первого подключения", async () => {
  const names = ["пример.рф", "example", "a b.org", "a.org;reboot", "-x.org", "a..org", "$(id).org"];
  const wrong = [
    ["add", "example.org"],
    ["add", "192.0.2.1", "0"],
    ...names.map((x) => ["add", "192.0.2.1", "500", x]),
  ];
  for (const x of await Promise.all(wrong.map((a) => run(...a))))
    expect([x.ok, x.said.includes("а не «")]).toEqual([false, true]);
  expect(existsSync(`${dir}/calls`)).toBe(false);
  const was = readFileSync(list, "utf8");
  expect((await run("from", "201")).said).toContain("от 0 до 200");
  expect(readFileSync(list, "utf8")).toBe(was);
});
