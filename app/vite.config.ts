import { defineConfig } from "vite-plus";
import { renderHelp } from "./web/help/render.ts";

const server = "http://localhost:2028";

export default defineConfig({
  root: "web",
  publicDir: false,
  // Текст справки попадает в страницу при сборке: поисковикам и старым браузерам скрипт не нужен
  plugins: [
    {
      name: "help",
      transformIndexHtml: { order: "pre", handler: (html) => renderHelp(html) },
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
      },
    },
  },
  test: { root: ".", include: ["test/*.test.ts"] },
  fmt: { printWidth: 120, ignorePatterns: ["web/*.html"] },
  lint: { options: { typeAware: true, typeCheck: true }, rules: { "typescript/no-explicit-any": "error" } },
});
