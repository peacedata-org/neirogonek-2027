import { MINUTE } from "../day.ts";
import type { Role } from "./llm.ts";

/** Одна строка для хозяина: всё хорошо или что сломалось и что с этим делать. Только правила, без сети и базы. */
export type Vitals = {
  rooms: number;
  limit: number;
  screens: number;
  /** За последние десять минут */
  refused: number;
  drops: number;
  /** В скольких вечерах были эти обрывы */
  torn: number;
  /** Клип не открылся на экране, и в скольких вечерах */
  broken: number;
  failed: number;
  /** Отказов подряд */
  voice: number;
  brain: number;
  /** Модели нейросети: чем заняты и лежат ли */
  models: { name: string; roles: Role[]; down: boolean }[];
  brainLimit: number;
  clip: number;
  /** YouTube просит подтвердить, что мы не робот */
  robot: boolean;
  /** Доли занятого, 0–1 */
  memory: number;
  own: number;
  disk: number;
  /** Средняя за пять минут */
  cpu: number;
  /** Опоздание сервера, мс */
  lag: number;
  /** Ошибок сервера за 15 минут */
  errors: number;
  /** Прошлый запуск оборвался, и это было недавно */
  crashed: boolean;
  /** Почему не пишется статистика */
  trouble: string;
};
/** bad: гости это видят. warn: пока терпимо */
export type Sign = { level: "bad" | "warn"; what: string; todo: string };

/** Беда в стольких вечерах сразу: дело уже не в чьём-то одном доме */
const HOMES = 3;

/** В скольких вечерах это случилось за последние десять минут */
export class Homes {
  private last = new Map<string, number>();
  constructor(private clock: () => number = Date.now) {}
  add(room: string) {
    this.last.set(room, this.clock());
  }
  get size() {
    for (const [room, at] of this.last) if (at < this.clock() - 10 * MINUTE) this.last.delete(room);
    return this.last.size;
  }
}

const percent = (x: number) => `${Math.round(x * 100)}%`;

export function signs(v: Vitals): Sign[] {
  const out: Sign[] = [];
  const say = (level: Sign["level"], when: boolean, what: string, todo: string) =>
    void (when && out.push({ level, what, todo }));
  const full = v.rooms / v.limit;
  say(
    "bad",
    v.refused > 0,
    `Студия полна: ${v.refused} экранам отказали за 10 минут`,
    "Места освобождаются сами. Если канал и процессор свободны, поднимите SHOW_ROOMS в deploy.env и перезапустите",
  );
  say(
    "warn",
    !v.refused && full >= 0.85,
    `Студия почти полна: ${v.rooms} из ${v.limit}`,
    "Проверьте ниже процессор и трафик: есть запас, поднимите SHOW_ROOMS заранее",
  );
  say(
    "bad",
    v.crashed,
    "Сервер внезапно перезапустился",
    "Вечера продолжились сами. Причина в журнале: ищите «Сервер упал»",
  );
  // Один телефон или слабый Wi-Fi в одном доме это не поломка сервиса: письма не шлём, но на странице видно
  const many = v.drops >= 5 && v.drops > v.screens / 5;
  say(
    "warn",
    many && v.torn < HOMES,
    `Связь рвётся в одном-двух вечерах: ${v.drops} обрывов за 10 минут`,
    "Скорее всего, дело в их интернете или телефоне. Остальных не касается",
  );
  say(
    "bad",
    many && v.torn >= HOMES,
    `Экраны теряют связь: ${v.drops} обрывов за 10 минут`,
    "Откройте сайт с телефона без Wi-Fi. Открывается плохо: дело в сервере или хостинге",
  );
  // Чей-то браузер не умеет наше видео или дома пропал интернет: диск и Caddy ни при чём
  const everywhere = v.failed >= HOMES && v.failed > v.rooms / 10;
  say(
    "warn",
    v.broken >= 3 && !everywhere,
    `Клипы не открываются в ${v.failed < HOMES ? "одном-двух" : "нескольких"} вечерах. Сбоев за 10 минут: ${v.broken}`,
    "Скорее всего, дело в их браузере или интернете. Остальных не касается. Причина в журнале: «Клип не открылся»",
  );
  say(
    "bad",
    everywhere,
    `Клипы не открываются у многих. Вечеров за 10 минут: ${v.failed} из ${v.rooms}`,
    "Откройте эфир с телефона. Не идёт: проверьте диск и Caddy. Причина в журнале: «Клип не открылся»",
  );
  say(
    "bad",
    v.lag >= 1000,
    `Сервер отвечает с опозданием ${(v.lag / 1000).toFixed(1)} с`,
    "Посмотрите процессор и память. Не проходит: перезапустите приложение",
  );
  say(
    "warn",
    v.lag >= 200 && v.lag < 1000,
    `Сервер опаздывает на ${Math.round(v.lag)} мс`,
    "Пока терпимо, следите за процессором",
  );
  say(
    v.disk >= 0.97 ? "bad" : "warn",
    v.disk >= 0.9,
    `Диск занят на ${percent(v.disk)}`,
    "Удалите старые образы: docker image prune -a. Клипы гостей чистятся сами за сутки",
  );
  say(
    Math.max(v.memory, v.own) >= 0.97 ? "bad" : "warn",
    Math.max(v.memory, v.own) >= 0.9,
    v.own >= v.memory
      ? `Приложению не хватает памяти: ${percent(v.own)} предела`
      : `Память занята на ${percent(v.memory)}`,
    "Если растёт дальше, перезапустите приложение, пока людей мало",
  );
  say(
    "warn",
    v.cpu >= 0.85,
    `Процессор занят на ${percent(v.cpu)}`,
    "Не поднимайте предел комнат, пока не станет легче",
  );
  say(
    "warn",
    v.voice >= 3,
    "Голос не отвечает, Аркадий идёт субтитрами",
    "Проверьте, включён ли домашний компьютер и работает ли на нём контейнер voice",
  );
  const host = v.models.filter((m) => m.roles.some((r) => r !== "sms"));
  const mute = host.length > 0 && host.every((m) => m.down);
  const spare = v.models.find((m) => m.roles.includes("spare") && !m.down);
  say(
    mute ? "bad" : "warn",
    mute || v.brain >= 3,
    "Нейросеть не отвечает, Аркадий говорит заготовками",
    "Проверьте баланс и ключ у поставщика нейросети или поставьте другую модель в LLM_MODEL",
  );
  for (const { name, roles, down } of mute ? [] : v.models)
    say(
      "warn",
      down,
      `Модель ${name} не отвечает`,
      roles.includes("spare")
        ? "Это запасная, эфир этого не заметит. Долго не оживает: поставьте другую в LLM_FALLBACK"
        : spare
          ? `Вместо неё отвечает запасная ${spare.name}. Долго не оживает: поставьте другую в data/.env`
          : "Живой запасной нет: задайте LLM_FALLBACK в data/.env",
    );
  say(
    "warn",
    v.brainLimit > 0,
    "Дневной запас ответов нейросети кончился",
    "Обнулится в полночь. Предел LIMIT в server/brain.ts",
  );
  say(
    "warn",
    v.robot,
    "YouTube просит подтвердить, что мы не робот",
    "Ничего не делать: ссылки YouTube вернутся сами, гостям предлагаем Rutube и VK",
  );
  say("warn", v.clip >= 3 && !v.robot, "Клипы гостей не скачиваются", "Причина в журнале, раздел «Клипы гостей»");
  say("warn", v.errors > 0, `Ошибки сервера за 15 минут: ${v.errors}`, "Подробности в журнале");
  say(
    "warn",
    !!v.trouble,
    "Статистика не пишется, числа пока в памяти",
    `Эфиру это не мешает. Проверьте место на диске и файл show.db: ${v.trouble}`,
  );
  return out.sort((a, b) => Number(b.level === "bad") - Number(a.level === "bad"));
}
