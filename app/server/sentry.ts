/** Часовой: открывает базу счётчиков, раз в минуту сохраняет, замечает падения. Без базы сервер работает как обычно. */
import { ROOT } from "./root.ts";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { journal, placeOf } from "./journal.ts";
import { watchMachine } from "./machine.ts";
import { MINUTE, pulse } from "./pulse.ts";
import type { Rooms } from "./rooms.ts";
import { Shelves } from "./store.ts";
import { tags } from "./tags.ts";

/** Какой код работает: последний коммит, который менял app. Файл кладёт deploy/stage.sh */
function versionOf() {
  const file = `${ROOT}/version`;
  return existsSync(file) ? readFileSync(file, "utf8").trim() : "из рабочей папки";
}

export function keep(data: string, rooms: Rooms) {
  const version = versionOf();
  try {
    const shelves = new Shelves(`${data}/show.db`);
    pulse.open(shelves);
    tags.open(shelves);
    journal.open(shelves, version);
  } catch (e) {
    pulse.trouble = e instanceof Error ? e.message : String(e);
    journal.version = version;
    console.log("Статистика не открылась:", pulse.trouble);
  }
  const flush = () => {
    pulse.flush();
    journal.flush();
  };

  // Пока файл лежит, сервер работает. Нашли его при запуске: в прошлый раз остановились не сами
  const flag = `${data}/.running`;
  let crashed = false;
  try {
    crashed = existsSync(flag);
    writeFileSync(flag, "");
  } catch {
    // папка только для чтения: падений просто не заметим
  }
  if (crashed) journal.note("error", "Сервер", "Сервер упал или был остановлен внезапно, запущен снова");
  else journal.note("info", "Сервер", "Сервер запущен");

  // После такой ошибки процесс выходит и поднимается заново, а причина остаётся в журнале
  let falling = false;
  const fall = (e: unknown) => {
    console.error(e);
    falling = true;
    journal.note("error", "Сервер", e, placeOf(e));
    process.exit(1);
  };
  process.on("uncaughtException", fall);
  // Одна забытая неудача в одном вечере не повод гасить эфир остальным: записали и живём дальше
  process.on("unhandledRejection", (e) => {
    console.error(e);
    journal.note("error", "Сервер", e, placeOf(e));
  });
  process.on("SIGTERM", () => process.exit());
  process.on("exit", () => {
    rooms.finish();
    flush();
    if (!falling) rmSync(flag, { force: true });
  });

  watchMachine(data);
  const look = async () => {
    const x = await rooms.census();
    // Занятые места: вечера и пробы на лендинге, как в «Сейчас»
    pulse.gauge("rooms", x.taken);
    pulse.gauge("evenings", x.rooms);
    pulse.gauge("remotes", x.remotes);
    // Люди вместе с лендингом, для графика
    pulse.gauge("now:all", x.people.all);
    for (const [k, n] of Object.entries(x.people.from)) pulse.gauge(`now:${k}`, n);
  };
  setInterval(() => void look().catch(() => {}), 10_000).unref();
  setInterval(() => {
    void rooms.minute().catch(() => {});
    flush();
  }, MINUTE).unref();
  return { crashed };
}
