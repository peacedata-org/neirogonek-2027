/** Правит список зеркал: прежний приходит на вход, новый уходит на выход. Читает его app/server/mirrors.ts, там же и проверка.
 *  one SSH: запись одной машины, add HOST SSH MBIT on|off ПРЕЖНЯЯ_ЗАПИСЬ, turn ИМЯ on|off, drop ИМЯ, from ЧИСЛО, rows: строками для mirror.sh, seen: что видит само приложение */
import { readFileSync } from "node:fs";
import type { AdminData } from "../../app/shared.ts";
import { type Machine, readPlan } from "../../app/server/mirrors.ts";

/** ssh: куда входить, turned: когда включили или выключили руками. Приложению это не нужно */
type Entry = Machine & { ssh: string; turned?: number };
const [what, ...args] = process.argv.slice(2) as [string, ...string[]];
const fail = (why: string): never => {
  console.error(why);
  process.exit(1);
};

if (what === "seen") {
  const site = process.env.MIRROR_SITE!;
  const key = /^ADMIN_KEY=(.+)$/m.exec(readFileSync(`${process.env.SHOW_DATA}/.env`, "utf8"))?.[1]?.trim();
  if (!key) fail("   В data/.env нет ADMIN_KEY, что видит сайт, узнать нельзя");
  const enter = await fetch(`${site}/admin/enter`, { method: "POST", body: key, headers: { Origin: site } });
  const Cookie = enter.headers.get("set-cookie")?.split(";")[0] ?? "";
  const { mirrors, census, limit } = (await (await fetch(`${site}/admin/data`, { headers: { Cookie } })).json()) as AdminData;
  const say = { on: "отдаёт клипы", wait: "здорово, ждёт гостей", bad: "НЕ ОТВЕЧАЕТ", off: "выключено" };
  for (const m of mirrors)
    console.log(`   ${m.name}: ${say[m.state]}, песен ${m.clips} из ${m.songs}, ${((m.rate * 8) / 1e6).toFixed(1)} Мбит/с`);
  console.log(`   Мест занято: ${census.taken} из ${limit}`);
  process.exit();
}

const text = (await Bun.stdin.text()).trim();
const old = text ? (JSON.parse(text) as { from: number; list: Entry[] }) : { from: 100, list: [] };
let { from, list } = old;
const known = (name: string | undefined) => {
  const found = name ? list.find((m) => m.name === name) : list.length === 1 ? list[0] : undefined;
  return found ?? fail(list.length ? `Какое зеркало? Есть: ${list.map((m) => m.name).join(", ")}` : "Зеркал нет");
};

if (what === "rows") {
  for (const m of list) console.log([m.name, m.host, m.ssh, m.mbit, m.on ? "on" : "off"].join(" "));
  process.exit();
}
const one = (ssh: string) => list.find((m) => m.ssh === ssh);
if (what === "one") {
  console.log(JSON.stringify(one(args[0]!)) ?? "");
  process.exit();
}
if (what === "add") {
  const [host, ssh, mbit, wish, was] = args as [string, string, string, string, string];
  const same = one(ssh);
  // Пока зеркало ставили, его трогали руками: слово за хозяином
  const on = same && JSON.stringify(same) !== was ? same.on : wish === "on";
  let n = 1;
  while (list.some((m) => m.name === `m${n}`)) n++;
  const fresh = { name: same?.name ?? `m${n}`, host, ssh, mbit: Number(mbit), on };
  if (same || !was) list = same ? list.map((m) => (m === same ? fresh : m)) : [...list, fresh];
} else if (what === "turn") {
  const it = known(args[1] ? args[0] : undefined);
  it.on = args.at(-1) === "on";
  it.turned = Date.now();
} else if (what === "drop") {
  const it = known(args[0]);
  list = list.filter((m) => m !== it);
} else if (what === "from") {
  from = Number(args[0]);
  // Без зеркал мест всего 300: до порога повыше дело могло бы не дойти
  if (from > 200) fail("Порог от 0 до 200 вечеров");
}
else fail(`Не знаю команды ${what}`);

const fresh = JSON.stringify({ from, list }, null, 1);
if (!readPlan(fresh)) fail(`Такой список приложение не примет: ${fresh}`);
console.log(fresh);
