/** Рисует хлопья один раз в картинку, дальше их двигает CSS.
 *  Именно SVG: прочитать свой canvas Firefox с защитой от слежки не даёт и подсовывает вместо снега цветные полосы. */
export function makeFlakes() {
  const size = 512;
  let dots = "";
  for (let i = 0; i < 26; i++) {
    const r = 1.2 + Math.random() * 3;
    const place = () => (r + Math.random() * (size - 2 * r)).toFixed(1);
    dots += `<circle cx="${place()}" cy="${place()}" r="${r.toFixed(1)}" fill-opacity="${(0.45 + r * 0.13).toFixed(2)}"/>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" fill="white">${dots}</svg>`;
  document.documentElement.style.setProperty("--flakes", `url("data:image/svg+xml,${encodeURIComponent(svg)}")`);
}
