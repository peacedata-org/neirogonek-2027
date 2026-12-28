import { $ } from "./dom.ts";

/** До первого состояния пульта. На /m список песен и экран приходят в любом порядке. */
let songs = false;
let retry = false;
export function tune(step: "connect" | "songs" | "screen" | "control" | "full" | "retry" | "done") {
  const bar = $("tuning");
  if (!bar) return;
  const off = $("off");
  if (step === "full" || step === "done") {
    off.classList.remove("connecting");
    if (step === "done") bar.remove();
    return;
  }
  // Пока студия полна, не закрываем её сообщение, даже если список уже готов.
  if (step === "screen") off.classList.add("connecting");
  if (step === "songs") songs = true;
  if (step !== "screen") retry = step === "retry";
  if (!retry) {
    const percent = step === "control" ? "80%" : step === "connect" ? "15%" : "45%";
    bar.style.setProperty("--progress", percent);
    bar.querySelector("b")!.textContent = percent;
  }
  bar.querySelector("span")!.textContent = retry
    ? "Ещё попытка"
    : step === "control"
      ? "Пульт"
      : songs
        ? "Экран"
        : "Песни";
}
