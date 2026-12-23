/** Чужие программы (yt-dlp, ffmpeg, ffprobe) запускаем с пределом по времени и убиваем вместе с детьми. */
import { Fail } from "./errors.ts";

const groups = new Set<number>();
/** Своя группа у каждого запуска: так сигнал достаёт и тех, кого программа породила сама */
function kill(pid: number) {
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    // группа уже пустая
  }
}
// Отдельная группа не получает Ctrl+C из терминала, поэтому убираем за собой сами
process.on("exit", () => groups.forEach(kill));
for (const signal of ["SIGTERM", "SIGHUP"] as const) process.once(signal, () => process.exit());

export type Limits = {
  ms: number;
  signal?: AbortSignal | undefined;
  env?: Record<string, string | undefined>;
  /** Раз в секунду: вернул причину, значит пора убивать */
  watch?: () => Fail | null;
};

export async function run(command: string[], { ms, signal, env, watch }: Limits) {
  signal?.throwIfAborted();
  const name = command[0]!;
  // timeout из coreutils: даже если сервер убьют насмерть, сирота не будет жить вечно
  const guard = ["timeout", "--signal=KILL", `${Math.ceil(ms / 1000) + 5}`];
  const p = Bun.spawn([...guard, ...command], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    detached: true,
    ...(env && { env }),
  });
  groups.add(p.pid);
  let why: unknown;
  const stop = (reason: unknown) => {
    why ??= reason;
    kill(p.pid);
  };
  const timer = setTimeout(() => stop(new Fail("slow", `${name}: дольше ${ms / 1000} с`)), ms);
  const tick = watch && setInterval(() => ((bad) => bad && stop(bad))(watch()), 1000);
  const abort = () => stop(signal!.reason);
  signal?.addEventListener("abort", abort);
  try {
    const [out, err, code] = await Promise.all([
      new Response(p.stdout).text(),
      new Response(p.stderr).text(),
      p.exited,
    ]);
    if (why) throw why;
    return { out, err, code };
  } finally {
    clearTimeout(timer);
    clearInterval(tick);
    signal?.removeEventListener("abort", abort);
    kill(p.pid); // на случай, если дети пережили родителя
    groups.delete(p.pid);
  }
}
