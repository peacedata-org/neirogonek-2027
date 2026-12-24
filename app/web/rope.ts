/** Гирлянда первого экрана: от левого края через ниточки шаров и вверх, на букву «Р» логотипа.
 *  Раскладка у каждого окна своя, поэтому линию считаем по местам. Заголовок написан вдоль неё.
 *  На телефоне между шарами и логотипом телевизор: там она от края до края */
const SVG = "http://www.w3.org/2000/svg";
/** Ножка буквы «Р» в долях логотипа: левый и правый край */
const LEG = { left: 0.4165, right: 0.4435 };

export function rope() {
  const hero = document.querySelector<HTMLElement>(".hero")!;
  const logo = hero.querySelector(".logo")!;
  const svg = hero.querySelector(".rope")!;
  const balls = [...hero.querySelectorAll<HTMLElement>(".toys li")];
  const lines = ["", "fir"].map((name) => {
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("class", name);
    svg.append(path);
    return path;
  });
  // Настоящий заголовок остаётся на месте невидимым: он держит высоту и его читают вслух
  const head = hero.querySelector<HTMLElement>("h1")!;
  const words = ["Новогоднее караоке и\u00a0игры", "на\u00a0вашем телевизоре"].map((line, k) => {
    const way = document.createElementNS(SVG, "path");
    way.id = `way${k}`;
    way.setAttribute("class", "way");
    const text = document.createElementNS(SVG, "text");
    const along = document.createElementNS(SVG, "textPath");
    along.setAttribute("href", `#way${k}`);
    along.textContent = line;
    text.append(along);
    svg.append(way, text);
    return { way, text, along };
  });
  head.classList.add("along");
  const draw = () => {
    if (document.body.classList.contains("on")) return;
    const base = hero.getBoundingClientRect();
    const zoom = base.width / hero.offsetWidth || 1;
    const at = (x: number, y: number) => [(x - base.left) / zoom, (y - base.top) / zoom] as const;
    const knots = balls.map((e) => {
      const r = e.getBoundingClientRect();
      return at(r.left + r.width / 2, r.top - r.height * 0.32);
    });
    const [a, b, c] = knots as [(typeof knots)[0], (typeof knots)[0], (typeof knots)[0]];
    const step = b[0] - a[0];
    const edge = at(0, 0)[0];
    // Провисает под средним шаром: в нижней точке линия ровная
    let d = `M${edge - 10} ${a[1] - step * 0.12}Q${a[0] - step * 0.4} ${a[1] - step * 0.06} ${a[0]} ${a[1]}`;
    d += `C${a[0] + step * 0.4} ${a[1] + step * 0.08} ${b[0] - step * 0.4} ${b[1]} ${b[0]} ${b[1]}`;
    d += `S${c[0] - step * 0.4} ${c[1] + step * 0.1} ${c[0]} ${c[1]}`;
    if (innerWidth > 760) {
      const l = logo.getBoundingClientRect();
      const leg = (x: number, y: number) => at(l.left + l.width * x, l.top + l.height * y);
      const [x, y] = leg(LEG.right, 0.955);
      const [x2, y2] = leg(LEG.left, 0.925);
      const tall = c[1] - y;
      const out = Math.max(c[0], x) + step * 0.45;
      d += `C${out} ${c[1] - step * 0.12} ${x + step * 0.35} ${y + tall * 0.16} ${x} ${y}L${x2} ${y2}`;
      // Второй виток: между ними гирлянда прячется за буквой
      d += `M${leg(LEG.right, 0.888).join(" ")}L${leg(LEG.left, 0.858).join(" ")}`;
    } else d += `Q${c[0] + step * 0.4} ${c[1] - step * 0.1} ${at(base.right, 0)[0] + 10} ${c[1] - step * 0.2}`;
    // Обе строки повторяют изгиб гирлянды над шарами. Буквы такие, чтобы первая строка дошла до последнего шара
    const left = at(head.getBoundingClientRect().left, 0)[0];
    const size = Math.min(56, ((c[0] + step * 0.36 - left) / 14.4) | 0);
    for (const [k, { way, text }] of words.entries()) {
      const up = size * (0.62 + (1 - k) * 1.2);
      const [y1, y2, y3] = [a[1] - up, b[1] - up, c[1] - up];
      const far = c[0] + step;
      way.setAttribute(
        "d",
        `M${left} ${y1 - step * 0.05}Q${(left + a[0]) / 2} ${y1 - step * 0.04} ${a[0]} ${y1}` +
          `C${a[0] + step * 0.4} ${y1 + step * 0.08} ${b[0] - step * 0.4} ${y2} ${b[0]} ${y2}` +
          `S${c[0] - step * 0.4} ${y3 + step * 0.1} ${c[0]} ${y3}L${far} ${y3 - step * 0.25}`,
      );
      text.style.fontSize = `${size}px`;
    }
    for (const path of lines) path.setAttribute("d", d);
  };
  const watch = new ResizeObserver(draw);
  for (const e of [hero, logo, ...balls]) watch.observe(e);
  void document.fonts.ready.then(draw);
  draw();
}
