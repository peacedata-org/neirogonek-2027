import { drawClock } from "../../app/web/clock.ts";
import { makeFlakes } from "../../app/web/snow.ts";
makeFlakes();
drawClock();
setInterval(drawClock, 3000);
