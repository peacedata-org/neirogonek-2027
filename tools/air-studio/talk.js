// В студии ток-шоу два гостя. Статичная декорация общая для доски и монитора телефона.
import { dishes, ownTotal } from "./program.js";

import { set, questionCard, questionSet } from "./questions.js";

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
