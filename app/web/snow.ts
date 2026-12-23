/** Рисует хлопья один раз в картинку, дальше их двигает CSS. */
export function makeFlakes() {
  const size = 512;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const cx = c.getContext("2d")!;
  cx.fillStyle = "#fff";
  for (let i = 0; i < 26; i++) {
    const r = 1.2 + Math.random() * 3;
    const place = () => r + Math.random() * (size - 2 * r);
    cx.globalAlpha = 0.45 + r * 0.13;
    cx.beginPath();
    cx.arc(place(), place(), r, 0, 7);
    cx.fill();
  }
  document.documentElement.style.setProperty("--flakes", `url(${c.toDataURL()})`);
}
