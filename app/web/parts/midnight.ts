/** «В полночь» на пульте: что будет, репетиция и выход. */
import { sure } from "../sure.ts";
import {
  alertText,
  type Choice,
  CHOICES,
  COUNTRIES,
  DEFAULT,
  lands,
  NAMES,
  noAddress,
  plan,
  sceneAt,
  unavailable,
} from "../../server/parts/midnight-plan.ts";
import type { View } from "../../shared.ts";
import { now } from "../time.ts";
import { local, zone } from "../zone.ts";
import { icon } from "../dom.ts";
import "./midnight-remote.css";
import { TOWER } from "./tower.ts";

const ABOUT: Record<Choice, string> = {
  bells: "Поздравит Аркадий, пробьют наши часы",
  show: "Аркадий, запись обращения, бой курантов",
  tv: "За 6 минут эфир сам замолчит",
};
const hhmm = (d: Date) => d.toLocaleTimeString("ru", { hour: "2-digit", minute: "2-digit" });

/** Полночь сейчас на экране */
export const midnightOn = (p: View) =>
  !!p.midnight &&
  !p.midnight.announcement &&
  p.on &&
  p.mode !== "tv" &&
  p.story?.name !== "moment" &&
  sceneAt(plan(p.midnight), now()) !== "";

type Act = (a: string, x?: string | number) => void;

function rehearsal(p: View) {
  return p.midnight?.choice === "show" && p.midnight.rec
    ? "Репетиция с записью обращения"
    : "Репетиция с Аркадием и нашими часами";
}

function countries(after: Element, act: Act) {
  const panel = document.createElement("div");
  panel.className = "eve-countries";
  panel.hidden = true;
  panel.setAttribute("role", "group");
  panel.setAttribute("aria-label", "Страна для встречи Нового года");
  panel.innerHTML = "<p></p>";
  const flags = { ru: "🇷🇺", by: "🇧🇾", kz: "🇰🇿", ua: "🇺🇦" };
  const buttons = lands.map((code) => {
    const button = document.createElement("button");
    button.dataset.country = code;
    button.innerHTML = `<i aria-hidden="true">${flags[code]}</i>${COUNTRIES[code]}`;
    button.onclick = () => act("country", code);
    panel.append(button);
    return button;
  });
  const notice = document.createElement("p");
  notice.className = "eve-unavailable";
  notice.setAttribute("role", "status");
  notice.innerHTML =
    "<b></b> Посмотрите обращение на местном телеканале и возвращайтесь к нам. В полночь у нас будут Аркадий и куранты.";
  panel.append(notice);
  after.after(panel);
  return (p: View) => {
    const e = p.midnight;
    panel.hidden = !e || e.drill || midnightOn(p);
    if (!e || panel.hidden) return;
    const country = e.country ?? "ru";
    const prompt = country === "ru" ? "Чьё обращение включить?" : "Какую страну выбрать?";
    panel.querySelector("p")!.textContent =
      e.choice !== "show"
        ? "Страна для обращения"
        : e.confirmed
          ? prompt
          : `${prompt} По умолчанию: ${COUNTRIES[country]}`;
    notice.hidden = !noAddress(e);
    if (!notice.hidden) {
      const title = notice.querySelector("b")!;
      const text = unavailable(country);
      if (title.textContent !== text) title.textContent = text;
    }
    buttons.forEach((b, i) => {
      b.ariaPressed = String(e.choice === "show" && lands[i] === country);
    });
  };
}

/** Напоминание остаётся на месте при смене вкладки. Новое предупреждение показываем даже после закрытия первого. */
export function mountReminder(choose: () => void) {
  const box = document.createElement("aside");
  box.id = "eve-reminder";
  box.hidden = true;
  box.innerHTML = `<p role="status"></p><button data-k="choose">Выбрать, что смотреть</button>
    <button data-k="close" aria-label="Закрыть">${icon("M6 6l12 12M6 18L18 6")}</button>`;
  document.body.append(box);
  let current = "";
  let dismissed = "";
  function close() {
    dismissed = current;
    box.hidden = true;
  }
  box.querySelector<HTMLButtonElement>("[data-k=close]")!.onclick = close;
  box.querySelector<HTMLButtonElement>("[data-k=choose]")!.onclick = () => {
    close();
    choose();
  };
  return (p: View) => {
    const e = p.midnight;
    current = e?.reminder ? `${p.era}:${e.at}:${e.country}:${e.reminder}` : "";
    box.hidden = !current || current === dismissed || midnightOn(p);
    if (e?.reminder && !box.hidden) {
      const text = alertText(e, e.reminder);
      if (box.firstElementChild!.textContent !== text) box.firstElementChild!.textContent = text;
    }
  };
}

export function mount(root: HTMLElement, act: Act) {
  root.id = "eve-remote";
  root.innerHTML = `<h2 class="mem">В полночь</h2><div class="picks"></div><p class="tip" role="status"></p>
<button class="go" data-k="next" hidden>Дальше</button>
<button class="wide" data-k="zone" hidden></button><button class="wide" data-k="off" hidden>Выйти из полуночи к музыке</button>
<div class="g g2" data-k="try"><button>Репетиция целиком</button><button>Только куранты</button></div>`;
  const $ = (s: string) => root.querySelector<HTMLElement>(s)!;
  const picks = CHOICES.map((c) => {
    const b = document.createElement("button");
    b.innerHTML = `<i>${icon("M5 12.500l4.500 4.500L19 7.500")}</i><span><b></b><small></small></span>`;
    b.querySelector("b")!.textContent = NAMES[c];
    b.querySelector("small")!.textContent = ABOUT[c];
    b.onclick = () => act("eve", c);
    $(".picks").append(b);
    return b;
  });
  const drawCountries = countries($(".picks"), act);
  const next = $("[data-k=next]");
  next.onclick = () => act("next");
  let phone: number | null = null;
  $("[data-k=zone]").onclick = () => phone !== null && act("zone", phone);
  const off = $("[data-k=off]");
  let announcement = false;
  off.onclick = async () => {
    if (announcement) return act("eve", "off");
    if (await sure("Выйти из полуночи?", "Выйти", "На телевизоре снова пойдёт музыка")) act("eve", "off");
  };
  const [whole, short] = $("[data-k=try]").children as unknown as HTMLButtonElement[];
  whole!.onclick = () => act("drill", "full");
  short!.onclick = () => act("drill", "short");

  return (p: View) => {
    const e = p.midnight;
    root.hidden = !e;
    if (!e) return;
    const on = midnightOn(p);
    const locked = on || e.drill;
    CHOICES.forEach((c, i) => {
      picks[i]!.ariaPressed = String((p.eve ?? DEFAULT) === c);
      picks[i]!.disabled = locked;
      if (c === "show") {
        picks[i]!.querySelector("b")!.textContent = noAddress(e) ? "Встречаем Новый год с Аркадием" : NAMES.show;
        picks[i]!.querySelector("small")!.textContent = noAddress(e) ? "Без обращения президента" : ABOUT.show;
      }
    });
    drawCountries(p);
    next.hidden = !e.canSkip;
    const show = e.choice === "show";
    const status =
      show && !noAddress(e)
        ? e.rec
          ? `${COUNTRIES[e.country ?? "ru"]}: запись готова. `
          : "Записи пока нет. Если не успеет, будут Аркадий и куранты. "
        : "";
    $(".tip").textContent = e.canSkip
      ? "Нажмите «Дальше», чтобы перейти к поздравлению и музыке"
      : e.drill
        ? rehearsal(p)
        : on
          ? "Идёт прямо сейчас. Можно менять громкость"
          : `${status}Часы на экране показывают ${hhmm(local())}`;
    // Пояс телевизора бывает забыт с прошлого владельца, у телефона он почти всегда верный
    phone = zone === "" ? null : Number(zone);
    const differs = phone !== null && p.zone !== undefined && phone !== p.zone;
    $("[data-k=zone]").hidden = !differs || locked;
    if (differs)
      $("[data-k=zone]").textContent = `На телефоне ${hhmm(new Date(now()))}. Поставить на экране это же время`;
    announcement = !!e.announcement;
    off.textContent = announcement ? "Пропустить объявление" : "Выйти из полуночи к музыке";
    off.hidden = !on && !announcement;
    $("[data-k=try]").hidden = locked || announcement || !p.on || p.mode === "tv";
  };
}

/** Большая плитка на первой вкладке: обращение президента и куранты одним нажатием */
export function mountTile(tile: HTMLButtonElement, act: Act) {
  tile.id = "eve-tile";
  tile.innerHTML = `${TOWER}<span><time>В полночь</time><b>Президент и куранты</b><small></small></span><i class="sw"></i>`;
  const drawCountries = countries(tile, act);
  tile.onclick = () => act("eve", tile.ariaPressed === "true" ? "bells" : "show");
  return (p: View) => {
    const e = p.midnight;
    tile.hidden = !e;
    drawCountries(p);
    if (!e) return;
    const choice = p.eve ?? DEFAULT;
    tile.disabled = e.drill || midnightOn(p);
    tile.querySelector("b")!.textContent = noAddress(e) ? "Встречаем с Аркадием" : NAMES.show;
    tile.ariaPressed = String(choice === "show");
    tile.querySelector("small")!.textContent = e.drill
      ? rehearsal(p)
      : tile.disabled
        ? "Идёт прямо сейчас"
        : noAddress(e)
          ? "В полночь будут Аркадий и наши часы"
          : choice === "show"
            ? `${COUNTRIES[e.country ?? "ru"]} · ${e.rec ? "запись готова" : "ждём запись, иначе пробьют наши часы"}`
            : choice === "tv"
              ? "Выключено: в полночь эфир молчит"
              : "Выключено: будут Аркадий и наши часы";
  };
}
