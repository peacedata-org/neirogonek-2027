// Три бумажные вырезки «Агентов». Общая форма тёмных очков, без внешних ссылок и id.
const shades = `<path d="M1 1L72 4L82 11L93 4L164 0L161 17L156 18L150 40Q147 48 137 48L103 47Q95 46 92 38L86 20L78 20L73 37Q70 46 61 47L26 48Q16 47 13 40L8 18L3 17Z" fill="#101015"/>
<path d="M18 10L45 11L23 34L20 26L34 16L19 17ZM98 11L125 10L103 33L100 26L114 16L99 18Z" fill="#51eee0"/>
<path d="M52 11L59 11L32 39L25 39ZM132 10L139 10L113 38L106 38Z" fill="#fff9e9"/>`;

export const agent = `<svg viewBox="0 0 240 240" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
<g fill="#101015" stroke="#101015" stroke-linejoin="round" stroke-linecap="round">
  <path fill="#fff9e9" stroke-width="7" d="M8 232L15 196Q19 178 45 169L89 152L158 151L206 170Q223 175 227 197L233 232Z"/>
  <path d="M19 196L32 188L22 229H13ZM211 188L225 202L229 229H221Z" fill="#51eee0" stroke="none"/>
  <path fill="#51eee0" stroke-width="4" d="M78 160L115 233L129 232L167 157Z"/>
  <path fill="#fff9e9" stroke-width="5" d="M73 151L51 181L75 186L64 197L106 232H116L86 156ZM165 150L189 177L165 184L179 195L140 232H128L150 155Z"/>
  <path d="M103 173H139L126 190L133 221L126 232H115L108 221L115 190Z" stroke-width="3"/>
  <path d="M118 207L126 202M116 217L128 210" stroke="#51eee0" stroke-width="3"/>
  <g transform="rotate(-5 186 212)">
    <path d="M163 203H209V225H163Z" fill="#51eee0" stroke-width="4"/>
    <path d="M171 202V196H182V202Z" fill="#fff9e9" stroke-width="3"/>
    <circle cx="175" cy="214" r="5"/>
    <path d="M187 211H202M187 217H196" stroke-width="3"/>
  </g>
  <path d="M36 232L41 207M211 231L209 224" stroke-width="4"/>
  <path d="M38 116Q16 52 83 32Q159 10 192 53Q209 72 207 112" fill="none" stroke-width="14"/>
  <path fill="#ff8925" stroke-width="7" d="M113 45C72 30 24 61 26 111C27 151 68 178 116 176C164 180 206 151 205 105C203 65 170 34 134 42L123 45Z"/>
  <path d="M99 48Q126 61 139 46Q125 36 122 22" fill="none" stroke-width="5"/>
  <path d="M123 42Q120 9 180 6Q164 56 123 42Z" fill="#8fdf49" stroke-width="6"/>
  <path d="M125 41L153 22" fill="none" stroke-width="4"/>
  <path d="M58 120Q60 149 101 163Q44 150 41 117Z" fill="#ef5621" stroke="none"/>
  <path d="M64 63L71 59M80 57L82 56" stroke="#fff9e9" stroke-width="6"/>
  <path d="M76 67L96 74M137 72L154 63" stroke-width="6"/>
  <g transform="translate(30 78) rotate(-2 82 24)" stroke="none">${shades}</g>
  <path d="M104 146L130 145" stroke-width="6"/>
  <path d="M36 92Q14 88 15 110Q14 131 38 132Z" fill="#008878" stroke-width="6"/>
  <rect x="190" y="84" width="30" height="51" rx="11" stroke-width="6" fill="#51eee0"/>
  <path d="M201 98V118" stroke-width="5"/>
  <path d="M210 136Q209 158 170 154" stroke-width="6" fill="none"/>
  <rect x="146" y="144" width="28" height="16" rx="8"/>
  <path d="M20 53L8 45M27 41L20 26M204 44L218 28M217 54L232 47" fill="none" stroke-width="6"/>
</g></svg>`;

export const briefing = `<svg viewBox="0 0 240 240" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
<g fill="#101015" stroke="#101015" stroke-linecap="round" stroke-linejoin="round">
  <g transform="rotate(-8 105 121)">
    <rect x="34" y="21" width="147" height="201" rx="8" fill="#00988d" stroke-width="7"/>
    <path d="M47 36L170 35L166 208L45 205Z" fill="#fff9e9" stroke-width="4"/>
    <path d="M65 47L67 25Q67 20 80 20L93 20C95 -1 123 -1 124 20H146Q151 20 151 25V47Z" fill="#51eee0" stroke-width="6"/>
    <circle cx="109" cy="19" r="5"/>
    <path d="M82 34H135" stroke-width="5"/>
    <path stroke="none" d="M57 63L108 61L107 77L57 76ZM115 61L156 63V73L115 74ZM57 86H148L147 101L56 98ZM57 110H82V122H57ZM90 108L146 110V124L89 121ZM57 134H139V144H56Z"/>
  </g>
  <g transform="rotate(-22 175 123)">
    <path d="M167 164H184L190 229H161Z" fill="#51eee0" stroke-width="6"/>
    <rect x="162" y="184" width="27" height="10" rx="3"/>
    <circle cx="175" cy="123" r="51" fill="#51eee0" stroke-width="7"/>
    <circle cx="175" cy="123" r="41" fill="#fff9e9" stroke-width="4"/>
    <path d="M146 113Q150 100 165 95" stroke="#fff" stroke-width="6" fill="none"/>
  </g>
  <path d="M152 111C148 81 201 78 198 108C196 123 180 121 180 135H165C164 117 181 116 182 107C183 99 167 99 167 110Z" stroke="none"/>
  <circle cx="173" cy="148" r="8"/>
  <g transform="translate(7 143) rotate(10) scale(.8)" stroke="none">${shades}</g>
  <path d="M183 49L189 27M201 55L219 36M214 66L231 61" stroke-width="6"/>
</g></svg>`;

export const vacancy = `<svg viewBox="0 0 240 240" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
<g fill="#101015" stroke="#101015" stroke-width="6" stroke-linejoin="round" stroke-linecap="round">
  <path d="M62 7L91 6L128 68L136 94L105 94Z" fill="#00988d"/>
  <path d="M151 7H187L135 96L104 83Z" fill="#51eee0"/>
  <path d="M158 26L149 42M85 28L91 39" stroke-width="4"/>
  <g transform="rotate(-7 120 150)">
    <rect x="25" y="79" width="183" height="141" rx="13" fill="#00a393" stroke-width="7"/>
    <rect x="35" y="98" width="163" height="112" rx="5" fill="#fff9e9" stroke-width="4"/>
    <path d="M98 65L137 65L135 94L99 94Z" fill="#101015" stroke-width="6"/>
    <path d="M95 92L141 92L139 109H97Z" fill="#51eee0" stroke-width="5"/>
    <path d="M112 78H123" stroke="#fff9e9" stroke-width="5"/>
    <path fill="#51eee0" stroke-width="4" d="M45 115H118V199H45Z"/>
    <path fill="#fff9e9" stroke-width="4" d="M58 156Q54 140 74 139L83 140Q82 124 101 122Q101 135 89 139C118 146 105 173 91 175Q109 179 110 198H51Q52 181 72 175Q59 171 58 156Z"/>
    <path d="M79 142L74 131" stroke-width="4"/>
    <path d="M129 175V198M142 177V199M167 174V198M185 176V198" stroke-width="6" stroke-linecap="butt"/>
    <path d="M135 176V198M150 175V199M157 175V199M174 174V198M179 175V198" stroke-width="3" stroke-linecap="butt"/>
  </g>
  <g transform="rotate(6 178 122)">
    <circle cx="178" cy="122" r="44" fill="#e2ff39" stroke-width="7"/>
    <path d="M177 98V146M153 122H201" stroke-width="16" stroke-linecap="square"/>
  </g>
  <path d="M37 78L13 69M46 63L32 46M198 58L214 42M212 72L231 67" stroke-width="6"/>
</g></svg>`;
