/** Смотрит на эфир со стороны: сравнивает, как было и как стало, и отмечает песни, игры и пропуски.
 *  Сам эфир об этом не знает. Пробы на лендинге не считаем: они включаются сами. */
import { AD, SEEN } from "../ad.ts";
import type { Command } from "../shared.ts";
import type { Kind } from "./device.ts";
import type { Place } from "./geo.ts";
import { Homes } from "./health.ts";
import { watched } from "./idle.ts";
import { pulse } from "./pulse.ts";
import type { Show } from "./show.ts";
import { tags } from "./tags.ts";

/** Сменили раньше, чем за столько секунд до конца: это пропуск */
const END = 12;
/** Клипы гостей по ссылке это их личное: в счёт идут одной строкой */
const named = (id: string) => (id.startsWith("link:") ? "link" : id);

/** Вечера, где клип не открылся */
export const stalled = new Homes();

type Look = {
  on: boolean;
  n: number;
  i: number;
  song: string;
  pos: number;
  dur: number;
  game: unknown;
  story: Story;
  ads: number;
};
type Story = Show["s"]["story"] | undefined;

export class Watch {
  private was: Look | null = null;
  private playedAt?: number;
  private over = "";
  private broken = false;
  /** Экран открыла программа, наша проверка или чужой робот: в счёт не идёт */
  private robot = false;
  private human = false;
  constructor(
    private room: string,
    /** Эфир для показа на лендинге */
    public demo: boolean,
  ) {}
  /** Откуда сейчас смотрят этот вечер */
  place: () => Place | null | undefined = () => null;

  private get off() {
    return this.demo || this.robot;
  }
  /** Начали новый вечер или вернули прошлый: с тем, что было, не сравниваем, иначе вышел бы пропуск песни или вторая игра */
  anew() {
    this.was = null;
    this.broken = false;
  }
  /** Зовут после каждой перемены. Ничего не меняет и не бросает ошибок */
  see(show: Show, cause?: "ended" | "lesson") {
    if (this.off) return;
    try {
      this.compare(show, cause);
    } catch {
      // без счёта вечер всё равно идёт
    }
  }
  private compare(show: Show, cause?: "ended" | "lesson") {
    const { on, n, i, pos, dur, game } = show.s;
    // «Особый момент» это тайна, его не считаем совсем
    const story = show.s.story?.name === "moment" ? this.was?.story : show.s.story;
    const { was } = this;
    const now: Look = { on, n, i, song: show.cur.id, pos, dur, game, story, ads: show.s.ad.shown };
    this.was = now;
    // Вечер подняли из файла: с этого места и начинаем
    if (!was) {
      if (on) pulse.step(this.room, "on", undefined, this.place());
      return;
    }
    if (on && !was.on) pulse.step(this.room, "on", undefined, this.place());
    // Ролик ушёл с экрана. Прервали игрой: показа не было, и счётчик вечера не вырос
    if (was.song === AD.id && now.ads > was.ads && !this.broken) {
      pulse.step(this.room, now.ads === 1 ? "ad-first" : "ad-second");
      if (cause !== "ended") pulse.step(this.room, "ad-skip");
    }
    if (on && (n !== was.n || !was.on)) {
      const at = Date.now();
      // Рекламу считаем отдельно, в песни она не идёт
      if (now.song !== AD.id) pulse.tally(`song:${named(now.song)}`, at);
      if (!was.on) pulse.started(this.room, named(now.song), n, at);
      const forward = i > was.i || (i === 0 && was.i > 0);
      if (was.on && !this.broken && was.song !== AD.id) {
        if (cause === "ended") pulse.songLeft(this.room, named(was.song), was.n, null);
        // dur = 0: клип ещё не успел загрузиться, а его уже сменили
        else if (forward && was.song !== now.song && (was.dur - was.pos > END || !was.dur))
          pulse.songLeft(this.room, named(was.song), was.n, cause === "lesson" ? "lesson" : was.pos, this.playedAt);
      }
      this.playedAt = at;
      this.broken = false;
    }
    if (game && game !== was.game) {
      this.over = "";
      pulse.tally(`game:${game.name}`);
    }
    if (game?.phase === "end" && !this.over) {
      this.over = "end";
      pulse.tally(`done:${game.name}`);
    }
    const left = was.story;
    if (story && story !== left && story.name !== left?.name) pulse.tally(`game:${story.name}`);
    // Передачу убирают и с последнего кадра, и посередине: смотрим, где была
    if (left && !story && left.slides && left.i >= left.slides.length - 1) pulse.tally(`done:${left.name}`);
  }

  did({ a, x, lesson }: Command) {
    if (this.off || typeof x !== "string") return;
    if (a === "add" || a === "playNow") pulse.tally(`${lesson === true ? "lessonOrder" : "order"}:${named(x)}`);
    if (a === "later" || a === "recall") pulse.tally(`${a}:${named(x)}`);
  }
  /** Клип не открылся на экране. Экран пробует снова и каждый раз говорит об этом: вечер всё ещё стоит, а сбой один */
  fail(show: Show) {
    if (!this.off) stalled.add(this.room);
    if (this.broken) return;
    this.broken = true;
    if (this.off) return;
    pulse.count("broken");
    pulse.tally(`broken:${named(show.cur.id)}`);
  }
  opened(kind: Kind, robot = false, place?: Place | null) {
    this.human ||= !robot;
    this.robot = !this.human;
    if (!this.off) pulse.step(this.room, "open", kind, place);
  }
  /** Реклама на пульте. Считаем комнаты: каждую раз за сутки, сколько бы гостей в ней ни нажали */
  ad(what: unknown, robot = false) {
    if (!this.off && !robot && SEEN.some((x) => x === what)) pulse.step(this.room, `ad-${what as string}`);
  }
  paired(robot = false) {
    if (!this.off && !robot) pulse.step(this.room, "pair");
  }
  /** Гость пришёл по ссылке с меткой ago секунд назад */
  tagged(raw: string, ago: number) {
    const tag = this.off ? "" : tags.admit(raw);
    if (tag) pulse.tagged(this.room, tag, Date.now() - ago * 1000);
  }
  minute(place?: Place | null) {
    if (!this.off) pulse.listened(this.room, place);
  }
  /** Ещё столько минут на экране смотрели клип */
  viewed(minutes: number, mark?: string) {
    if (!this.off && minutes > 0) watched({ mark }, minutes);
  }
}

/** Что сейчас происходит в одной комнате. remotes: с чего управляют, без пульта на том же устройстве, где идёт эфир */
export type Glance = {
  demo: boolean;
  doing: string;
  screens: Kind[];
  remotes: Kind[];
  /** Те же экраны и пульты, но только те, за которыми люди */
  people: { screens: Kind[]; remotes: Kind[] };
  heard: boolean;
};
/** Перепись комнат, которые держат место (holds в limits.ts), поэтому числа сходятся по построению:
 *  вечера + пробы = занято, занятия = вечера, экраны по видам = все экраны. Человек это экран, пульт в руках
 *  или открытый лендинг. readers: с чего читают лендинг те, у кого проба не идёт. Места они не занимают */
export function census(list: Glance[], readers: Kind[] = []) {
  const real = list.filter((x) => !x.demo);
  const screens = real.flatMap((x) => x.screens);
  const doing: Record<string, number> = {};
  const pults = list.flatMap((x) => x.people.remotes);
  const air = real.flatMap((x) => x.people.screens);
  const hello = [...readers, ...list.filter((x) => x.demo).flatMap((x) => x.people.screens)];
  const everyone = [...hello, ...air, ...pults];
  const kind = (k: Kind) => everyone.filter((x) => x === k).length;
  const busy: Record<string, number> = pults.length ? { pult: pults.length } : {};
  const does = (what: string, n: number) => n && (busy[what] = (busy[what] ?? 0) + n);
  does("read", readers.length);
  // Пробу на лендинге ещё не нажали: человек читает страницу
  for (const x of list) does(x.demo && x.doing === "wait" ? "read" : x.doing, x.people.screens.length);
  for (const x of real) {
    // Остался только пульт, или все только что ушли: комната ждёт их ещё минуту
    const what = x.screens.length ? x.doing : "off";
    doing[what] = (doing[what] ?? 0) + 1;
  }
  return {
    taken: list.length,
    rooms: real.length,
    demos: list.length - real.length,
    tv: screens.filter((x) => x === "tv").length,
    pc: screens.filter((x) => x === "pc").length,
    phone: screens.filter((x) => x === "phone").length,
    remotes: real.reduce((sum, x) => sum + x.remotes.length, 0),
    doing,
    people: {
      all: everyone.length,
      from: { hello: hello.length, air: air.length, pult: pults.length },
      kinds: { tv: kind("tv"), pc: kind("pc"), phone: kind("phone") },
      doing: busy,
    },
  };
}
export type Census = ReturnType<typeof census>;
