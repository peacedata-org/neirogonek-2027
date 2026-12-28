// Движение общее, а сами рисунки и краски редактора в эфирный скрипт не попадают.
export const tilt = { orbit: -11, cassette: 9, spark: -14 };

export function prepareSheet(sheet) {
  sheet.style.cssText = "position:absolute;left:-12%;top:0;width:124%;height:100%;pointer-events:none;will-change:transform";
  sheet.setAttribute("aria-hidden", "true");
}

export function sweep(box, sheet, name, reverse, swap, signal, onStart) {
  const sign = (reverse ? -1 : 1) * (name === "cassette" ? -1 : 1);
  box.appendChild(sheet);
  const pose = (x, easing = "linear") => ({
    transform: "translate3d(" + x * sign + "%,0,0) skewX(" + tilt[name] + "deg)",
    easing,
  });
  const quick = name === "spark";
  return new Promise((resolve) => {
    let motion;
    function done() {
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
      swap();
      swap = null;
      motion.onfinish = null;
      motion.cancel();
      motion = sheet.animate([pose(-2), { ...pose(2, "cubic-bezier(.76,0,.61,1)"), offset: 0.38 }, pose(103)], {
        duration: quick ? 335 : 480,
        fill: "both",
      });
      motion.onfinish = done;
    };
  });
}
