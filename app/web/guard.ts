/** Страница открылась не вся: главный файл или стили не дошли. Работать в ней уже некому, поэтому обновляет её этот файл.
 *  Стоит на каждой странице первым, см. vite.config.ts. Идущему вечеру не мешает: следит только за тем, как страница открывалась. */
import "./early.ts";
import { complain } from "./fail.ts";
import { heir, tell } from "./home.ts";

const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
let going: Promise<void> | undefined;

/** Обновляет страницу, но не чаще раза в десять минут: по кругу не ходим. false: сейчас нельзя.
 *  Память закрыта: не узнать, обновлялись ли уже, значит, не обновляем */
export async function renew() {
  const key = `renewed ${location.pathname}`;
  try {
    if (Date.now() - Number(sessionStorage.getItem(key) ?? 0) < 600_000) return false;
    going ??= (async () => {
      // Без связи вместо страницы появилась бы ошибка браузера, и вернуть её мог бы только гость
      while (!(await fetch(location.pathname, { cache: "no-store" }).catch(() => null))?.ok) await pause(2000);
      sessionStorage.setItem(key, String(Date.now()));
      location.reload();
      await new Promise(() => {}); // эта страница уже уходит
    })();
    await going;
    return true;
  } catch {
    return false;
  }
}

/** Файл нашей сборки. Браузеры и расширения вставляют в страницу своё (Via на Android так прячет рекламу): не дошло оно или
 *  закрыто от чтения, а страница цела, обновлять её незачем */
const ours = (url: string) => url.startsWith(`${location.origin}/assets/`);

async function broken(file: string) {
  if (heir) return tell(parent, "fail", { why: "did not load" }); // прежняя версия в эфире, она и останется
  if (!(await renew())) complain(`Page did not load: ${file.split("/").pop()}`);
}
/** Ещё раз зовёт leap.ts: он меняет страницу, не загружая её заново */
export function guard() {
  addEventListener(
    "error",
    (e) =>
      e.target instanceof HTMLScriptElement &&
      e.target.type === "module" &&
      ours(e.target.src) &&
      void broken(e.target.src),
    true,
  );
  /** Стили самой страницы. Те, что придут с ленивой частью, она и повторит */
  const styles = [...document.querySelectorAll<HTMLLinkElement>("link[rel=stylesheet]")].filter((x) => ours(x.href));
  addEventListener("load", () => {
    const lost = styles.find((x) => {
      // Стили не дошли: Chrome и Safari не дают прочитать их правила, а в Firefox правил просто нет
      try {
        return !x.sheet!.cssRules.length;
      } catch {
        return true;
      }
    });
    if (lost) void broken(lost.href);
  });
}
guard();
