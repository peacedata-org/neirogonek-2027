/**
 * «Особый момент»: предложение руки и сердца. До старта о нём знает только телефон автора:
 * остальным пультам и телевизору сервер не отдаёт ни слов, ни того, что заготовка есть.
 */
import type { Command, MomentKind, Slide } from "../../shared.ts";
import { clean, complete, type Draft, HOST, JOY, slidesOf } from "./moment-slides.ts";
import type { Part } from "./part.ts";

/** Кадр на экране и что за ним. song: после «Да» включится своя песня */
export type Live = {
  step: number;
  slide: Omit<Slide, "say">;
  next: MomentKind | null;
  song: boolean;
  paused: boolean;
};
/** Что момент просит у эфира. */
export type Air = {
  /** off: эфир не начат, away: телевизор не на связи, quiet: на экране обычное ТВ, busy: чей-то момент уже идёт */
  ready(): "ok" | "off" | "away" | "quiet" | "busy";
  begin(slides: Slide[], song: string | null): void;
  now(): Live | null;
  act(c: Command): boolean;
  /** Озвучить реплики заранее, чтобы в самом моменте не ждать */
  warm(lines: string[]): void;
};
export type MomentAct =
  | { do: "save"; draft: Draft }
  | { do: "start"; draft: Draft }
  | { do: "show" | "hide" | "wipe" }
  /** step: на каком кадре нажали. Второе нажатие подряд придёт со старым номером и ничего не пролистает */
  | { do: "next" | "stop"; step: number };
export type MomentView = {
  /** null: заготовки нет или она спрятана */
  draft: Draft | null;
  /** Заготовка есть, но спрятана */
  kept: boolean;
  /** Почему не началось */
  note: string | null;
  live: Live | null;
};
type Kept = { draft: Draft; open: boolean };
type Saved = { drafts: [who: string, Kept][]; owner: string | null };

const DRAFTS = 50; // телефонов с заготовками на комнату
const WHY = {
  off: "Сначала нажмите «Поехали» во вкладке «Игры»: телевизор ещё ждёт начала. Всё сохранено",
  away: "Телевизор сейчас не на связи. Откройте на нём эфир и попробуйте снова. Всё сохранено",
  quiet: "Сейчас на экране обычное ТВ, наш эфир молчит. Вернитесь к клипу и начните снова. Всё сохранено",
  busy: "Экран сейчас занят. Попробуйте чуть позже, всё сохранено",
  empty: "Впишите оба имени",
};

export class Moment implements Part {
  private drafts: Map<string, Kept>;
  /** Телефон, который ведёт идущий момент */
  private owner: string | null;
  private notes = new Map<string, string>();

  constructor(
    private air: Air,
    saved: unknown,
  ) {
    const { drafts = [], owner = null } = (saved ?? {}) as Partial<Saved>;
    this.drafts = new Map(drafts);
    this.owner = owner;
  }

  receive(data: unknown, who: string): boolean {
    if (typeof data !== "object" || data === null) return false;
    const m = data as MomentAct;
    const kept = this.drafts.get(who);
    const told = this.notes.delete(who);
    switch (m.do) {
      case "save": {
        const draft = clean(m.draft);
        const blank = !Object.values(draft).some(Boolean);
        // Спрятанное не затираем: в чужих руках пустая форма остаётся просто пустой формой
        if ((kept && !kept.open) || (!kept && (blank || this.drafts.size >= DRAFTS))) return told;
        this.drafts.set(who, { draft, open: true });
        this.air.warm([HOST, JOY]);
        return true;
      }
      case "show":
      case "hide":
        if (!kept || kept.open === (m.do === "show")) return told;
        kept.open = m.do === "show";
        return true;
      case "wipe":
        return this.drafts.delete(who) || told;
      case "start":
        return this.start(clean(m.draft), who);
      case "next":
      case "stop": {
        const now = this.air.now();
        if (!now || who !== this.owner || now.step !== m.step) return told;
        return this.air.act({ a: m.do === "next" ? "ok" : "stop" }) || told;
      }
      default:
        return told;
    }
  }

  private start(draft: Draft, who: string) {
    const ready = this.air.ready();
    if (ready === "busy" && who === this.owner) return false; // второе нажатие подряд
    const why = complete(draft) ? ready : "empty";
    if (why !== "ok") {
      this.notes.set(who, WHY[why]);
      return true;
    }
    this.air.warm([HOST, JOY]);
    this.owner = who;
    // После момента телефон снова выглядит нетронутым
    const kept = this.drafts.get(who);
    if (kept) kept.open = false;
    this.air.begin(slidesOf(draft), draft.song);
    return true;
  }

  /**
   * Обычные команды, пока идёт момент. Слушаем автора; громкость ещё и сам телевизор.
   * Телефон автора пропал: «ОК» и «Назад» на пульте телевизора ведут дальше.
   */
  guard({ a, x }: Command, who: string, tv: boolean, online: boolean): Command | null {
    const mine = !tv && who === this.owner;
    if (["vp", "vm", "vol", "mute"].includes(a)) return mine || tv ? { a, x } : null;
    if (a === "play") return mine || (tv && !online) ? { a, x } : null;
    if (!tv || online) return null;
    return a === "ok" ? { a: "ok" } : a === "back" ? { a: "stop" } : null;
  }
  leads(who: string) {
    return who === this.owner;
  }

  view(who: string): MomentView {
    const kept = this.drafts.get(who);
    return {
      draft: kept?.open ? kept.draft : null,
      kept: !!kept && !kept.open,
      note: this.notes.get(who) ?? null,
      live: who === this.owner ? this.air.now() : null,
    };
  }

  /** Кадры ставит `start`, по заказу комнаты их не сочиняют. */
  async slides() {
    return [];
  }

  save(): Saved {
    return { drafts: [...this.drafts], owner: this.owner };
  }
}
