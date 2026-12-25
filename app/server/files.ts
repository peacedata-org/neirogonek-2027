import { renameSync, statSync, writeFileSync } from "node:fs";

export async function readJson<T>(path: string): Promise<T | null> {
  const f = Bun.file(path);
  return (await f.exists()) ? ((await f.json()) as T) : null;
}

/** Версия файла для адреса: файл заменили, и адрес другой, старую копию из памяти браузера никто не возьмёт.
 *  Точно как ETag у Caddy: он сверяет их и надолго закрепляет в браузере только тот самый файл */
export function version(path: string) {
  const { size, mtimeNs } = statSync(path, { bigint: true });
  return `${mtimeNs.toString(36)}-${size.toString(36)}`;
}

/** Пишет через временный файл: выключение посреди записи не портит старый. */
export function writeJson(path: string, value: unknown) {
  writeFileSync(`${path}.tmp`, JSON.stringify(value, null, 1));
  renameSync(`${path}.tmp`, path);
}
