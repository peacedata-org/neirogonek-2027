/** Карточки настроений: название, пояснение и рисунок. Какие песни куда попали, размечено в tools/playlist/tags.json */
export const MOODS: Record<string, [title: string, note: string]> = {
  "настр:новогоднее": ["Новогоднее", "Снег и ёлка"],
  "настр:танцы": ["Танцы", "Ноги идут сами"],
  "настр:хором": ["Поём хором", "Слова знают все"],
  "настр:дискотека 90-х": ["Дискотека 90-х", "Как в спортзале"],
  "настр:медляк": ["Медляк", "Белый танец"],
  "настр:под разговор": ["Под разговор", "Фоном к салату"],
  "настр:ретро": ["Ретро", "Молодость мамы"],
  "настр:дурачимся": ["Дурачимся", "Стыдно, но весело"],
  "настр:рок": ["Рок", "Погромче"],
  "настр:рэп": ["Рэп", "Почитаем"],
};
const ART: Record<string, string> = {
  "настр:новогоднее": `<path d="M32 6l13 18h-7l11 15h-9l10 13H14l10-13h-9l11-15h-7z" fill="#1f8a4c"/><path d="M28 52h8v7h-8z" fill="#7a4a20"/><path d="M32 2l2 4 4 .6-3 3 .8 4.400-3.800-2-3.800 2 .8-4.400-3-3 4-.6z" fill="#ffcf1a"/><g fill="#e52320"><circle cx="27" cy="33" r="3"/><circle cx="39" cy="46" r="3"/></g><circle cx="36" cy="25" r="2.600" fill="#6cc1ff"/><circle cx="25" cy="46" r="2.600" fill="#ffcf1a"/>`,
  "настр:танцы": `<path d="M32 4v8" stroke="#8a8f9c" stroke-width="3"/><circle cx="32" cy="32" r="20" fill="#8f7bff"/><path d="M13 26h38M13 38h38M32 12v40M22 15q-8 17 0 34M42 15q8 17 0 34" fill="none" stroke="#fff" stroke-width="2" opacity=".6"/><path d="M8 10l3 5M57 12l-4 4M6 54l5-3M58 54l-5-4" stroke="#ff5db1" stroke-width="3" stroke-linecap="round"/>`,
  "настр:хором": `<rect x="27" y="30" width="10" height="26" rx="5" fill="#3a3f4d" transform="rotate(35 32 43)"/><circle cx="40" cy="22" r="13" fill="#e52320"/><path d="M29 17l21 11M33 11l19 12M29 26l14 8" stroke="#fff" stroke-width="1.800" opacity=".65"/><path d="M10 14q5-4 5-9M8 26q-3-2-3-6" fill="none" stroke="#2d8cff" stroke-width="3.500" stroke-linecap="round"/>`,
  "настр:дискотека 90-х": `<rect x="6" y="16" width="52" height="34" rx="5" fill="#ff5db1"/><rect x="12" y="21" width="40" height="17" rx="3" fill="#fff"/><circle cx="22" cy="30" r="5.500" fill="#3a3f4d"/><circle cx="42" cy="30" r="5.500" fill="#3a3f4d"/><circle cx="22" cy="30" r="2" fill="#fff"/><circle cx="42" cy="30" r="2" fill="#fff"/><path d="M18 50l4-8h20l4 8z" fill="#c22f80"/>`,
  "настр:медляк": `<path d="M32 54S8 40 8 23a12 12 0 0 1 24-3 12 12 0 0 1 24 3c0 17-24 31-24 31z" fill="#e52320"/><path d="M16 22q1-6 7-6" fill="none" stroke="#fff" stroke-width="3.500" stroke-linecap="round" opacity=".8"/>`,
  "настр:под разговор": `<path d="M6 32h52q-2 22-26 22T6 32z" fill="#2d8cff"/><path d="M6 32h52l-1 6H7z" fill="#7db9ff"/><circle cx="19" cy="27" r="8" fill="#7bc65a"/><circle cx="33" cy="23" r="9" fill="#ffd95c"/><circle cx="46" cy="27" r="8" fill="#ff914d"/><circle cx="27" cy="30" r="5" fill="#ff9db0"/><circle cx="40" cy="31" r="4" fill="#8fd46b"/>`,
  "настр:ретро": `<circle cx="30" cy="34" r="24" fill="#23262f"/><circle cx="30" cy="34" r="17" fill="none" stroke="#fff" stroke-width="1.500" opacity=".3"/><circle cx="30" cy="34" r="9" fill="#ff914d"/><circle cx="30" cy="34" r="2.500" fill="#fff"/><path d="M58 8l-6 30-9 5" fill="none" stroke="#9aa1b0" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`,
  "настр:дурачимся": `<path d="M32 4l15 34H17z" fill="#8f7bff"/><path d="M27 16l12 5M22 27l20 7" stroke="#ffcf1a" stroke-width="4"/><circle cx="32" cy="5" r="5" fill="#ff5db1"/><circle cx="32" cy="46" r="15" fill="#ffcf1a"/><circle cx="26" cy="43" r="2.500" fill="#3a3f4d"/><circle cx="38" cy="43" r="2.500" fill="#3a3f4d"/><path d="M24 49q8 9 16 0z" fill="#e52320"/>`,
  "настр:рок": `<path d="M44 8l8 6-22 26-7-6z" fill="#7a4a20"/><path d="M46 4l12 9-5 5-11-8z" fill="#3a3f4d"/><path d="M8 40q4-10 14-7 2 4 7 4 6 9-2 16-8 8-16 3-7-6-3-16z" fill="#e52320"/><circle cx="20" cy="45" r="5" fill="#3a3f4d"/>`,
  "настр:рэп": `<path d="M8 38q0-24 24-24 21 0 22 20l-22 4z" fill="#1f8a4c"/><path d="M30 38q18-8 32 1-2 6-10 5-12-3-22 0z" fill="#146b39"/><path d="M12 46q20 14 40 0" fill="none" stroke="#ffcf1a" stroke-width="5" stroke-dasharray="6 3"/><circle cx="32" cy="55" r="6" fill="#ffcf1a"/>`,
};
export const moodArt = (key: string) => `<svg viewBox="0 0 64 64" aria-hidden="true">${ART[key] ?? ""}</svg>`;
