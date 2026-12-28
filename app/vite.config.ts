import { defineConfig } from "vite-plus";
import { airCss } from "./air.ts";
import { stamp } from "./mark.ts";
import { renderHelp } from "./web/help/render.ts";

const server = "http://localhost:2028";

export default defineConfig({
  root: "web",
  publicDir: false,
  // Текст справки попадает в страницу при сборке: поисковикам и старым браузерам скрипт не нужен
  plugins: [
    { name: "air", enforce: "pre", transform: airCss },
    {
      name: "help",
      transformIndexHtml: { order: "pre", handler: (html) => renderHelp(html) },
    },
    {
      // Первым на каждой странице: заметит, если остальное не дошло
      name: "guard",
      transformIndexHtml: {
        order: "post",
        handler(html, { bundle }) {
          const guard = Object.values(bundle ?? {}).find((x) => x.type === "chunk" && x.name === "guard");
          return (
            guard && html.replace('<script type="module"', `<script type="module" src="/${guard.fileName}"></script>$&`)
          );
        },
      },
    },
    {
      // Последним: метка это отпечаток страницы, в которой уже всё на месте
      name: "mark",
      enforce: "post",
      generateBundle: {
        order: "post",
        handler(_, bundle) {
          for (const x of Object.values(bundle))
            if (x.type === "asset" && x.fileName.endsWith(".html")) x.source = stamp(String(x.source));
        },
      },
    },
  ],
  // Для правки страниц на лету: рядом должен работать bun run start
  server: { proxy: { "/songs": server, "/clip": server, "/words": server, "/live": { target: server, ws: true } } },
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    target: "chrome79", // встроенные браузеры старых телевизоров
    // WebView в старых приложениях не понимает #RRGGBBAA: для Chrome 61 сборка сама пишет rgba()
    cssTarget: "chrome61",
    // Safari: предзагрузка сорвалась один раз, и файл не открывается, сколько страницу ни обновляй, помогает только новая вкладка
    modulePreload: false,
    reportCompressedSize: false,
    rolldownOptions: {
      input: {
        index: "web/index.html",
        p: "web/p.html",
        hello: "web/hello.html",
        help: "web/help.html",
        admin: "web/admin.html",
        privacy: "web/privacy.html",
        vitrina: "web/vitrina.html",
        guard: "web/guard.ts",
      },
    },
  },
  test: { root: ".", include: ["test/*.test.ts"] },
  fmt: { printWidth: 120, ignorePatterns: ["web/*.html"] },
  lint: { options: { typeAware: true, typeCheck: true }, rules: { "typescript/no-explicit-any": "error" } },
});
