/** Кому что уходит: записываем все сообщения сервера и ищем в них чужие тайны. Запуск: bun run test leak */
import { cpSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import type { FromServer, View } from "../shared.ts";
import { PORT } from "./port.ts";

const REAL = process.env.HOME_DATA ?? `${import.meta.dir}/../../data`;
const data = mkdtempSync(`${tmpdir()}/leak-`);
for (const f of ["clips", "karaoke"]) symlinkSync(`${REAL}/${f}`, `${data}/${f}`);
for (const f of ["loudness", "still", "keyframes"]) cpSync(`${REAL}/${f}.json`, `${data}/${f}.json`);
const env = { ...process.env, SHOW_DATA: data, SHOW_PORT: String(PORT), VOICE_URL: "http://127.0.0.1:9" };
const server = Bun.spawn(["bun", "server/index.ts"], { cwd: `${import.meta.dir}/..`, env, stdout: "ignore" });
const base = `127.0.0.1:${PORT}`;
for (let i = 0; i < 100 && !(await fetch(`http://${base}/robots.txt`).catch(() => null)); i++) await Bun.sleep(100);

let failed = 0;
function check(what: string, ok: boolean, more: unknown = "") {
  if (!ok) failed++;
  console.log(ok ? "  ok" : "FAIL", what, ok ? "" : JSON.stringify(more));
}
type Phone = {
  /** Всё, что пришло за вечер */
  all: string[];
  view: () => View;
  send: (x: unknown) => void;
  ws: WebSocket;
};
const enter = (room: string, me = "") =>
  new Promise<Phone>((done, no) => {
    const ws = new WebSocket(`ws://${base}/live?room=${room}${me ? `&me=${me}` : "&as=tv"}`);
    const all: string[] = [];
    let view: View | undefined;
    ws.onmessage = (e) => {
      const text = String(e.data);
      all.push(text);
      const m = JSON.parse(text) as FromServer;
      if (m.type === "state") view = m;
    };
    ws.onopen = () => done({ all, ws, view: () => view!, send: (x) => ws.send(JSON.stringify(x)) });
    ws.onerror = no;
  });
const wait = (ms = 250) => Bun.sleep(ms);
const has = (p: Phone, word: string) => p.all.some((x) => x.includes(word));
type Parts = { party: { guests: { id: string; name: string }[]; mine: { text: string | null }[] } };
const parts = (p: Phone) => (p.view() as unknown as { parts: Parts }).parts;

const [ANNA, BORIS, STRANGER] = ["phone-of-anna-01", "phone-of-boris-1", "phone-stranger-1"];
try {
  const [OURS, THEIRS] = ["leak-our-evening", "leak-their-house"];
  const tv = await enter(OURS);
  const other = await enter(THEIRS);
  await wait();
  const anna = await enter(OURS, ANNA);
  const boris = await enter(OURS, BORIS);
  const stranger = await enter(THEIRS, STRANGER);
  anna.send({ do: { a: "ok" } });
  stranger.send({ do: { a: "ok" } });
  await wait();

  // «Особый момент»: до начала знает только автор
  const quiet = [tv, boris].map((p) => p.all.filter((x) => !x.includes('"ping"')).length);
  const draft = { to: "ТАЙНА-ИМЯ", from: "ТАЙНА-АВТОР", words: "ТАЙНА-СЛОВА", ask: "ТАЙНА-ВОПРОС", song: null };
  anna.send({ part: "moment", data: { do: "save", draft } });
  await wait(500);
  check("автор видит свою заготовку", has(anna, "ТАЙНА-СЛОВА"));
  const after = [tv, boris].map((p) => p.all.filter((x) => !x.includes('"ping"')).length);
  check("остальным не пришло даже пустого сообщения", String(quiet) === String(after), [quiet, after]);
  anna.send({ do: { a: "vp" } });
  await wait();
  check("и в общей рассылке заготовки нет", ![tv, boris].some((p) => has(p, "ТАЙНА")));

  // Тайная миссия: слова видит только тот, кто её взял
  anna.send({ part: "party", data: { do: "add", name: "ГОСТЬЯ-ВЕРОНЬКА" } });
  await wait();
  anna.send({ part: "party", data: { do: "take", id: parts(anna).party.guests[0]!.id } });
  await wait();
  const mission = parts(anna).party.mine[0]?.text ?? "";
  check("миссия пришла своему агенту", mission.length > 10);
  const inside = JSON.stringify(mission).slice(1, -1);
  check("другой телефон и телевизор миссию не видят", ![tv, boris].some((p) => has(p, inside)));

  // Свой вопрос: ответ никому, пока ведущий его не открыл
  anna.send({ own: { text: "Как звали первого кота", answer: "ОТВЕТ-БАРСИК" } });
  boris.send({ own: { text: "Кто принёс ёлку?", answer: "Коля" } });
  boris.send({ own: { text: "Кто испёк пирог?", answer: "Лена" } });
  await wait();
  anna.send({ whisper: "ШЁПОТ-ПРО-ПИРОГ" });
  await wait();
  anna.send({ do: { a: "own" } });
  await wait();
  const phases: string[] = [];
  for (let i = 0; i < 8 && tv.view().game?.phase !== "answer"; i++) {
    phases.push(tv.view().game?.phase ?? "нет игры");
    anna.send({ do: { a: "ok" } });
    // ответ появляется ровно вместе с фазой answer
    await wait();
  }
  const early = [tv, anna, boris].flatMap((p) =>
    p.all.filter((x) => {
      if (!x.includes("ОТВЕТ-БАРСИК")) return false;
      const { game } = JSON.parse(x) as View;
      return game?.phase !== "answer" && game?.phase !== "react" && game?.phase !== "end";
    }),
  );
  check(`игра дошла до ответа: ${phases.join(", ")}`, tv.view().game?.phase === "answer");
  check("до этого ответа не было ни у кого, даже у автора", early.length === 0, early[0]?.slice(0, 300));
  check("сказанное на ухо телевизор не получает", !has(tv, "ШЁПОТ"));

  // Коды телефонов: зная чужой, можно было бы прочесть его тайны
  check("код телефона не уходит другим", ![tv, boris].some((p) => has(p, ANNA)) && !has(anna, BORIS));

  // Соседний вечер
  const { code, pin } = tv.view();
  const secrets = [
    "ТАЙНА",
    "ВЕРОНЬКА",
    inside,
    "БАРСИК",
    "первого кота",
    "ШЁПОТ",
    ANNA,
    BORIS,
    OURS,
    `"code":"${code}"`,
  ];
  const leaked = secrets.filter((x) => has(other, x) || has(stranger, x));
  check("в соседний вечер не попало ничего", leaked.length === 0, leaked);
  const later = await enter(THEIRS, ANNA);
  await wait();
  check(
    "и свой телефон в чужом вечере не достаёт оттуда старое",
    !["ТАЙНА", inside, "ШЁПОТ"].some((x) => has(later, x)),
  );
  // Кто-то вернулся в вечер: чужих тайн ему тоже не досталось
  boris.ws.close();
  const back = await enter(OURS, BORIS);
  await wait();
  check("после переподключения чужих тайн тоже нет", !["ТАЙНА", inside, ANNA].some((x) => has(back, x)));

  // Без пароля не войти, и сервер не говорит, что именно не так
  const enterWith = (body: unknown) =>
    fetch(`http://${base}/evening`, { method: "POST", body: JSON.stringify(body) }).then((r) => r.json());
  const wrong = (await enterWith({ code, pin: pin === "0000" ? "1111" : "0000", me: STRANGER })) as { room: unknown };
  check("с неверным паролем номера вечера не узнать", wrong.room === null && !JSON.stringify(wrong).includes(OURS));
} finally {
  server.kill();
  rmSync(data, { recursive: true });
}
process.exit(failed ? 1 : 0);
