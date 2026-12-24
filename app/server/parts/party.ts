/** Гости комнаты и две передачи о них: «Тайные миссии» и «Премия». */
import type { Slide } from "../../shared.ts";
import { AWARDS, CHEERS, SONYA } from "./awards.ts";
import { DONE, MISSED, MISSIONS, TOTAL } from "./missions.ts";
import type { Ctx, Part } from "./part.ts";

/** own: номинация, которую придумали гости. Своя из списка при этом остаётся за гостем про запас */
type Guest = { id: string; name: string; award: string; own?: string };
/** phone: телефон, на котором открыли задание. Только он видит текст, и только пока open */
type Agent = { guest: string; mission: string; phone: string; open: boolean; swapped: boolean; done: boolean };
type Saved = { guests: Guest[]; agents: Agent[]; seed: number };

export type PartyView = {
  /** agent: задания нет, оно на другом телефоне или на этом */
  guests: { id: string; name: string; award: string; own?: string; agent: "free" | "busy" | "mine" }[];
  /** Задания этого телефона. text = null: спрятано */
  mine: { id: string; name: string; text: string | null; swap: boolean; done: boolean }[];
  full: boolean;
};
export type PartyAct =
  | { do: "add"; name: string }
  | { do: "drop" | "take" | "swap" | "show" | "hide"; id: string }
  | { do: "done"; id: string; on: boolean }
  | { do: "award"; id: string; award: string }
  | { do: "own"; id: string; title: string }
  | { do: "shuffle" }
  | { do: "reset" };

const GUESTS = 24; // меньше, чем миссий и номинаций: всем хватит разных
const NAME = 20;
/** Своя номинация: длиннее не влезет в кадр крупно */
export const TITLE = 40;
const OWN = "За заслуги, которые видны только из-за этого стола";
const RULES = new Map(MISSIONS.map((m) => [m.id, m.text]));
const PRIZES = new Map(AWARDS.map((a) => [a.id, a]));
const same = (a: string, b: string) => a.toLowerCase().replace(/ё/g, "е") === b.toLowerCase().replace(/ё/g, "е");
/** Что вписали гости: без разметки и лишних пробелов. Ни буквы, ни цифры: пусто */
function clean(raw: unknown, max: number) {
  if (typeof raw !== "string") return "";
  const text = raw
    .replace(/[<>\p{C}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
  return /[\p{L}\p{N}]/u.test(text) ? text : "";
}
const agents = new Intl.PluralRules("ru");
const FORMS: Record<string, string> = { one: "агент", few: "агента" };
/** Крупным шрифтом длинное слово не влезает в строку */
const kind = (name: string): Slide["kind"] => (/\S{14}/.test(name) ? "plain" : "big");
const HELP = "Телефон не подключён? Код: меню, «Показать QR-код»";

export class Party implements Part {
  private guests: Guest[] = [];
  private agents: Agent[] = [];
  /** С какого места читать реплики: у разных компаний разные, а посреди передачи не меняются */
  private seed: number;

  constructor(
    private ctx: Ctx,
    saved: unknown,
  ) {
    const { guests = [], agents = [], seed } = (saved ?? {}) as Partial<Saved>;
    this.seed = seed ?? this.below(1000);
    for (const g of guests) this.guests.push(PRIZES.has(g.award) ? g : { ...g, award: this.freeAward() });
    this.agents = agents.filter((a) => RULES.has(a.mission) && guests.some((g) => g.id === a.guest));
  }

  private below(n: number) {
    return Math.min(n - 1, Math.floor(this.ctx.random() * n));
  }
  private pick(ids: Iterable<string>, taken: string[]) {
    const free = [...ids].filter((id) => !taken.includes(id));
    return free[this.below(free.length)]!;
  }
  private freeAward() {
    return this.pick(
      PRIZES.keys(),
      this.guests.map((g) => g.award),
    );
  }
  private freeMission() {
    return this.pick(
      RULES.keys(),
      this.agents.map((a) => a.mission),
    );
  }

  receive(data: unknown, who: string): boolean {
    if (typeof data !== "object" || data === null) return false;
    const m = data as PartyAct;
    if (m.do === "add") return this.add(m.name);
    if (m.do === "shuffle") {
      if (!this.guests.length) return false;
      const old = this.guests;
      this.guests = [];
      for (const g of old) this.guests.push({ ...g, award: this.freeAward() });
      return true;
    }
    if (m.do === "reset") {
      if (!this.agents.length) return false;
      this.agents = [];
      this.seed = this.below(1000);
      return true;
    }
    const { id } = m;
    const guest = this.guests.find((g) => g.id === id);
    if (!guest) return false;
    if (m.do === "drop") {
      this.guests = this.guests.filter((g) => g !== guest);
      this.agents = this.agents.filter((a) => a.guest !== guest.id);
      return true;
    }
    if (m.do === "own") {
      const title = clean(m.title, TITLE).replace(/^[«"]+|[»"]+$/g, ""); // кавычки поставит экран
      if (!title || title === guest.own) return false;
      guest.own = title;
      return true;
    }
    if (m.do === "award") {
      if (!PRIZES.has(m.award) || (m.award === guest.award && !guest.own)) return false;
      delete guest.own;
      // Награда уже чья-то: меняемся, чтобы никто не остался без своей
      const other = this.guests.find((g) => g.award === m.award);
      if (other) other.award = guest.award;
      guest.award = m.award;
      return true;
    }
    const agent = this.agents.find((a) => a.guest === guest.id);
    if (m.do === "take") {
      if (agent) return false;
      const mission = this.freeMission();
      this.agents.push({ guest: guest.id, mission, phone: who, open: true, swapped: false, done: false });
      return true;
    }
    if (!agent || agent.phone !== who) return false;
    if (m.do === "swap") {
      if (agent.swapped || agent.done) return false;
      Object.assign(agent, { mission: this.freeMission(), swapped: true, open: true });
      return true;
    }
    if (m.do === "done") {
      if (agent.done === !!m.on) return false;
      agent.done = !!m.on;
      return true;
    }
    if (m.do !== "show" && m.do !== "hide") return false;
    if (agent.open === (m.do === "show")) return false;
    agent.open = m.do === "show";
    return true;
  }

  private add(raw: unknown) {
    if (this.guests.length >= GUESTS) return false;
    const name = clean(raw, NAME);
    if (!name || this.guests.some((g) => same(g.name, name))) return false;
    this.guests.push({ id: crypto.randomUUID(), name, award: this.freeAward() });
    return true;
  }

  view(who: string): PartyView {
    const agent = (id: string) => this.agents.find((a) => a.guest === id);
    // По алфавиту: порядок вручения с телефона не угадать
    const guests = this.guests.toSorted((a, b) => a.name.localeCompare(b.name, "ru"));
    return {
      guests: guests.map(({ id, name, award, own }) => {
        const a = agent(id);
        return { id, name, award, own, agent: a ? (a.phone === who ? "mine" : "busy") : "free" };
      }),
      mine: guests.flatMap(({ id, name }) => {
        const a = agent(id);
        if (!a || a.phone !== who) return [];
        return [{ id, name, text: a.open ? RULES.get(a.mission)! : null, swap: !a.swapped && !a.done, done: a.done }];
      }),
      full: this.guests.length >= GUESTS,
    };
  }

  async slides(story: string) {
    return this.fresh(story);
  }
  fresh(story: string): Slide[] {
    return story === "awards" ? this.ceremony() : this.exposure();
  }

  private exposure(): Slide[] {
    const tag = "Тайные миссии";
    const n = this.agents.length;
    if (!n) {
      const text = "Откройте на телефоне вкладку «Гости», впишите всех и раздайте задания";
      const say = `Моя миссия быть великолепным, и она, увы, раскрыта. Других агентов пока нет. ${text}`;
      return [{ tag, title: "Агентов пока нет", text, note: HELP, say, stay: 0 }];
    }
    const text = "Тайные задания выполнялись прямо у вас на глазах. Нажмите «Окей», и начнём разоблачение";
    const out: Slide[] = [
      {
        tag,
        title: `В деле ${n} ${FORMS[agents.select(n)] ?? "агентов"}`,
        text,
        note: "Справились? Отметьте это на телефоне, вкладка «Гости»",
        say: `Моя миссия быть великолепным, и она, увы, раскрыта. Перейдём к вашим. ${text}`,
        stay: 0,
      },
    ];
    this.agents.forEach((a, k) => {
      const { name } = this.guests.find((g) => g.id === a.guest)!;
      const mission = RULES.get(a.mission)!;
      const lines = a.done ? DONE : MISSED;
      const line = lines[(this.seed + k) % lines.length]!;
      const ask = "Чья это работа?";
      out.push(
        { tag: `Агент ${k + 1}. Задание`, title: mission, text: ask, say: `${mission}. ${ask}`, stay: 0 },
        {
          kind: kind(name),
          tag: `Агент ${k + 1}`,
          title: name,
          text: line,
          note: a.done ? "✓ Миссия выполнена" : "Миссия не выполнена",
          say: `${name}! ${line}`,
        },
      );
    });
    const done = this.agents.filter((a) => a.done).length;
    const total = done === n ? TOTAL.all : done ? TOTAL.some : TOTAL.none;
    out.push({
      kind: "big",
      tag: "Итог операции",
      title: `Выполнено ${done} из ${n}`,
      text: total,
      say: total,
      stay: 0,
    });
    return out;
  }

  private ceremony(): Slide[] {
    const tag = "Премия";
    if (!this.guests.length) {
      const text = "Откройте на телефоне вкладку «Гости» и впишите всех, кто за столом";
      const say = `Лучшего ведущего уже выбрали, жюри было единогласно: я не возражал. Остались вы. ${text}`;
      return [{ tag, title: "Кого награждаем?", text, note: HELP, say, stay: 0 }];
    }
    const text = "Без награды не уйдёт никто. Нажмите «Окей», и я вскрою первый конверт";
    const out: Slide[] = [
      {
        tag,
        title: "Награды нашли каждого",
        text,
        note: "Кого-то забыли? Впишите имя на телефоне, вкладка «Гости»",
        say: `Лучшего ведущего уже выбрали, жюри было единогласно: я не возражал. Теперь вы. ${text}`,
        stay: 0,
      },
    ];
    const prize = (title: string, why: string, label: string): Slide => {
      const line = `${why}. Побеждает…`;
      return { tag: label, title: `«${title}»`, text: line, say: `В номинации «${title}». ${line}` };
    };
    this.guests.forEach(({ name, award, own }, k) => {
      const { title, why } = own ? { title: own, why: OWN } : PRIZES.get(award)!;
      const line = CHEERS[(this.seed + k) % CHEERS.length]!;
      out.push(prize(title, why, "В номинации"), {
        kind: kind(name),
        tag: `«${title}»`,
        title: name,
        text: line,
        say: `${name}! ${line}`,
        stay: 0, // время на аплодисменты
      });
    });
    out.push(prize(SONYA.title, SONYA.why, "Специальная награда"), {
      kind: "live",
      tag: `«${SONYA.title}»`,
      title: "Соня",
      text: SONYA.live,
      say: SONYA.say,
      stay: 0,
    });
    return out;
  }

  save(): Saved {
    return { guests: this.guests, agents: this.agents, seed: this.seed };
  }
}
