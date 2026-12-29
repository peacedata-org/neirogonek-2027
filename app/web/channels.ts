/** Плитки меню в духе телеканалов: вариации на тему знакомых телеканалов, чужие логотипы не берём. Порядок как в tiles.ts, фигуры стоят на месте. */
const star = (x: number, y: number, r: number) => {
  const p: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = (Math.PI * i) / 5 - Math.PI / 2;
    const k = i % 2 ? r * 0.42 : r;
    p.push(`${(x + k * Math.cos(a)).toFixed(1)} ${(y + k * Math.sin(a)).toFixed(1)}`);
  }
  return `M${p.join("L")}z`;
};
// Соня вместо совы в «Застольном клубе».
const lens = `<circle r="16" fill="#22263e"/><circle r="14" fill="#495573" stroke="#ffd160" stroke-width="3"/><path fill="#ffcc47" d="M-10-4q11-1 20 4C7 12-10 10-10-4"/><ellipse cx="1" cy="2" rx="4" ry="6" fill="#171c32"/><circle cx="-1" r="1.7" fill="#fff"/><path d="M-11-5Q0-6 10 0" fill="none" stroke="#171c32" stroke-width="3" stroke-linecap="round"/>`;
// Стекло очков на плитке «Гарри Поттер».
const wizardLens = `<circle r="30" fill="#68e1ef" stroke="#15122e" stroke-width="7"/>
  <path fill="#349bc9" d="M-21.2 15.9A26.5 26.5 0 0 0 21.2-15.9C27 7 3 28-21.2 15.9"/>
  <path fill="#ecffff" d="M-21 1A21 21 0 0 1 4-21L-20 5ZM-16 10 10-16l3 3-26 26Z"/>`;
export const CHANNELS: { art: string }[] = [
  {
    art: `<path fill="#07384c" d="M0 0h200v140H0z"/><path fill="#ffce5b" d="M27 29l40 5v7l-34-4zM36 41l31 4v6l-25-3zM45 52l23 3v6l-17-2zM173 29l-40 5v7l34-4zM164 41l-31 4v6l25-3zM155 52l-23 3v6l17-2z"/>
     <path fill="#fff0a4" d="M48 7q1 10 8 10-7 0-8 10-1-10-8-10 7 0 8-10M153 4q1 12 10 12-9 0-10 12-1-12-10-12 9 0 10-12"/>
     <path fill="#bdc8dc" d="M63 37Q58 17 61 4q11 1 24 12 15-5 30 0Q128 5 139 4q3 13-2 33l4 14h-5q-5 25-36 25T64 51h-5z"/>
     <path fill="#ff9789" d="M66 11l13 8-12 10zM134 11l-13 8 12 10z"/>
     <path fill="#475473" d="M85 16l7-2 1 11zM96 13h8l-4 15zM115 16l-7-2-1 11z"/>
     <path fill="#fff8ed" d="M70 53h60q-10 23-30 23T70 53"/>
     <path d="M86 60l-37 9m38-5L59 80m55-20 37 9m-38-5 28 16" stroke="#fff8ed" stroke-width="2.5" stroke-linecap="round"/>
     <path d="M94 44q6-5 12 0" fill="none" stroke="#ffd160" stroke-width="4"/><g transform="translate(82 44)">${lens}</g><g transform="translate(118 44) scale(-1 1)">${lens}</g>
     <path d="M89 66q7 3 11-4 4 7 11 4" fill="none" stroke="#22263e" stroke-width="2.5" stroke-linecap="round"/><path fill="#c45261" d="M94 58q6-4 12 0l-6 6z"/>
     <path fill="#fc3942" d="M100 79q-28-18-21 12l21-7 21 7q7-30-21-12"/><circle cx="100" cy="81" r="6" fill="#bc1938"/>`,
  },
  {
    // Круглые очки и золотая молния над переносицей.
    art: `<path fill="#302066" d="M0 0h200v140H0z"/><path fill="#6443b9" d="M0 98 200 4v136H0z"/>
     <path fill="#ffda75" d="M36 9q1 11 10 12-9 1-10 12-1-11-10-12 9-1 10-12M173 73q1 13 11 14-10 1-11 14-1-13-11-14 10-1 11-14"/>
     <path fill="#fff3cd" d="m22 30 3 6-3 6-3-6zM148 8l3 6-3 6-3-6zM22 86l3 6-3 6-3-6z"/>
     <g transform="rotate(-5 100 62)">
       <path fill="none" stroke="#15122e" stroke-width="8" stroke-linecap="round" d="M22 55h10m57 6q11-12 22 0m57-6h10"/>
       <g transform="translate(61 62)">${wizardLens}</g><g transform="translate(139 62)">${wizardLens}</g>
     </g>
     <path fill="#ffbc31" d="M99 5h19l-15 17h13L94 46l4-17H84Z"/><path fill="#ffe478" d="M99 5h19L84 29Z"/>`,
  },
  {
    // Муз-ТВ: треугольники сошлись в поединке
    art: `<defs><linearGradient id="k1" x2="1" y2="1"><stop stop-color="#ff9a8a"/><stop offset=".45" stop-color="#ff0a8c"/><stop offset="1" stop-color="#a400e0"/></linearGradient></defs><path fill="#1a0a26" d="M0 0h200v140H0z"/><g fill="url(#k1)" stroke="url(#k1)" stroke-width="8" stroke-linejoin="round"><path d="M34 16l46 30-46 30z"/><path d="M150 16l-46 30 46 30z"/></g><path d="M92 6l-9 26h13l-8 26 25-33h-14l10-19z" fill="#ffe600"/><circle cx="46" cy="46" r="4" fill="#1a0a26"/><circle cx="138" cy="46" r="4" fill="#1a0a26"/>`,
  },
  {
    // Карусель: пузыри кружатся вокруг заказа
    art: `<path fill="#fff" d="M0 0h200v140H0z"/><circle cx="16" cy="58" r="10" fill="#6ff02d"/><circle cx="54" cy="44" r="37" fill="#00c8fb"/><circle cx="104" cy="50" r="28" fill="#ff7200"/><circle cx="146" cy="46" r="31" fill="#cc22d0"/><circle cx="182" cy="62" r="13" fill="#ffe600"/><text x="99" y="59" text-anchor="middle" font-size="39" font-weight="800" fill="#fff" textLength="146" lengthAdjust="spacingAndGlyphs">Заказель</text><path d="M44 28v-14l12-3v13" fill="none" stroke="#fff" stroke-width="3.500"/><circle cx="41" cy="28" r="4" fill="#fff"/><circle cx="53" cy="24" r="4" fill="#fff"/>`,
  },
  {
    // Спас: птица принесла микрофон
    art: `<path fill="#2596ec" d="M0 0h200v140H0z"/><rect x="48" y="6" width="104" height="92" rx="9" fill="#fff"/><g fill="none" stroke="#1390ee" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M64 24q10-9 19 2 14 17 34 8 14-7 21-22-5 28-26 32-22 4-33-11"/><path d="M86 30q-9 9-6 17"/></g><circle cx="78" cy="52" r="6" fill="#ff8a1c"/><path d="M75 57l-6 12" stroke="#0b4f8c" stroke-width="5" stroke-linecap="round"/><text x="106" y="83" text-anchor="middle" font-size="33" font-weight="800" fill="#1390ee" textLength="62" lengthAdjust="spacingAndGlyphs">СПОЙ</text>`,
  },
  {
    // Россия 24: семейный канал с тридцать первым числом
    art: `<defs><linearGradient id="k4" x2="0" y2="1"><stop stop-color="#0a6bea"/><stop offset="1" stop-color="#002a9c"/></linearGradient></defs><path fill="#0a1d4d" d="M0 0h200v140H0z"/><path fill="#12337a" d="M0 0h200L0 90z"/><path fill="url(#k4)" d="M14 28h110v44H14z"/><path fill="#c90000" d="M128 28h46v44h-46z"/><text x="69" y="61" text-anchor="middle" font-size="31" font-weight="800" fill="#fff" textLength="94" lengthAdjust="spacingAndGlyphs">СЕМЬЯ</text><text x="151" y="62" text-anchor="middle" font-size="34" font-weight="800" fill="#fff">31</text>`,
  },
  {
    // Звезда: с усами и оговоркой
    art: `<path fill="#f1ece0" d="M0 0h200v140H0z"/><path fill="#a30b0b" d="${star(80, 46, 42)}"/><path fill="#f1ece0" d="${star(80, 47, 22)}"/><path d="M80 46q-13-5-19 5-4 9 3 13 3-7 10-7 4 0 6-2 2 2 6 2 7 0 10 7 7-4 3-13-6-10-19-5z" fill="#a4572a" stroke="#f1ece0" stroke-width="2.500"/><text x="150" y="66" text-anchor="middle" font-size="32" font-weight="800" fill="#a30b0b">но…</text>`,
  },
  {
    // ТНТ: золотые кубики, которые собирал искусственный интеллект
    art: `<path fill="#2b1a66" d="M0 0h200v140H0z"/><path fill="#3b2590" d="M0 90L200 10v60L0 140z"/><g transform="translate(42 48) rotate(-9)"><rect x="-25" y="-25" width="54" height="54" rx="9" fill="#8a5a1c"/><rect x="-28" y="-28" width="54" height="54" rx="9" fill="#ffd694"/><path fill="#19c8f2" d="M-28 4h54v13q0 9-9 9h-36q-9 0-9-9z"/><text x="-1" y="19" text-anchor="middle" font-size="54" font-weight="800" fill="#fff" stroke="#8a5a1c" stroke-width="2">И</text></g><g transform="translate(99 44) rotate(6)"><rect x="-25" y="-25" width="54" height="54" rx="9" fill="#8a5a1c"/><rect x="-28" y="-28" width="54" height="54" rx="9" fill="#ffd694"/><path fill="#e8142b" d="M-28 4h54v13q0 9-9 9h-36q-9 0-9-9z"/><text x="-1" y="19" text-anchor="middle" font-size="54" font-weight="800" fill="#fff" stroke="#8a5a1c" stroke-width="2">И</text></g><g transform="translate(154 54) rotate(-160)"><rect x="-25" y="-25" width="54" height="54" rx="9" fill="#8a5a1c"/><rect x="-28" y="-28" width="54" height="54" rx="9" fill="#ffd694"/><path fill="#19c8f2" d="M-28 4h54v13q0 9-9 9h-36q-9 0-9-9z"/><text x="-1" y="19" text-anchor="middle" font-size="54" font-weight="800" fill="#fff" stroke="#8a5a1c" stroke-width="2">?</text></g>`,
  },
  {
    // НТВ: кино наоборот читается как «оник», вместо шара бобина
    art: `<path fill="#00994a" d="M0 0h200v140H0z"/><g font-size="58" font-weight="800" stroke-linejoin="round"><g fill="#00994a" stroke="#fff" stroke-width="17"><circle cx="38" cy="46" r="18"/><text x="60" y="67" textLength="112" lengthAdjust="spacingAndGlyphs">НИК</text></g><text x="60" y="67" textLength="112" lengthAdjust="spacingAndGlyphs" fill="#00994a" stroke="#00994a" stroke-width="2">НИК</text></g><circle cx="38" cy="46" r="21" fill="#00733a"/><g fill="#fff"><circle cx="38" cy="34" r="5"/><circle cx="38" cy="58" r="5"/><circle cx="26" cy="46" r="5"/><circle cx="50" cy="46" r="5"/><circle cx="38" cy="46" r="2.500"/></g>`,
  },
  {
    // РЕН ТВ: угловатый вопрос вместо буквы
    art: `<path fill="#0c0c0f" d="M0 0h200v140H0z"/><path fill="#ff9a00" fill-rule="evenodd" d="M70 34L98 4l42 30-26 30H98v-14l18-16-17-12-12 14z"/><path fill="#ff9a00" d="M96 70h18v16l-18 4z"/><g fill="#7dff8a"><ellipse cx="38" cy="50" rx="11" ry="7" transform="rotate(24 38 50)"/><ellipse cx="64" cy="58" rx="9" ry="6" transform="rotate(-24 64 58)"/></g>`,
  },
  {
    // Домашний: дом, где наградят каждого
    art: `<path fill="#ff7a3c" d="M0 0h200v140H0z"/><path fill="#ff935c" d="M0 140L100 0l100 140z"/><path d="M52 46L100 8l48 38v50H52z" fill="#fff6ea"/><path d="M42 50L100 5l58 45" fill="none" stroke="#c23a1c" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/><path d="M84 40h32v16q0 17-16 20-16-3-16-20z" fill="#ffb81c"/><path d="M84 45H73q0 16 14 18M116 45h11q0 16-14 18" fill="none" stroke="#ffb81c" stroke-width="5"/><path d="M96 74h8v8h12v7H84v-7h12z" fill="#e0962a"/><path d="M100 64s-9-6-9-12a5 5 0 0 1 9-3 5 5 0 0 1 9 3c0 6-9 12-9 12z" fill="#e2323c"/>`,
  },
];
