export const set = `<svg viewBox="0 0 625 320" preserveAspectRatio="none" aria-hidden="true">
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

export function questionCard(x, y, angle, color, scale = 1) {
  return `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${scale})" stroke="#101015">
    <path d="M-52 -56h104v93h-36l-23 23v-23h-45z" fill="${color}" stroke-width="5"/>
    <path d="M-17 -22q0 -17 17 -17 18 0 18 14 0 11 -18 17v8M0 11v9" fill="none" stroke-width="10"/>
  </g>`;
}

export function questionSet(
  cards = [
    questionCard(207, 125, -17, "#51eee0"),
    questionCard(418, 125, 17, "#e2ff39"),
    questionCard(312, 101, 0, "#ff4488"),
  ],
) {
  return `${set}<svg viewBox="0 0 625 265" aria-hidden="true">${cards.join("")}</svg>`;
}
