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
// Крупные силуэты в верхних 95 единицах: снизу на телевизоре лежит название.
const party = (bg: string, art: string) => ({
  art: `<path fill="${bg}" d="M0 0h200v140H0z"/>${art}`,
});
const mitten = (x: number, y: number, color: string, angle: number) =>
  `<g transform="translate(${x} ${y}) rotate(${angle})"><path fill="${color}" d="M-17 20v-30a17 17 0 0 1 34 0v9q10-12 13-1t-17 23z"/><path fill="#fff5da" d="M-19 18h35v10h-35zM-2-15h4V4h-4zM-10-8h20v4h-20z"/></g>`;
const orange = (x: number, y: number) =>
  `<g transform="translate(${x} ${y})"><circle r="20" fill="#ff9824"/><path d="M-14 0q1-9 10-12" fill="none" stroke="#ffe294" stroke-width="5" stroke-linecap="round"/><path fill="#78e38b" d="M0-17q5-17 24-11-8 15-24 11"/></g>`;
const games = [
  // Кончик хвоста торчит из снимка.
  party(
    "#126761",
    `<g transform="rotate(-7 96 50)"><path fill="#fff5dc" d="M43 13h101v76H43z"/><path fill="#88dcff" d="M50 20h87v56H50z"/><path fill="#fff" d="M50 65l26-32 19 23 10-9 32 29H50z"/><path fill="#f46221" d="M77 76q19-39 49-18 17 6 29-20 14 56-52 38z"/><path fill="#fff5dc" d="M142 54q8-5 13-16 4 15-2 27z"/></g>`,
  ),
  // Ёлочный шар-глобус.
  party(
    "#102764",
    `<path fill="#ffd05b" d="M98 0h4v9h9v12H89V9h9z${star(43, 32, 12)}${star(152, 64, 9)}"/><circle cx="100" cy="53" r="38" fill="#42beff"/><path fill="#baf480" d="M65 39l17-17 18-3-7 12 7 11-11 9 2 9-16-5zM77 60l24 2 4 8-17 16zM116 22l16 15-2 10-12-3-7 9-8-16zM114 66l15-9 4 10-13 12z"/><path stroke="#fff" stroke-width="5" stroke-linecap="round" fill="none" d="M72 43q4-11 14-16"/>`,
  ),
  party(
    "#42309a",
    `${orange(68, 37)}${orange(132, 65)}<path d="M70 87l60-75" stroke="#fff6dc" stroke-width="11" stroke-linecap="round"/>`,
  ),
  // Из трёх карточек одна врёт.
  party(
    "#ffc349",
    `<g fill="#fff9e6"><rect x="26" y="23" width="46" height="59" rx="8" transform="rotate(-10 49 52)"/><rect x="128" y="23" width="46" height="59" rx="8" transform="rotate(10 151 52)"/></g><path fill="none" stroke="#087467" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" d="M38 52l9 9 12-19M140 50l9 11 15-16"/><rect x="74" y="7" width="52" height="76" rx="8" fill="#c42050"/><path stroke="#fff" stroke-width="9" stroke-linecap="round" d="M90 34l20 22m0-22L90 56"/>`,
  ),
  // Волшебная книга.
  party(
    "#491638",
    `<path fill="#ffa82c" d="M36 35l64 21 64-21v46l-64 9-64-9z"/><path fill="#fff2c9" d="M43 28q32 0 54 22v31Q76 66 43 70zM157 28q-32 0-54 22v31q21-15 54-11z"/><path fill="#ffca42" d="${star(100, 23, 20)}${star(68, 15, 7)}${star(137, 13, 8)}"/><path fill="#df3248" d="M65 71l14 3v20l-7-7-7 5z"/>`,
  ),
  party("#184997", mitten(44, 55, "#68cbf7", -14) + mitten(99, 38, "#ff4a42", 16) + mitten(151, 55, "#68cbf7", -14)),
  // Кому сегодня достанется корона?
  party(
    "#99194e",
    `<path fill="#ffce49" d="M75 26L65 3l23 10L100 0l12 13 23-10-10 23z"/><g fill="#ff8090"><circle cx="49" cy="51" r="13"/><circle cx="151" cy="51" r="13"/><path d="M23 86q26-40 52 0h50q26-40 52 0z"/></g><circle cx="100" cy="47" r="17" fill="#fff3d4"/><path fill="#fff3d4" d="M65 90q35-48 70 0z"/>`,
  ),
  party(
    "#196054",
    `<g transform="rotate(-12 100 50)"><path fill="#ffc177" d="M79 83L52 55q-5-14 9-11l13 11V23a7 7 0 0 1 14 0v19h3V13a7 7 0 0 1 14 0v29h3V19a7 7 0 0 1 14 0v28q19-7 19 10l-13 26z"/><path fill="#dc3946" d="M77 77h53v15H77z"/><path fill="#fff6e2" d="M76 74h55v8H76z"/><path fill="none" stroke="#b65d31" stroke-width="4" stroke-linecap="round" d="M136 52q-19-4-15 12h10"/></g><path fill="#ffe876" d="${star(45, 28, 11)}${star(154, 39, 9)}"/>`,
  ),
  party(
    "#50248a",
    `<circle cx="99" cy="49" r="43" fill="#ffcf39"/><path fill="#351645" d="M71 40q11-24 23 0-12-9-23 0M108 30q12 13 23 5-7 16-23 7zM74 54l52-4q-3 27-27 28-17 1-25-24"/><path fill="#ff586c" d="M94 65l26-4q8 25-8 26-15 2-18-22"/><path fill="#fff" d="M80 54l36-3-1 6-32 3z"/>`,
  ),
];
export const CHANNELS: { art: string }[] = [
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
  ...games,
];
