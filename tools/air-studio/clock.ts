import { drawClock } from "../../app/web/clock.ts";
import { makeFlakes } from "../../app/web/snow.ts";
import { local } from "../../app/web/zone.ts";
makeFlakes();
function tick() {
  const label = document.querySelector(".air-time");
  if (!label) return drawClock();
  const stamp = local().toLocaleTimeString("ru", { hour: "2-digit", minute: "2-digit" });
  if (label.textContent !== stamp) label.textContent = stamp;
}
tick();
setInterval(tick, 3000);
