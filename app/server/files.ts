import { renameSync, statSync, writeFileSync } from "node:fs";

export async function readJson<T>(path: string): Promise<T | null> {
  const f = Bun.file(path);
  return (await f.exists()) ? ((await f.json()) as T) : null;
}

/** Версия файла для адреса: файл заменили, и адрес другой, старую копию из памяти браузера никто не возьмёт.
 *  Точно как ETag у Caddy: он сверяет их и надолго закрепляет в браузере только тот самый файл */
export const version = (path: string) => stamp(statSync(path, { bigint: true }));
export const stamp = ({ size, mtimeNs }: { size: bigint; mtimeNs: bigint }) =>
  `${mtimeNs.toString(36)}-${size.toString(36)}`;
/** Файл могли убрать только что: тогда null */
export function versionIfAny(path: string) {
  const found = statSync(path, { bigint: true, throwIfNoEntry: false });
  return found ? stamp(found) : null;
}

/** Пишет через временный файл: выключение посреди записи не портит старый. */
export function writeJson(path: string, value: unknown) {
  writeFileSync(`${path}.tmp`, JSON.stringify(value, null, 1));
  renameSync(`${path}.tmp`, path);
}
