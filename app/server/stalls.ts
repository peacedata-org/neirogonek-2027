/** Клип встал и ждёт данных из сети. Считаем двумя способами: сколько раз, один на песню и экран, и сколько секунд он
 *  стоял. Секунды вместе с ожиданием между клипами складывает idle.ts */
import { MINUTE } from "../day.ts";
import type { Report } from "../shared.ts";
import { sane } from "./gaps.ts";
import type { Place } from "./geo.ts";
import { stood } from "./idle.ts";
import { pulse } from "./pulse.ts";

/** Клип, который браузер не открыл, сначала тоже просто стоит. Что дело не в сети, экран говорит через несколько секунд:
 *  ещё раз пробует сам и спрашивает сервер */
const SURE = 8000;
/** Пока клип стоит, экран повторяет это раз в пять секунд. Молчит дольше: связь с ним уже оборвалась, а сервер ещё не знает */
const ALIVE = 8000;
/** Экран говорит об остановке, когда клип простоял уже столько */
const TOLD = 2000;
/** Короче секунды ожидание между клипами зритель не замечает */
const SHORT = 1;
/** Дальше этой секунды клип уже шёл: он встал посреди песни, а не опоздал к её началу */
const MIDDLE = 0.5;
/** Столько отрезков и страниц помнит один вечер. В настоящем их меньше, а больше пришлёт только тот, кто балуется */
const KEEP = 200;

type Screen = { place?: Place | null; demo?: boolean; robot?: boolean; mark?: string; screen?: string };
/** since: с какого времени клип стоит, а решать рано. over: с этой песней на этом экране всё ясно. broken: клип не открылся.
 *  till: докуда по часам вечера эту остановку уже сложили в секунды, null: клип идёт. last: сколько на них было, когда
 *  экран говорил о песне в последний раз. pos: на какой секунде песни стоит. empty: пока он стоит, экран
 *  каждый раз говорит, что впереди пусто */
type Span = [from: number, to: number];
type Seen = {
  since: number;
  heard: number;
  over: boolean;
  broken: boolean;
  till: number | null;
  last: number;
  pos: number;
  empty: boolean;
};

/** Одна комната */
export class Stalls {
  private n = -1;
  private seen = new Map<Screen, Seen>();
  /** Откуда были посчитанные экраны этой песни. Обрыв часто приходит вместе с остановкой, и вернувшийся экран говорит
   *  о ней снова, уже как новый: считаем не больше, чем экранов оттуда сейчас на связи */
  private done: string[] = [];
  /** Часы вечера, мс: идут, только пока на экране смотрят клип. Меню, игра, передача, пауза и пустая комната их
   *  останавливают. По ним считаем и простой, и просмотр: больше, чем смотрели на самом деле, простоя не выйдет, что бы
   *  экран ни прислал. back: с какого места они идут без остановки, beat: когда на них смотрели, shown: сколько уже отдали */
  private air = 0;
  private on = false;
  private back = 0;
  private beat = 0;
  private shown = 0;
  /** С какого места этих часов верим отчёту о паузе: экран подключился или прислал прошлый такой отчёт. После обрыва и
   *  перезапуска сервера он назовёт и то ожидание, которое мы уже сложили: лучше недосчитать, чем посчитать дважды */
  private from = new WeakMap<Screen, number>();
  /** Какие отрезки этих часов уже сложены в простой, по порядку. Вечер стоит, когда стоит хотя бы один экран: два
   *  телевизора вместе это одно ожидание, а не два */
  private halts: Span[] = [];
  /** Какая страница вела вечер и с какого места часов. Делим по ней и просмотр, и простой: доля версии честная */
  private pages: { at: number; mark?: string }[] = [];
  /** На этих экранах клип хоть раз шёл. Номер экрана переживает обрыв связи и смену страницы */
  private went = new Set<string>();
  /** На каком номере песни клип у этого экрана не открылся: его пауза это не сеть */
  private spoiled = new WeakMap<Screen, number>();
  /** Сколько секунд этот экран уже простоял, пока ждал клип этой песни. Отчёт о паузе между клипами назовёт их ещё раз */
  private waited = new WeakMap<Screen, { n: number; s: number }>();
  /** Когда по часам вечера какой экран ждал сеть. По номеру экрана: на плохой связи он то и дело возвращается как новый */
  private dry = new Map<string, Span[]>();
  /** Для сравнения вечеров нужны обычные часы и один счёт на все экраны. Подсказка его не обнуляет. */
  private recent: Span[] = [];
  private reset = 0;
  constructor(
    private room = "",
    private clock: () => number = Date.now,
  ) {}

  /** Часы вечера. on: сейчас смотрят клип, mark: на какой странице. Зовут перед каждой переменой, после неё и раз в секунду */
  tick(on: boolean, mark?: string) {
    const now = this.clock();
    if (on && this.on) this.air += Math.max(0, now - this.beat);
    if (on && !this.on) this.back = this.air;
    Object.assign(this, { on, beat: now });
    if (this.pages.length && this.pages.at(-1)!.mark === mark) return;
    this.pages.push({ at: this.air, mark });
    if (this.pages.length > KEEP) this.pages.shift();
  }
  /** Сколько минут смотрели клипы с прошлого раза, по страницам */
  minutes() {
    const parts = this.split([this.shown, this.air]);
    this.shown = this.air;
    return parts.map(({ mark, ms }) => ({ mark, minutes: ms / MINUTE }));
  }
  /** Отрезок часов по страницам, которые тогда вели вечер */
  private split([from, to]: Span) {
    return this.pages.flatMap(({ at, mark }, i) => {
      const ms = Math.min(to, this.pages[i + 1]?.at ?? to) - Math.max(from, i ? at : 0);
      return ms > 0 ? [{ mark, ms }] : [];
    });
  }
  join(who: Screen) {
    this.from.set(who, this.air);
  }
  waitedRecently(window: number, enough: number) {
    const since = this.clock() - window;
    this.recent = this.recent.filter(([, to]) => to > since); // старое уже не понадобится, а зовут нас раз в секунду
    return this.recent.reduce((s, [a, b]) => s + Math.max(0, b - Math.max(a, since)), 0) >= enough * 1000;
  }
  forget() {
    this.dry.clear();
    this.reset = this.air;
  }
  /** За последние window мс этих часов экран прождал сеть enough секунд и больше. Сказали об этом, и счёт с нуля. Иначе
   *  беда у всех прошла бы, а секунды от неё остались, и подсказка о слабой связи (weak.ts) пришла бы зрителю зря */
  thirsty({ screen = "" }: Screen, window: number, enough: number) {
    const since = this.air - window;
    const ms = (this.dry.get(screen) ?? []).reduce((s, [a, b]) => s + Math.max(0, b - Math.max(a, since)), 0);
    return ms >= enough * 1000 && this.dry.delete(screen);
  }

  /** Экран рассказал о песне. n: какая песня в комнате. talk: Аркадий её как раз объявляет, и паузы зритель не замечает */
  hear(who: Screen, r: Report, n: number, talk = false) {
    const now = this.clock();
    if (n !== this.n) {
      // Песню сменили, не дождавшись клипа: он всё-таки стоял
      for (const [x, its] of this.seen) this.end(x, its);
      this.seen.clear();
      this.done = [];
      this.n = n;
    }
    if (r.n === n) this.look(who, r, talk, now);
    // Песня нынешняя или только что сменилась. О других номерах говорит чужой вечер или выдумка
    const gap = r.n > 0 && (r.n === n || r.n === n - 1) && r.gap && sane(r.gap);
    if (!gap) return;
    const its = this.waited.get(who);
    const from = this.from.get(who) ?? this.air;
    this.waited.delete(who);
    this.from.set(who, this.air);
    if ((this.spoiled.get(who) ?? -2) >= r.n - 1) return;
    // Ожидание кончилось только что. Пока оно длилось, экран мог говорить, что стоит: дважды одно время не сложим.
    // Посреди ожидания бывает и пауза с пульта, поэтому вычитаем секунды, а не смотрим на часы
    const wait = gap.wait - gap.talk;
    const rest = wait - (its && its.n >= r.n - 1 ? its.s : 0);
    if (wait >= SHORT) this.spend(who, Math.max(from, this.air - rest * 1000), this.air);
  }
  /** Что с клипом этой песни на этом экране */
  private look(who: Screen, r: Report, talk: boolean, now: number) {
    const fresh: Seen = { since: 0, heard: now, over: false, broken: false, till: null, last: 0, pos: 0, empty: true };
    const its = this.seen.get(who) ?? fresh;
    this.seen.set(who, its);
    // От прошлого отчёта верим лишь первым восьми секундам, даже если связь так и не закрылась.
    if (its.till !== null && this.air > its.last + ALIVE && !r.broken) this.end(who, its);
    Object.assign(its, { heard: now, last: this.air });
    if (r.broken) {
      Object.assign(its, { since: 0, over: true, broken: true, till: null });
      this.spoiled.set(who, this.n);
    }
    if (its.broken) return;
    if (r.stuck) {
      its.pos = r.pos ?? 0;
      // В меню и в игре песня всего лишь фон: стоит она там или идёт, зритель не видит
      if (its.till === null) its.empty = true;
      if (this.on) its.till ??= Math.max(this.air - TOLD, this.back, this.from.get(who) ?? this.air);
      if (!its.over) its.since ||= now;
    }
    if (r.stuck && !r.empty) its.empty = false;
    if (talk && its.till !== null) its.till = this.air;
    // Пока не ясно, что дело в сети, ничего не считаем
    const sure = its.over || !r.stuck || now - its.since >= SURE;
    if (its.since && sure) this.count(who, its);
    if (sure) {
      this.stand(who, its, this.air);
      if (its.till !== null) its.till = r.stuck ? this.air : null;
      its.empty = !r.stuck || !!r.empty;
    }
    if (r.stuck || !r.pos) return;
    if (this.went.size > 50) this.went.clear(); // столько экранов в одном вечере не бывает
    this.went.add(who.screen ?? "");
  }
  /** Экран закрыли или потеряли */
  leave(who: Screen) {
    const its = this.seen.get(who);
    if (its) this.end(who, its);
    this.seen.delete(who);
  }

  /** Больше об этой песне экран не расскажет. Стоял ли он после последнего слова, не знаем: верим недолго */
  private end(who: Screen, its: Seen) {
    if (its.since) this.count(who, its);
    this.stand(who, its, Math.min(this.air, its.last + ALIVE));
    its.till = null;
  }
  private stand(who: Screen, { till, pos, empty }: Seen, to: number) {
    if (till === null) return;
    this.spend(who, till, to);
    if (empty && !who.demo && !who.robot && to > till) this.parch(who, till, to);
    if (pos > MIDDLE) return;
    const was = this.waited.get(who);
    this.waited.set(who, { n: this.n, s: (was?.n === this.n ? was.s : 0) + Math.max(0, to - till) / 1000 });
  }
  private parch({ screen = "" }: Screen, from: number, to: number) {
    const offset = this.beat - this.air;
    this.add([from + offset, to + offset], this.recent);
    if (this.dry.size > 50) this.dry.clear(); // столько экранов в одном вечере не бывает
    const list = this.dry.get(screen) ?? [];
    // Прежняя связь этого экрана могла досказать своё позже новой: дважды одно время не сложим
    const start = Math.max(from, this.reset, list.at(-1)?.[1] ?? 0);
    if (to > start) this.dry.set(screen, [...list, [start, to] satisfies Span].slice(-KEEP));
  }
  private spend(who: Screen, from: number, to: number) {
    if (to <= from || who.demo || who.robot) return;
    for (const { mark, ms } of this.add([from, to]).flatMap((x) => this.split(x)))
      stood(this.room, { mark }, ms / 1000);
  }
  /** Кладёт отрезок к уже сложенным. Отдаёт то, чего в них ещё не было */
  private add([from, to]: Span, spans = this.halts) {
    const fresh: Span[] = [];
    const rest: Span[] = [];
    const whole: Span = [from, to];
    let at = from;
    for (const x of spans) {
      const [a, b] = x;
      if (b < from || a > to) {
        rest.push(x);
        continue;
      }
      if (a > at) fresh.push([at, a]);
      at = Math.max(at, b);
      whole[0] = Math.min(whole[0], a);
      whole[1] = Math.max(whole[1], b);
    }
    if (to > at) fresh.push([at, to]);
    spans.splice(0, spans.length, ...rest, whole);
    spans.sort(([a], [b]) => a - b);
    if (spans.length > KEEP) {
      if (spans === this.halts) spans.splice(0, 2, [spans[0]![0], spans[1]![1]]);
      else spans.shift();
    }
    return fresh;
  }
  private count(who: Screen, its: Seen) {
    Object.assign(its, { since: 0, over: true });
    if (this.on && !who.demo && !who.robot) {
      const first = !this.went.has(who.screen ?? "");
      if (first || its.pos > MIDDLE) pulse.count(`halt:${first ? "first" : "stop"}:${pulse.own(who.mark)}`);
    }
    if (!who.place) return;
    const from = ({ place }: Screen) => `${place?.area}|${place?.net}`;
    const here = from(who);
    const fresh = this.clock() - ALIVE;
    const screens = [...this.seen].filter(([x, { heard }]) => from(x) === here && (x === who || heard > fresh));
    if (this.done.filter((x) => x === here).length >= screens.length) return;
    this.done.push(here);
    pulse.placed("stall", who.place);
  }
}
