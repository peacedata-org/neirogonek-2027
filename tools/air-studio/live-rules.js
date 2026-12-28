import { dishes } from "./program.js";

// tv.ts заново накрывает стол только при входе в правила. Сохраняем названия
// команд, задание, реплики и подсказки пульта из текущей игры.
const intro = document.getElementById("intro");
function teams() {
  const rows = intro.querySelectorAll("p");
  if (rows.length !== 2 || rows[0].querySelector("svg")) return;
  const { SALAD, FUR } = dishes();
  intro.querySelector("svg")?.remove();
  rows.forEach((row, i) => {
    const side = i ? "Справа" : "Слева";
    const box = i ? "-99 -86 198 90" : "-76 -97 152 102";
    row.firstChild.remove();
    row.insertAdjacentHTML(
      "afterbegin",
      `<span>${side}</span><svg viewBox="${box}" aria-hidden="true">${i ? FUR : SALAD}</svg>`,
    );
  });
}
new MutationObserver(teams).observe(intro, { attributeFilter: ["data-name"] });
teams();
