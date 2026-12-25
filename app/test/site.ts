import { mkdirSync } from "node:fs";

/** Кто это подключает, тому нужен готовый сервер: test/run.ts поднимает его сам и даёт адрес первым, папку для снимков второй */
const [base = "", shots = "/tmp/shots"] = process.argv.slice(2);
if (!base) throw new Error("Нужен адрес сервера. Проще так: bun run test ИМЯ");
mkdirSync(shots, { recursive: true });
export { base, shots };
