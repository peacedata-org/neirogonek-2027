// Движение общее, а сами рисунки и краски редактора в эфирный скрипт не попадают.
export const tilt = { orbit: -11, cassette: 9, spark: -14 };

// Слева направо, как в .tiles.four на пульте.
const buttons = ["clip", "studio", "rest", "tv"];
export function cutDirection(from, to) {
  const a = buttons.indexOf(from);
  const b = buttons.indexOf(to);
  // Знак — направление движения: к кнопке слева полотно въезжает с левого края.
  return a < 0 || b < 0 ? 0 : Math.sign(a - b);
}

export function prepareSheet(sheet) {
  sheet.style.cssText =
    "position:absolute;left:-12%;top:0;width:124%;height:100%;pointer-events:none;will-change:transform";
  sheet.setAttribute("aria-hidden", "true");
}

/** ready: полотно закрыло экран и стоит, пока не true, но не дольше HOLD */
const HOLD = 1500;
export function sweep(box, sheet, name, sign, swap, signal, onStart, ready) {
  box.appendChild(sheet);
  const pose = (x, easing = "linear") => ({
    transform: "translate3d(" + x * sign + "%,0,0) skewX(" + tilt[name] + "deg)",
    easing,
  });
  const quick = name === "spark";
  return new Promise((resolve) => {
    let motion;
    let wait;
    function done() {
      clearInterval(wait);
      motion.onfinish = null;
      motion.cancel();
      document.removeEventListener("visibilitychange", finish);
      if (signal) signal.removeEventListener("abort", finish);
      sheet.remove();
      resolve();
    }
    function finish() {
      if (swap) swap();
      done();
    }
    document.addEventListener("visibilitychange", finish);
    if (signal) signal.addEventListener("abort", finish);
    onStart?.(name, signal);
    motion = sheet.animate([pose(-103, "cubic-bezier(.39,0,.1,1)"), pose(-2)], {
      duration: quick ? 245 : 345,
      fill: "both",
    });
    motion.onfinish = () => {
      if (!sheet.isConnected) return;
      if (swap) swap();
      swap = null;
      const till = Date.now() + HOLD;
      const open = () => {
        if (ready && !ready() && Date.now() < till) return;
        clearInterval(wait);
        leave();
      };
      if (ready) wait = setInterval(open, 50);
      open();
    };
    function leave() {
      motion.onfinish = null;
      motion.cancel();
      motion = sheet.animate([pose(-2), { ...pose(2, "cubic-bezier(.76,0,.61,1)"), offset: 0.38 }, pose(103)], {
        duration: quick ? 335 : 480,
        fill: "both",
      });
      motion.onfinish = done;
    }
  });
}
