/** «В полночь» на пульте: что будет, репетиция и выход. */
import { sure } from "../sure.ts";
import { type Choice, CHOICES, DEFAULT, NAMES, plan, sceneAt } from "../../server/parts/midnight-plan.ts";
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
  !!p.midnight && p.on && p.mode !== "tv" && p.story?.name !== "moment" && sceneAt(plan(p.midnight), now()) !== "";

export function mount(root: HTMLElement, act: (a: string, x?: string | number) => void) {
  root.id = "eve-remote";
  root.innerHTML = `<h2 class="mem">В полночь</h2><div class="picks"></div><p class="tip" role="status"></p>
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
  let phone: number | null = null;
  $("[data-k=zone]").onclick = () => phone !== null && act("zone", phone);
  $("[data-k=off]").onclick = async () => {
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
    CHOICES.forEach((c, i) => {
      picks[i]!.ariaPressed = String((p.eve ?? DEFAULT) === c);
      picks[i]!.disabled = on;
    });
    const wait =
      p.eve !== "show"
        ? ""
        : e.rec && !e.drill
          ? "Запись готова, телевизор скачает её заранее. "
          : "Записи пока нет: она появляется 31 декабря после 15:00 по Москве. Не успеет, пробьют наши часы. ";
    $(".tip").textContent = on
      ? "Идёт прямо сейчас. Громкость работает, остальные кнопки ждут"
      : `${wait}Часы на экране показывают ${hhmm(local())}`;
    // Пояс телевизора бывает забыт с прошлого владельца, у телефона он почти всегда верный
    phone = zone === "" ? null : Number(zone);
    const differs = phone !== null && p.zone !== undefined && phone !== p.zone;
    $("[data-k=zone]").hidden = !differs || on;
    if (differs)
      $("[data-k=zone]").textContent = `На телефоне ${hhmm(new Date(now()))}. Поставить на экране это же время`;
    $("[data-k=off]").hidden = !on;
    $("[data-k=try]").hidden = on || e.drill || !p.on || p.mode === "tv";
  };
}

/** Большая плитка на первой вкладке: обращение президента и куранты одним нажатием */
export function mountTile(tile: HTMLButtonElement, act: (a: string, x?: string | number) => void) {
  tile.id = "eve-tile";
  tile.innerHTML = `${TOWER}<span><time>23:55</time><b>Президент и куранты</b><small></small></span><i class="sw"></i>`;
  tile.onclick = () => act("eve", tile.ariaPressed === "true" ? "bells" : "show");
  return (p: View) => {
    const e = p.midnight;
    tile.hidden = !e;
    if (!e) return;
    const choice = p.eve ?? DEFAULT;
    tile.disabled = midnightOn(p);
    tile.ariaPressed = String(choice === "show");
    tile.querySelector("small")!.textContent = tile.disabled
      ? "Идёт прямо сейчас"
      : choice === "show"
        ? e.rec && !e.rec.test
          ? "Включено, запись готова"
          : "Включено. Запись появится 31 декабря"
        : choice === "tv"
          ? "Выключено: в полночь эфир молчит"
          : "Выключено: будут Аркадий и наши часы";
  };
}
