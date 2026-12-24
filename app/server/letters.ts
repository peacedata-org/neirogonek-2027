/** Рубрика «Письма в редакцию»: у каждой песни своё письмо зрителя, и ответ Аркадия приводит к ней. */
import { ROOT } from "./root.ts";
import { existsSync, readFileSync } from "node:fs";

const FILE = `${ROOT}/letters.json`;
const LETTERS = existsSync(FILE) ? (JSON.parse(readFileSync(FILE, "utf8")) as Record<string, string>) : {};

const read = (text: string) => `Письма в редакцию. ${text}`;

/** Что прозвучит перед песней или null, если письма о ней не приходило */
export const letter = (song: string) => (Object.hasOwn(LETTERS, song) ? read(LETTERS[song]!) : null);
/** Каждая третья перебивка */
export const postman = (turn: number) => turn % 3 === 1;
/** Все письма озвучены заранее */
export const mail = () => Object.values(LETTERS).map(read);
