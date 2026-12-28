/** Новая версия, когда вечер идёт: между песнями эфир переходит в рамку с новой страницей. Перезагрузка сорвала бы полный
 *  экран, а в Firefox и звук. Рамку держит внешнее окно (shell.ts), здесь то, что решает страница, которая сейчас в эфире. */
import { free, note } from "./fresh.ts";
import { hear, heir, home, type Kit, tell } from "./home.ts";
import { type Air, between } from "./ripe.ts";
import { makeShell } from "./shell.ts";

/** Игра или передача надолго: вторая страница всё это время держала бы память. Уберём, а вернутся к песням, поставим снова */
const AWAY = 60;

type Hooks = {
  room: () => string;
  now: () => Air;
  /** Картинка идёт ровно, сеть свободна: можно грузить вторую страницу */
  calm: () => boolean;
  /** Освободить видео и отдать новой странице то, что ей пригодится. С этой секунды экран тёмный */
  give: () => Kit;
  /** Новая не вышла: играем дальше сами */
  stay: () => void;
  /** Совсем уйти: связь, звук, таймеры, всё, что висит на окне */
  leave: () => void;
  picture: HTMLElement;
};

export function makeSwap({ room, now, calm, give, stay, leave, picture }: Hooks) {
  /** Метка страницы, которая грузится или ждёт в рамке */
  let asked = "";
  let ready = false;
  let passing = false;
  let away = 0;
  const forget = () => {
    asked = "";
    ready = passing = false;
  };
  hear(() => home, {
    // Пока мы ждали, сервер могли обновить ещё раз, а в памяти браузера лежать прежняя страница
    set({ mark }) {
      if (mark === asked) ready = true;
      else drop();
    },
    lost() {
      note(asked);
      forget();
    },
    stay() {
      forget();
      stay();
    },
    bye: leave,
  });
  function drop() {
    tell(home, "drop");
    forget();
  }

  return {
    /** Эфир уже отдаём: прежняя страница больше ничего не рисует и не играет */
    get passing() {
      return passing;
    },
    /** Раз в секунду. mark: метка новой страницы, пусто: обновляться не надо */
    second(mark: string) {
      if (passing || (!mark && !asked)) return;
      away = now().clip ? 0 : away + 1;
      if (asked && (asked !== mark || away > AWAY)) return drop();
      if (asked || !free(mark) || !calm() || !between(now())) return;
      if (!heir) makeShell(leave, picture);
      asked = mark;
      tell(home, "ask", { room: room(), path: location.pathname });
    },
    /** Замена вот-вот: Аркадия заранее не зовём. Сервер отдаст его слова вместе с новой песней, и начнёт их уже новая страница */
    soon: () => ready && between(now()),
    /** Песня сменилась. true: дальше играет новая страница */
    pass() {
      if (!ready || !between(now()) || !note(asked)) return false;
      passing = true;
      tell(home, "pass", { kit: give() });
      return true;
    },
  };
}
