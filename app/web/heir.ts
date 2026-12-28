/** Новая версия страницы, которую прежняя держит в невидимой рамке (shell.ts) и в которую между песнями отдаёт эфир.
 *  Пока её не позвали, она грузит свои файлы и молчит: ни связи, ни клипа, ни часов. Своих плееров у неё нет, она получит
 *  прежние, уже открытые нажатием (players.ts). Договор с окном: home.ts */
import { ours, silent } from "./fail.ts";
import { hear, heir, home, type Kit, tell } from "./home.ts";
import { lack } from "./players.ts";

silent(!!heir);
let settled = false;
/** Не вышло: прежняя страница забирает эфир обратно. Когда он уже наш, возвращать его некому. false: разбираемся сами */
export function giveUp(why: string) {
  if (settled) return false;
  tell(home, "fail", { why });
  return true;
}

/** Песня пошла. С этого слова эфир наш: прежнюю страницу окно сейчас отпустит, и возвращать его уже некому */
export function sing() {
  settled = true;
  tell(home, "plays");
}

/** Говорит окну, что готова, и ждёт своей очереди. start: плееры свободны, выходим в эфир. mine: прежняя страница ушла */
export function wait(start: (kit: Kit) => void, mine: () => void) {
  hear(() => home, {
    go: ({ kit }) => start((kit || {}) as Kit),
    yours() {
      silent(false);
      mine();
    },
  });
  window.addEventListener("error", (e) => ours(e) && giveUp(`broke, ${e.message}`));
  window.addEventListener("unhandledrejection", (e) => giveUp(`broke, ${String(e.reason)}`));
  const come = () => {
    if (lack) return giveUp(lack);
    const mark = document.querySelector<HTMLMetaElement>("meta[name=mark]");
    tell(home, "ready", { mark: mark ? mark.content : "" });
  };
  if (document.readyState === "complete") come();
  else addEventListener("load", come);
}
