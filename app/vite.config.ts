import { defineConfig, type UserConfig } from "vite-plus";

const server = "http://localhost:2028";

/** Часть браузеров на телевизорах (WebView в старых приложениях) не понимает цвет #RRGGBBAA: вместо подложки пустота.
 *  Сборка сама сокращает rgba() до такой записи, поэтому переписываем уже готовый CSS */
const plainColors: NonNullable<UserConfig["plugins"]>[number] = {
  name: "plain-colors",
  enforce: "post",
  generateBundle(_, files) {
    for (const f of Object.values(files))
      if (f.type === "asset" && f.fileName.endsWith(".css"))
        f.source = String(f.source).replace(
          /([:,(\s])#([\da-f]{8}|[\da-f]{4})(?=[\s,;)}!])/gi,
          (_all, before: string, hex: string) => {
            const [r, g, b, a] = (hex.length === 4 ? hex.replace(/./g, "$&$&") : hex)
              .match(/../g)!
              .map((x) => parseInt(x, 16));
            return `${before}rgba(${r},${g},${b},${Number((a! / 255).toFixed(3))})`;
          },
        );
  },
};

export default defineConfig({
  root: "web",
  plugins: [plainColors],
  publicDir: false,
  // Для правки страниц на лету: рядом должен работать bun run start
  server: { proxy: { "/songs": server, "/clip": server, "/words": server, "/live": { target: server, ws: true } } },
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    target: "chrome79", // встроенные браузеры старых телевизоров
    reportCompressedSize: false,
    rolldownOptions: { input: { index: "web/index.html", p: "web/p.html", hello: "web/hello.html" } },
  },
  test: { root: ".", include: ["test/*.test.ts"] },
  fmt: { printWidth: 120, ignorePatterns: ["web/*.html"] },
  lint: { options: { typeAware: true, typeCheck: true }, rules: { "typescript/no-explicit-any": "error" } },
});
