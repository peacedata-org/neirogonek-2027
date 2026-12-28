/** Метка страницы: отпечаток её готового HTML. В нём имена всех главных файлов, поэтому поменялась любая часть страницы,
 *  поменялась и метка. Ставит её сборка (vite.config.ts), сервер читает из dist (server/fresh.ts), сама страница находит
 *  у себя в разметке (web/fresh.ts) */
import { createHash } from "node:crypto";

const TAG = /<meta name="mark" content="(\w*)">/;
/** Пусто: страницу собрали до того, как появились метки */
export const markOf = (html: string) => TAG.exec(html)?.[1] ?? "";
export function stamp(html: string) {
  const bare = html.replace(TAG, "");
  const mark = createHash("sha256").update(bare).digest("hex").slice(0, 12);
  return bare.replace("</head>", `<meta name="mark" content="${mark}"></head>`);
}
