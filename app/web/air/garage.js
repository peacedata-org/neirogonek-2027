// Рисунки для коротких гаражных заставок. Подложка и чёрный штамп повторяют один контур.
const ink = "#100e19";
const milk = "#fff9e9";
const gold = "#ffde32";

const sticker = (d, paint) => `<path d="${d}" stroke="${milk}" stroke-width="13"/>
<path d="${d}" fill="${paint}" stroke="${ink}" stroke-width="4"/>`;
const star = (x, y, k = 1) =>
  `<path transform="translate(${x} ${y}) scale(${k})" fill="${milk}" d="M0-15 3-3 15 0 3 3 0 15-3 3-15 0-3-3Z"/>`;

const rim = `<circle r="35.5"/><circle r="29" fill="#8095b9"/><circle r="26" fill="#defaff"/>
<circle r="23"/><path d="M-23-8Q-15-31 10-24L1-16Z" fill="#627391"/>
<path d="M-5-26H5L4-6 22-13 25-3 8 2 20 17 10 23 0 7-11 23-19 16-8 2-25-3-22-13-4-6Z" fill="#a5c1dc"/>
<path d="M-4-26H2L-2-2-3-2ZM-24-5-23-12-5-5ZM-16 20-9 10-2 7-12 22ZM11 21 5 7 17 18ZM8-3 23-11 25-6Z" fill="#fff"/>
<circle r="8" fill="${ink}"/><circle r="5" fill="#ffdb29"/>
<path d="M-29 0A29 29 0 0 1 11-27M29 0A29 29 0 0 1 13 26" stroke="white" fill="none" stroke-width="3"/>`;

const body =
  "M53 80 46 66 40 65 38 55 79 60 81 70 69 70 72 77 84 77Q118 40 137 40L189 43Q205 44 247 80L308 92Q338 99 341 117L340 143 346 154 339 162 310 168Q300 182 276 173L250 174Q224 201 189 166L113 148Q86 165 64 137L48 132 45 119 50 110Z";
const exhaust =
  "M70 111Q56 93 23 102L38 94Q16 85 6 91Q19 103 16 111L28 109Q14 120 4 120Q25 130 42 122L34 130Q67 130 70 111Z";

export const ride = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 200" stroke-linecap="round" stroke-linejoin="round" fill="${ink}">
<g transform="translate(4 0)"><path d="M16 148 267 173 116 171 154 164ZM243 186 324 169 339 174Z"/>
<path d="M12 136 52 140M24 70 6 64M51 157 102 161M66 38 99 43" fill="none" stroke="${milk}" stroke-width="4"/>
<g transform="translate(88 25) rotate(-23)">
${sticker("M-16-9H16L14 17H-14Z", "#ff4380")}
<path d="M-16 0H16M0-8V17" stroke="${ink}" stroke-width="8"/>
<path d="M-15-1H15M0-8V15" stroke="${gold}" stroke-width="4"/>
<path d="M0-10Q-16-25-10-10Q0-8 6-14T0-10" stroke="${ink}" stroke-width="4" fill="none"/>
</g>
${sticker(exhaust, "#ff5534")}
<path d="M63 113Q49 101 24 99L46 110 24 119Q59 121 63 113Z" fill="${gold}"/>
${sticker(body, ink)}
<path d="M50 95 55 78 84 78Q119 40 137 42L189 45Q205 45 245 81L306 94Q330 99 338 113L338 144 343 153 261 170 50 126Z" fill="#ac47ff"/>
<path d="M53 79 193 88 261 121 339 112 340 145 259 160 49 121Z" fill="#7322de"/>
<path d="M63 80 190 96 261 121 241 129 48 92Z" fill="#cd6bff"/>
<path d="M93 78Q122 46 138 47L190 50Q201 51 241 81L190 90Z" stroke="${ink}" stroke-width="4" fill="#23203a"/>
<path d="M143 47 140 86M165 48 192 90" stroke="${ink}" stroke-width="6"/>
<path d="M102 74 124 55 135 51 114 76ZM148 72 152 53 161 53ZM179 54 196 55 226 79 201 82Z" fill="#6ec7ef"/>
<path d="M190 60 218 79 200 74ZM117 69 130 57 124 67Z" fill="#dafbff"/>
<path d="M54 77 47 65 67 67 69 76M41 58 79 62 78 67 42 63Z" fill="#cb6cff"/>
<path d="M110 100 117 136 183 149 194 94M140 85 144 137M246 83 293 100 325 104" stroke="${ink}" opacity=".72" stroke-width="2.5" fill="none"/>
<path d="M119 93 129 95M151 98 161 100" stroke="${ink}" stroke-width="4"/>
<path d="M180 96 191 95 187 84Q174 77 167 88Z" fill="#df85ff" stroke="${ink}" stroke-width="4"/>
<path d="M52 86 69 88 66 99 50 96Z" fill="#ff3348" stroke="${ink}" stroke-width="3"/>
<path d="M205 136Q158 112 136 113L148 120Q124 111 103 116C127 117 130 131 157 132L144 135Q157 143 192 143Z" fill="#ff563e" stroke="${ink}" stroke-width="3"/>
<path d="M201 137Q180 109 137 107L168 121Q131 111 108 103Q110 120 151 126L141 129 175 136 155 139 190 141Z" fill="${gold}"/>
<path d="M241 85 309 99 271 96 296 105 225 90 253 99 199 92Z" fill="#e89bff"/>
<path d="M53 123 265 160 337 145 342 156 260 172 49 130Z"/>
<path d="M110 139 200 154M260 166 335 153" stroke="#52f2ff" stroke-width="4"/>
<path d="M240 116 341 109 340 124 266 137Z"/>
<path d="M247 119 279 119 290 129 262 132ZM324 114 338 112 336 122 319 125Z" fill="#daeaff"/>
<path d="M283 119 321 115 313 129 294 132Z" fill="#556280"/>
<path d="M288 121 315 118M294 126 311 124" stroke="${milk}" stroke-width="2"/>
<path d="M260 142 336 129 338 145 258 158Z"/>
<path d="M287 153 326 146 323 136 284 142Z" fill="#6437dd"/>
<path d="M270 151 281 149 279 143 267 145ZM327 136 336 134 335 143 331 143Z" fill="${gold}"/>
<g transform="translate(91 128) scale(.8 .86)">${rim}</g>
<g transform="translate(220 149) scale(.98 1.08)">${rim}</g>
${star(118, 47, 0.85)}${star(281, 121, 1.3)}${star(112, 114, 0.7)}${star(244, 161, 0.8)}
${star(279, 54, 1.3)}${star(308, 68, 0.65)}
</g></svg>`;

const wing = `${sticker("M156 73C106 80 126 36 83 28Q96 35 93 47C71 24 48 53 12 16Q12 56 60 68L29 69Q53 103 85 96L55 103Q85 138 139 110Z", "#ff4c34")}
<path d="M158 88Q126 94 102 57L101 70Q86 46 64 48L78 58Q48 56 32 43Q47 67 98 77L75 81 110 88Q93 100 74 105Q94 116 120 102L118 110 154 94Z" fill="${gold}"/>
<path d="M115 86 76 74 94 74 85 64ZM86 92 55 81 69 92ZM77 108 105 99 97 108Z" fill="${milk}"/>`;
const fruit = "M181 46C246 29 269 110 205 130Q180 137 153 130C95 110 111 33 181 46Z";
export const cup = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 200" stroke-linecap="round" stroke-linejoin="round" fill="${ink}">
${wing}
<g transform="translate(360 0) scale(-1 1)">${wing}</g>
${sticker("M142 97H218L199 119 200 138 226 142Q248 143 249 156V176C248 196 112 196 111 176V156Q111 143 137 142L160 138 161 119Z", ink)}
<ellipse cx="180" cy="155" rx="66" ry="12" fill="#75849e"/>
<ellipse cx="180" cy="154" rx="58" ry="8" fill="${ink}"/>
<path fill="${gold}" d="M128 153Q183 159 233 153L223 145 199 141 194 118H164L159 141 136 146Z"/>
<path fill="#fa7b14" d="M189 125 193 142 175 146 226 151 221 146 198 139 193 124Z"/>
<path d="M150 148 169 143 174 132" fill="none" stroke="${milk}" stroke-width="4"/>
<path d="M119 165l11 12m6-10 11 13m7-11 11 13m7-11 10 12m7-13 9 11m6-13 9 11m6-13 9 10m5-13 7 9" stroke="#90a5bb" stroke-width="5"/>
${sticker(fruit, "#ff9123")}
<path d="M181 47Q205 42 222 61C251 92 194 134 147 111Q121 104 126 76C131 51 149 43 181 47Z" fill="${gold}"/>
<path d="M132 68Q145 43 177 54L159 61 165 68Q150 64 140 80Z" fill="#fff6a0"/>
<path d="M181 50Q194 70 191 96 205 70 181 50ZM168 52Q147 73 153 95 153 72 176 50Z" fill="#ffb628"/>
<path d="M172 52Q185 35 194 17" stroke="${ink}" stroke-width="8" fill="none"/>
${sticker("M178 44Q197 4 238 11Q221 48 178 44Z", "#48e4b7")}
<path d="M179 46 212 24 205 33 215 31Z"/>
<path d="M165 51Q176 48 189 54" stroke="${ink}" stroke-width="4" fill="none"/>
<path d="M201 85h.1m9 6h.1m-15 3h.1m12 6h.1m-17 2h.1m-9 5h.1" fill="none" stroke="#ef7b11" stroke-width="5"/>
<path d="M127 94Q178 156 233 94L224 119Q176 158 136 119Z" stroke="${ink}" stroke-width="4" fill="#ffb418"/>
<path d="M137 108Q176 146 224 109Q190 149 137 108Z" fill="${gold}"/>
${star(143, 76, 1.3)}${star(226, 111, 0.8)}${star(129, 153, 0.82)}${star(272, 141, 1.14)}${star(87, 138, 0.92)}${star(55, 149, 0.4)}${star(133, 25, 0.86)}${star(313, 120, 0.5)}
</svg>`;
