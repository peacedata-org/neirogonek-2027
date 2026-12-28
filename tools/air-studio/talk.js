// В студии ток-шоу два гостя. Статичная декорация общая для доски и монитора телефона.
import { dishes, ownTotal } from "./program.js";

const set = `<svg viewBox="0 0 625 320" preserveAspectRatio="none" aria-hidden="true">
  <path fill="#24165b" d="M0 0H625V320H0Z"/>
  <path fill="#39209b" d="M0 24 312 4 625 24V289H0Z"/>
  <path fill="#5833cc" d="M0 65Q312 4 625 65V230Q312 153 0 230Z"/>
  <path fill="none" stroke="#9971f4" stroke-width="4" d="M0 61Q312 0 625 61M0 71Q312 10 625 71M0 234Q312 158 625 234"/>
  <path fill="none" stroke="#39209b" stroke-width="11" d="M-5 212Q312 148 630 212M-5 192Q312 128 630 192"/>
  <path fill="#7651e4" d="M20 0h38l223 226-154 6zM605 0h-38L344 226l154 6z"/>
  <path fill="#9571ef" d="M57 0h8l137 143-24-9zM568 0h-8L423 143l24-9z"/>
  <path fill="#4122ae" d="M0 71l79 104L0 196zM625 71l-79 104 79 21z"/>
  <path fill="#24165b" d="M0 203Q313 151 625 203V320H0Z"/>
  <path fill="#101015" d="M0 227Q312 197 625 227V320H0Z"/>
  <path fill="#8562ec" d="M0 233Q312 205 625 233V243H0Z"/>
  <path d="M0 47Q311-17 625 47" fill="none" stroke="#fff9e9" stroke-width="5.5" stroke-dasharray=".1 16" stroke-linecap="round"/>
  <path fill="#fff9e9" d="M76 46l3 13 13 3-13 3-3 13-3-13-13-3 13-3zM554 74l3 12 12 3-12 3-3 12-3-12-12-3 12-3zM41 137l2 7 8 2-8 2-2 7-2-7-8-2 8-2z"/>
  <path fill="#e2ff39" d="M500 33l3 9 10 3-10 2-3 11-2-11-10-2 10-3zM125 86l2 7 8 2-8 2-2 7-2-7-8-2 8-2zM584 121l2 8 8 2-8 2-2 8-2-8-8-2 8-2z"/>
</svg>`;

function microphone(flip) {
  return `<g transform="${flip ? "translate(625 0) scale(-1 1)" : ""}">
    <path d="M284 234v-36l-20-19" fill="none" stroke="#101015" stroke-width="8"/>
    <path d="M282 225v-26l-18-18" fill="none" stroke="#c7c0eb" stroke-width="2.4"/>
    <path d="M267 237q1-9 10-9h16q8 0 10 9Z" fill="#101015" stroke="#fff9e9" stroke-width="2.6"/>
    <g transform="translate(249 166) rotate(-45)">
      <path d="M-11 0h22l-5 32H-6Z" fill="#101015" stroke="#fff9e9" stroke-width="2.4"/>
      <circle r="14" cy="-4" fill="#101015" stroke="#fff9e9" stroke-width="3"/>
      <path d="M-8 -7H8M-10 -2H10M-7 3H7" stroke="#b3a5e5" stroke-width="2.4"/>
      <path d="M-7 14H7" stroke="#ff4488" stroke-width="4"/>
    </g>
  </g>`;
}

function questionCard(x, y, angle, color, scale = 1) {
  return `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${scale})" stroke="#101015">
    <path d="M-52 -56h104v93h-36l-23 23v-23h-45z" fill="${color}" stroke-width="5"/>
    <path d="M-17 -22q0 -17 17 -17 18 0 18 14 0 11 -18 17v8M0 11v9" fill="none" stroke-width="10"/>
  </g>`;
}

export function questionSet(cards = [
  questionCard(207, 125, -17, "#51eee0"),
  questionCard(418, 125, 17, "#e2ff39"),
  questionCard(312, 101, 0, "#ff4488"),
]) {
  return `${set}<svg viewBox="0 0 625 265" aria-hidden="true">${cards.join("")}</svg>`;
}

// Показываем, сколько вопросов уже есть, без пустых мест и чужих ответов.
export function collect(doc, layers, ready) {
  const phone = doc.body.classList.contains("solo");
  const caption = phone ? doc.createElement("div") : doc.getElementById("sub");
  if (phone) {
    caption.id = "cap";
    caption.append(doc.createElement("span"));
    doc.getElementById("tv").append(caption);
  }
  caption.classList.add("collect-reply");
  caption.firstElementChild.textContent = ready
    ? "Про поездки записал. Кто взял с собой весь шкаф?"
    : "Про детство записал. Фотографии пока не достаём!";
  const wall = doc.getElementById("wall");
  const board = wall?.offsetWidth ? wall : doc.getElementById("intro");
  const count = ready ? ownTotal : 2;
  const colors = ["#51eee0", "#e2ff39", "#ff4488", "#fff9e9"];
  const cards = Array.from({ length: count }, (_, i) => {
    const offset = i - (count - 1) / 2;
    return questionCard(
      312 + offset * (ready ? 67 : 130),
      106 + offset * offset * 3,
      offset * (ready ? 5 : 20),
      colors[i % colors.length],
      ready ? 0.85 : 1,
    );
  });
  board.innerHTML = `<section class="inbox">
    ${questionSet(cards)}
    <span>Вопросов: ${count}</span>
  </section>`;
  layers.push(
    ["Декорации ток-шоу", board.querySelector(".inbox svg")],
    ["Карточки гостей", board.querySelector(".inbox svg + svg")],
    ["Счётчик вопросов", board.querySelector(".inbox span")],
  );
}

export function talk(doc, layers) {
  const tv = doc.getElementById("tv");
  const wall = doc.getElementById("wall");
  const small = wall && wall.offsetWidth;
  const board = small ? wall : doc.getElementById("intro");
  const { SALAD, FUR } = dishes();
  board.innerHTML = `<section class="debate">
    ${set}
    <div class="debate-mark"><span>Пусть</span><em>ответят!</em></div>
    <svg class="guest olives" viewBox="-76 -97 152 102" aria-hidden="true">${SALAD}</svg>
    <svg class="guest herring" viewBox="-99 -86 198 90" aria-hidden="true">${FUR}</svg>
    <svg class="mics" viewBox="0 0 625 320" aria-hidden="true">${microphone(false)}${microphone(true)}</svg>
    <div class="guest-tag left"><span>Слева</span><em>Оливье</em></div>
    <div class="guest-tag right"><span>Справа</span><em>Шуба</em></div>
  </section>`;

  const add = (name, selector, text) => {
    const el = tv.querySelector(selector);
    if (text) el.textContent = text;
    layers.push([name, el]);
  };
  add("Декорации ток-шоу", ".debate > svg:first-child");
  add("Логотип ток-шоу", ".debate-mark");
  add("Оливье", ".olives");
  add("Шуба", ".herring");
  add("Микрофоны", ".mics");
  for (const [side, label] of [
    ["left", "слева"],
    ["right", "справа"],
  ]) {
    add("Команда " + label, ".guest-tag." + side);
    add("Название " + label, ".guest-tag." + side + " em");
  }
  if (small) return;
  add("Как получить очко", "#ans", "Первый верный ответ — очко команде!");
  add("Подсказка к ходу", "#game footer", "На телефоне: «Мы готовы» или «Повторить правила»");
  const score = doc.createElement("div");
  score.className = "first-point";
  score.textContent = "+1";
  tv.querySelector("#game").append(score);
  layers.push(["Очко", score]);
}
