import { renameSync, statSync, writeFileSync } from "node:fs";

export async function readJson<T>(path: string): Promise<T | null> {
  const f = Bun.file(path);
  return (await f.exists()) ? ((await f.json()) as T) : null;
}

/** Версия файла для адреса: файл заменили, и адрес другой, старую копию из памяти браузера никто не возьмёт */
export function version(path: string) {
  const { size, mtimeMs } = statSync(path);
  return `${size.toString(36)}-${Math.floor(mtimeMs / 1000).toString(36)}`;
}

/** Пишет через временный файл: выключение посреди записи не портит старый. */
export function writeJson(path: string, value: unknown) {
  writeFileSync(`${path}.tmp`, JSON.stringify(value, null, 1));
  renameSync(`${path}.tmp`, path);
}
