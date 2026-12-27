/** Голос: сервис tools/voice на этом же компьютере, готовые фразы лежат в data/voice. Нет голоса: остаются субтитры. */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";

import { journal } from "./journal.ts";
import { pulse } from "./pulse.ts";
import { spoken } from "./spoken.ts";

const URL = process.env.VOICE_URL ?? "http://127.0.0.1:2031";
/** Входит в имя записи: сменили голос или обработку, меняем и метку, старые записи не подхватятся */
const NAME = "komik 1";
const KEEP = 3 * 24 * 3600_000;

/** Больше фраз голос за отведённые 15 секунд всё равно не прочтёт: остальные сразу идут субтитрами */
const QUEUE = 60;

/** Метки вздохов и пауз нужны только голосу, на экран они не попадают. */
export const readable = (text: string) =>
  text
    .replace(/\u0301/g, "") // ударения нужны голосу, а не зрителю
    .replace(/<[^<>]{0,30}>/g, " ")
    .replace(/\s+/g, " ")
    .replace(/ ([.,!?…])/g, "$1")
    .trim();

export class Voice {
  /** Сколько фраз озвучивается прямо сейчас */
  get waiting() {
    return this.busy.size;
  }
  /** Одну фразу одновременно просят разные комнаты: озвучиваем один раз */
  private busy = new Map<string, Promise<boolean>>();

  /** kept: постоянные реплики, их озвучил заранее record.ts. Лежат бессрочно */
  constructor(
    private dir: string,
    private kept = `${dir}/../phrases`,
  ) {
    mkdirSync(dir, { recursive: true });
    this.sweep();
    setInterval(() => this.sweep(), 3600_000).unref();
  }

  /** Комнаты живут трое суток, реплики для них тоже. */
  private sweep() {
    for (const f of readdirSync(this.dir))
      if (Date.now() - statSync(`${this.dir}/${f}`).mtimeMs > KEEP) rmSync(`${this.dir}/${f}`);
  }

  /** Где лежит запись. Ещё нет: сюда её и положим */
  file(name: string) {
    const ours = `${this.kept}/${name}.mp3`;
    return existsSync(ours) ? ours : `${this.dir}/${name}.mp3`;
  }

  name(text: string) {
    return createHash("sha256")
      .update(`${NAME}\n${spoken(readable(text))}`)
      .digest("hex")
      .slice(0, 16);
  }

  /** Имя готовой записи или null, если её ещё нет. */
  ready(text: string) {
    const name = this.name(text);
    return existsSync(this.file(name)) ? name : null;
  }

  /** Сколько секунд звучит готовая запись: сервис отдаёт ровно 64 кбит/с. */
  seconds(text: string) {
    const name = this.ready(text);
    return name ? statSync(this.file(name)).size / 8000 : null;
  }

  /** careful: запись впрок, голос делает больше дублей и сверяет слова */
  async say(text: string, careful = false): Promise<string | null> {
    const name = this.name(text);
    if (existsSync(this.file(name))) return name;
    let job = this.busy.get(name);
    if (!job) {
      if (this.busy.size >= QUEUE) return null;
      job = this.make(text, this.file(name), careful).finally(() => this.busy.delete(name));
      this.busy.set(name, job);
    }
    return (await job) ? name : null;
  }

  private async make(text: string, file: string, careful: boolean) {
    const since = Date.now();
    try {
      const r = await fetch(`${URL}/speak`, {
        method: "POST",
        body: JSON.stringify({ text: spoken(readable(text)), careful }),
        signal: AbortSignal.timeout(careful ? 170_000 : 15_000),
      });
      if (!r.ok) throw new Error(`ответ ${r.status}`);
      await Bun.write(`${file}.tmp`, await r.arrayBuffer());
      renameSync(`${file}.tmp`, file);
      pulse.service("voice", true, Date.now() - since);
      return true;
    } catch (e) {
      console.log("Голос не ответил:", e instanceof Error ? e.message : e);
      pulse.service("voice", false);
      journal.note("warn", "Голос", e);
      return false;
    }
  }
}
