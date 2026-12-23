import { defineConfig } from "vite-plus";

const server = "http://localhost:2028";

export default defineConfig({
  root: "web",
  publicDir: false,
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
        admin: "web/admin.html",
        privacy: "web/privacy.html",
      },
    },
  },
  test: { root: ".", include: ["test/*.test.ts"] },
  fmt: { printWidth: 120, ignorePatterns: ["web/*.html"] },
  lint: { options: { typeAware: true, typeCheck: true }, rules: { "typescript/no-explicit-any": "error" } },
});
