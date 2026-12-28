/** Гирлянда первого экрана: от левого края через ниточки шаров и вверх, на букву «Р» логотипа.
 *  Раскладка у каждого окна своя, поэтому линию считаем по местам.
 *  На телефоне между шарами и логотипом телевизор: там она от края до края */
const SVG = "http://www.w3.org/2000/svg";
/** Ножка буквы «Р» в долях логотипа: левый и правый край */
const LEG = { left: 0.4165, right: 0.4435 };

export function rope() {
  const hero = document.querySelector<HTMLElement>(".hero")!;
  const logo = hero.querySelector(".logo")!;
  const head = hero.querySelector("h1")!;
  const svg = hero.querySelector(".rope")!;
  const balls = [...hero.querySelectorAll<HTMLElement>(".toys li")];
  const lines = ["", "fir"].map((name) => {
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("class", name);
    svg.append(path);
    return path;
  });
  const draw = () => {
    // Главную сменили на эфир, не загружая заново (leap.ts): наблюдатель ещё жив, а страницы под ним уже нет
    if (!hero.isConnected || document.body.classList.contains("on")) return;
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
      // Прямые строки шире старой дуги: огибаем заголовок вместе со значком.
      const box = head.getBoundingClientRect();
      const [right, top] = at(box.right, box.top);
      const out = Math.max(c[0] + step * 0.55, right + step * 0.26, x + step * 0.25);
      const bend = Math.min(step * 0.4, (c[1] - y) / 3);
      const shoulder = Math.max(top, y + bend);
      d += `C${out - bend * 0.6} ${c[1] - step * 0.06} ${out} ${c[1] - bend * 0.2} ${out} ${c[1] - bend}`;
      d += `V${shoulder}C${out} ${y + 6} ${x + bend} ${y + bend * 0.6} ${x} ${y}L${x2} ${y2}`;
      // Второй виток: между ними гирлянда прячется за буквой
      d += `M${leg(LEG.right, 0.888).join(" ")}L${leg(LEG.left, 0.858).join(" ")}`;
    } else d += `Q${c[0] + step * 0.4} ${c[1] - step * 0.1} ${at(base.right, 0)[0] + 10} ${c[1] - step * 0.2}`;
    for (const path of lines) path.setAttribute("d", d);
  };
  const watch = new ResizeObserver(draw);
  for (const e of [hero, logo, head, ...balls]) watch.observe(e);
  void document.fonts.ready.then(draw);
  draw();
}
