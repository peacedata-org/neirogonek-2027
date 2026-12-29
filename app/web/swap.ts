/** Новая версия, когда вечер идёт: между песнями или на паузе эфир переходит в рамку с новой страницей. Перезагрузка
 *  сорвала бы полный экран, а в Firefox и звук. Рамку держит внешнее окно (shell.ts), здесь то, что решает страница,
 *  которая сейчас в эфире. */
import { swapPath } from "../shared.ts";
import { complain } from "./fail.ts";
import { free, midway, note } from "./fresh.ts";
import { hear, heir, home, type Kit, tell } from "./home.ts";
import { type Air, between, resting } from "./ripe.ts";
import { makeShell } from "./shell.ts";

/** Игра или передача надолго: вторая страница всё это время держала бы память. Уберём, а вернутся к песням, поставим снова.
 *  Больше минуты: на паузе она как раз столько и ждёт (CALM в ripe.ts) */
const AWAY = 70;

type Hooks = {
  room: () => string;
  now: () => Air;
  /** Картинка идёт ровно, сеть свободна: можно грузить вторую страницу */
  calm: () => boolean;
  /** Освободить плееры и отдать новой странице то, что ей пригодится. С этой секунды экран тёмный */
  give: () => Kit;
  /** Новая не вышла, плееры снова наши: играем дальше */
  stay: () => void;
  /** Совсем уйти: связь, таймеры, всё, что висит на окне */
  leave: () => void;
  picture: HTMLElement;
};

export function makeSwap({ room, now, calm, give, stay, leave, picture }: Hooks) {
  /** Метка страницы, которая грузится или ждёт в рамке */
  let asked = "";
  let ready = false;
  let passing = false;
  let away = 0;
  /** Номер попытки. После смены страницы считает уже другая, поэтому от времени, а не от единицы */
  let turn = Date.now();
  const forget = () => {
    asked = "";
    ready = passing = false;
  };
  hear(() => home, {
    set({ mark, turn: its }) {
      if (its !== turn || !asked) return;
      if (mark === asked) return void (ready = true);
      // Посредник или память браузера отдали не ту страницу: второй раз не просим. Без связи мы и сами могли
      // не знать, что сервер обновили ещё раз, тогда это не беда
      if (now().linked) {
        note(asked);
        complain("Fresh page: another page came");
      }
      drop();
    },
    lost({ turn: its }) {
      if (its !== turn || !asked) return;
      note(asked);
      back();
    },
    stay: ({ turn: its }) => its === turn && back(),
    bye: leave,
  });
  /** Новой страницы больше нет. Упала, когда плееры мы уже освободили: она их не брала или у неё их забрали, берём себе.
   *  Об одном и том же окно может сказать дважды: и lost, и stay */
  function back() {
    const given = passing;
    forget();
    if (given) stay();
  }
  function drop() {
    tell(home, "drop");
    forget();
  }
  /** true: дальше играет новая страница */
  function pass() {
    // Рубильник слушаем до последнего мига
    if (!ready || !midway(asked) || !(between(now()) || resting(now())) || !note(asked)) return false;
    passing = true;
    tell(home, "pass", { kit: give() });
    return true;
  }

  return {
    /** Плееры у новой страницы: прежняя ничего не рисует и не играет, но готова продолжить */
    get passing() {
      return passing;
    },
    /** Раз в секунду. mark: метка новой страницы, пусто: обновляться не надо */
    second(mark: string) {
      const to = mark && midway(mark) ? mark : "";
      if (passing || (!to && !asked)) return;
      const air = now();
      const rests = resting(air);
      away = air.clip || rests ? 0 : away + 1;
      if (asked && (asked !== to || away > AWAY)) return drop();
      // На паузе конца песни не ждём: загрузилась, и сразу меняемся
      if (asked) {
        if (rests) pass();
        return;
      }
      if (!free(to) || !(rests || (calm() && between(air)))) return;
      if (!heir) makeShell(leave, picture);
      asked = to;
      tell(home, "ask", { room: room(), path: swapPath(to), turn: ++turn });
    },
    /** Замена вот-вот: Аркадия заранее не зовём. Сервер отдаст его слова вместе с новой песней, и начнёт их уже новая страница */
    soon: () => ready && between(now()),
    /** Песня сменилась */
    pass,
  };
}
