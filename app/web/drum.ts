/** Кнопка с надписью на барабане: «Включить эфир» проворачивается в «Эфир на паузу» и обратно. */
const still = matchMedia("(prefers-reduced-motion: reduce)");

export function drum(button: HTMLElement) {
  const [idle, busy] = button.querySelector(".reel")!.children as unknown as [HTMLElement, HTMLElement];
  let was = false;
  return (on: boolean) => {
    if (on === was) return;
    was = on;
    const [come, leave] = on ? [busy, idle] : [idle, busy];
    button.classList.toggle("airing", on);
    come.removeAttribute("aria-hidden");
    leave.setAttribute("aria-hidden", "true");
    if (still.matches) return;
    // Стоим на поверхности барабана: ось внутри, за надписью
    const face = (deg: number, opacity: number) => ({
      transform: `perspective(260px) translateZ(-1.1em) rotateX(${deg}deg) translateZ(1.1em)`,
      opacity,
      visibility: "visible",
    });
    const way = on ? 1 : -1;
    const spin = { duration: 620, easing: "cubic-bezier(0.3, 1.35, 0.5, 1)" };
    leave.animate([face(0, 1), face(50 * way, 0.8), face(95 * way, 0)], spin);
    come.animate([face(-95 * way, 0), face(-45 * way, 0.8), face(0, 1)], spin);
    // Снег на кнопке подпрыгивает
    button.animate(
      [{ transform: "none" }, { transform: "translateY(-11px) rotate(-2deg)", offset: 0.35 }, { transform: "none" }],
      { duration: 520, easing: "ease-out", pseudoElement: "::before" },
    );
  };
}
