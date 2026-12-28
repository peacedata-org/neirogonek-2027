// Трафарет 36 × 52. Широкие штрихи оставляют место для сугроба даже на маленьком экране.
const digits = [
  "M18 0Q36 0 36 23V29Q36 52 18 52T0 29V23Q0 0 18 0ZM18 12Q14 12 14 22V30Q14 40 18 40T22 30V22Q22 12 18 12Z",
  "M2 10L16 1H29V39H35V51H3V39H14V17L6 22Z",
  "M0 17Q1 0 19 0Q36 0 36 15Q36 25 25 33L17 39H36V51H1V40L17 24Q22 19 22 15Q22 11 18 11Q14 11 14 18Z",
  "M1 15Q3 0 19 0Q35 0 35 14Q35 21 28 25Q36 27 36 36Q36 52 18 52Q1 52 0 36L14 34Q14 41 18 41Q22 41 22 36Q22 31 16 31H12V21H16Q21 21 21 16Q21 11 18 11Q14 11 14 17Z",
  "M17 1H32V30H37V41H32V51H19V41H0V31ZM20 16L12 30H20Z",
  "M3 1H34V13H14L13 21Q16 18 22 18Q36 18 36 34Q36 52 18 52Q2 52 0 37L14 35Q14 41 18 41Q22 41 22 34T18 27Q15 27 13 31L1 29Z",
  "M35 13L22 15Q22 11 18 11Q13 11 13 23Q16 19 23 19Q36 19 36 34Q36 52 18 52Q0 52 0 28Q0 0 19 0Q33 0 35 13ZM18 29Q14 29 14 35T18 41T22 35T18 29Z",
  "M0 1H36V12Q22 30 21 51H6Q7 32 21 14H0Z",
  "M18 0Q35 0 35 14Q35 21 29 24Q36 28 36 36Q36 52 18 52T0 36Q0 28 7 24Q1 21 1 14Q1 0 18 0ZM18 10Q14 10 14 15T18 20T22 15T18 10ZM18 30Q13.5 30 13.5 36T18 42T22.5 36T18 30Z",
  "M1 39L14 37Q14 41 18 41Q23 41 23 29Q20 33 13 33Q0 33 0 18Q0 0 18 0Q36 0 36 24Q36 52 17 52Q3 52 1 39ZM18 23Q22 23 22 17T18 11T14 17T18 23Z",
];

export function snowClock(stamp) {
  const shapes = [0, 1, 3, 4]
    .map(
      (p, i) => `<path clip-rule="evenodd" transform="translate(${[0, 39, 99, 138][i]} 0)" d="${digits[stamp[p]]}"/>`,
    )
    .join("");
  // Вырезаем окна в тёмной подложке. Контур остаётся внутри цифр,
  // чтобы между соседними знаками сохранялся чёрный просвет.
  const position = "translate(27 21) skewX(-7)";
  return `<svg xmlns="http://www.w3.org/2000/svg" class="air-time" viewBox="0 0 220 92" role="img" aria-label="${stamp}">
    <defs>
      <g id="clock-type" fill-rule="evenodd">${shapes}</g>
      <clipPath id="snow-digits">${shapes}</clipPath>
      <mask id="clock-cut" maskUnits="userSpaceOnUse" x="0" y="0" width="220" height="92">
        <rect width="220" height="92" fill="#fff"/>
        <use href="#clock-type" transform="${position}" fill="#000"/>
      </mask>
    </defs>
    <!-- Нижний кант заходит под плашку, но не доходит до её боковых граней. -->
    <path fill="#ff4488" d="M8 78 203 75 201.5 85 6.5 88Z"/>
    <path mask="url(#clock-cut)" fill="#101015" d="M14 13 216 12 205 79 4 82Z"/>
    <g transform="${position}">
      <g clip-path="url(#snow-digits)">
        <use href="#clock-type" fill="none" stroke="#fff" stroke-width="3.6" stroke-linejoin="round"/>
        <g class="drift" transform="translate(0 26)" fill="#fff">
          <path d="M-2 2Q5 -4 13 -2T31 1T49 0Q55 -3 60 -2Q67 -5 76 1T102 1Q112 -5 120 -2T134 0Q143 4 151 0T165 -2L177 0V64H-2Z"/>
          <circle cx="7" cy="-7" r="1.8"/><circle cx="30" cy="-4" r="1.4"/><circle cx="69" cy="-9" r="1.8"/><circle cx="105" cy="-7" r="2"/><circle cx="143" cy="-6" r="1.5"/><circle cx="167" cy="-10" r="2.1"/>
        </g>
      </g>
      <path fill="#ff4488" d="M87 5 90 12 97 15 90 18 87 25 84 18 77 15 84 12Z"/>
      <circle cx="87" cy="38" r="7" fill="#ff4488"/>
    </g>
    <path fill="#51eee0" stroke="#101015" stroke-width="2.2" d="M6 17Q6 10 20 9Q29 1 41 6Q52 -1 64 6Q78 3 84 10Q99 9 101 16Q99 21 86 18L60 17Q54 24 48 18L27 17Q21 27 16 21Q6 24 6 17Z"/>
    <path fill="#fff" d="M7 17Q8 10 21 10Q28 3 41 7Q52 0 64 7Q77 4 84 11Q96 10 100 16Q93 17 81 15Q71 13 60 15Q54 21 48 15L26 14Q21 23 16 18Q9 21 7 17Z"/>
    <path fill="#e2ff39" stroke="#101015" stroke-width="2.2" stroke-linejoin="round" d="M199 2 203 11 216 14 204 18 200 30 196 19 185 15 196 11Z"/>
    <path fill="#fff" d="m177 4 2 5 5 1-5 2-1 5-2-5-5-1 5-2Z"/>
  </svg>`;
}

const motions = new WeakMap();
// Двигается один слой за неподвижным трафаретом. В начале минуты старый снег
// проваливается вниз, затем до следующей границы минуты работает только браузер.
export function fillClock(host, date, progress, duration, shed) {
  const stamp = String(date.getHours()).padStart(2, "0") + ":" + String(date.getMinutes()).padStart(2, "0");
  if (host.firstElementChild?.getAttribute("aria-label") !== stamp) host.innerHTML = snowClock(stamp);
  const snow = host.querySelector(".drift");
  const y = 57 - progress * 62;
  snow.setAttribute("transform", "translate(0 " + y + ")");
  // В живом эфире ничего не анимируем внутри маски и не запрашиваем стили у браузера.
  motions.get(snow)?.cancel();
  if (!duration || !snow.animate) return;
  const pose = (height) => ({ transform: "translateY(" + height + "px)" });
  const frames = [pose(y), pose(-5)];
  if (shed) {
    frames[0].offset = Math.min(0.35, 380 / duration);
    frames.unshift({ ...pose(-5), easing: "cubic-bezier(.5,0,.8,.42)" });
  }
  motions.set(snow, snow.animate(frames, { duration, fill: "forwards" }));
}
