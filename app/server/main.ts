/** Вход в скомпилированный сервер: без слов запускает эфир, `block ССЫЛКА` убирает ролик гостя */
if (process.argv[2] === "block") {
  process.argv.splice(2, 1);
  await import("./block.ts");
} else await import("./index.ts");

export {};
