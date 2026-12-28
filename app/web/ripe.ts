/** Можно ли сейчас сменить страницу на новую. Здесь только правила, сама смена в fresh.ts.
 *  Сомневаемся: остаёмся на прежней. Старая страница это нормально, сорванный эфир нет */

/** На одном экране не чаще раза в десять минут */
const REST = 10 * 60_000;
/** Столько страницу телевизора не трогали: рядом никого, моргнуть не страшно */
const CALM = 60_000;
/** За столько после возвращения пульт успевает узнать о выкладке. Дальше им уже пользуются */
const BACK = 10_000;

/** Когда страница менялась в последний раз и на какие метки уже пробовала */
export type Tries = { at: number; marks: string[] };
export function tries(text: string | null): Tries {
  try {
    const { at, marks } = JSON.parse(text || "") as Partial<Tries>;
    if (typeof at === "number" && Array.isArray(marks)) return { at, marks };
  } catch {
    // пусто или испорчено: значит, ещё не пробовали
  }
  return { at: -Infinity, marks: [] };
}
/** Одну метку пробуем один раз, иначе страница, которая не открывается, ходила бы по кругу. Часы могли подвести и назад */
export const may = ({ at, marks }: Tries, mark: string, now: number) =>
  marks.indexOf(mark) < 0 && Math.abs(now - at) >= REST;

/** Экран, где вечер не включён */
export type Quiet = {
  /** Связь есть, и вечер точно не включён */
  off: boolean;
  /** Развёрнут на весь экран: после обновления развернуть сможет только человек */
  wide: boolean;
  /** Поверх что-то открыто: доска с цифрами, просьба нажать */
  open: boolean;
  /** Сколько миллисекунд страницу не трогали */
  calm: number;
};
export const quiet = (x: Quiet) => x.off && !x.wide && !x.open && x.calm >= CALM;

/** Пульт, к которому вернулись из фона */
export type Pocket = {
  /** Сколько миллисекунд назад вернулись. Не уходили: Infinity */
  back: number;
  /** С тех пор уже трогали */
  touched: boolean;
  /** Открыта шторка, карточка урока или вопрос «точно?» */
  open: boolean;
  /** В поле что-то набрано */
  typed: boolean;
  /** Эфир идёт на этом же телефоне: звук при погасшем экране слишком хрупкий */
  air: boolean;
};
export const pocket = (x: Pocket) => x.back <= BACK && !x.touched && !x.open && !x.typed && !x.air;

/** Экран, где вечер идёт. Меняем страницу только между песнями и только если всё спокойно */
export type Air = {
  /** Сервер на связи, иначе новой странице не подключиться */
  linked: boolean;
  /** На экран смотрят: в скрытой вкладке браузер придерживает и звук, и таймеры */
  seen: boolean;
  /** Вечер идёт, на экране клип, паузы нет */
  clip: boolean;
  /** Аркадий говорит или думает над ответом: новая страница повторила бы его с начала */
  talk: boolean;
  /** Поверх клипа что-то есть: настройки, код, доска с цифрами, просьба нажать ОК */
  open: boolean;
  /** Кнопку пульта ещё держат */
  held: boolean;
  /** Заставка, опенинг, «Особый момент», полночь или её репетиция */
  scene: boolean;
  /** Часы вечера */
  at: Date;
};
/** Полчаса до полуночи и полчаса после */
export function night(at: Date) {
  const minute = at.getHours() * 60 + at.getMinutes();
  return minute >= 23 * 60 + 30 || minute < 30;
}
export const between = (x: Air) =>
  x.linked && x.seen && x.clip && !x.talk && !x.open && !x.held && !x.scene && !night(x.at);
