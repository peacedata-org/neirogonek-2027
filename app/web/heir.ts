/** Новая версия страницы, которую прежняя держит в невидимой рамке (shell.ts) и в которую между песнями отдаёт эфир.
 *  Пока её не позвали, она грузит свои файлы и молчит: ни связи, ни клипа, ни часов.
 *  Договор с ней: home.ts */
import { hear, type Kit, tell } from "./home.ts";
import { SILENCE } from "./sound.ts";

/** Пустит ли браузер звук без нажатия. Спрашиваем делом: часть приставок разрешает его каждому плееру отдельно */
const sounds = () =>
  new Audio(SILENCE).play().then(
    () => true,
    () => false,
  );

/** Говорит внешнему окну, что готова, и ждёт своей очереди. Не готова: прежняя страница остаётся в эфире */
export function wait(start: (kit: Kit) => void) {
  hear(() => parent, { go: ({ kit }) => start((kit || {}) as Kit) });
  const check = async () => {
    const mark = document.querySelector<HTMLMetaElement>("meta[name=mark]");
    if (await sounds()) tell(parent, "ready", { mark: mark ? mark.content : "" });
    else tell(parent, "fail", { why: "no sound" });
  };
  if (document.readyState === "complete") void check();
  else addEventListener("load", () => void check());
}
