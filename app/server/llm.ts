/** Запрос к нейросети с запасной моделью LLM_FALLBACK. Основная отказала: сразу спрашиваем запасную.
 *  Основная тянет: через 40% срока зовём запасную вдогонку и берём, кто ответит первым.
 *  Здесь же видно, какая модель жива: счётчики `llm:ИМЯ` читает страница хозяина. */
import { MINUTE } from "../day.ts";
import { journal } from "./journal.ts";
import { pulse } from "./pulse.ts";

type Env = Record<string, string | undefined>;
export type Message = { role: "system" | "user" | "assistant"; content: string };

const HEAD = 0.4; // какую часть срока основная отвечает одна
/** Отказавшую модель минуту не спрашиваем первой */
const tired = new Map<string, number>();
const resting = (name: string) => (tired.get(name) ?? 0) > Date.now();
/** Когда модель в последний раз ответила или отказала */
const heard = new Map<string, number>();

function rest(name: string, why: unknown) {
  if (!resting(name)) journal.note("warn", "Модель", `${name}: ${why instanceof Error ? why.message : why}`);
  tired.set(name, Date.now() + MINUTE);
}

/** Один запрос к одной модели. over: ответ больше не нужен, это не отказ */
async function request<T>(
  env: Env,
  name: string,
  messages: Message[],
  signal: AbortSignal,
  read: (text: string) => T,
  over?: AbortSignal,
) {
  const since = Date.now();
  try {
    const r = await fetch(`${env.LLM_BASE_URL}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.LLM_API_KEY}`,
        "Content-Type": "application/json",
        "User-Agent": "curl/8",
      },
      body: JSON.stringify({ model: name, reasoning_effort: "low", messages }),
      signal,
    });
    if (!r.ok) throw new Error(`ответ ${r.status}`);
    const body = (await r.json()) as { choices?: { message?: { content?: string } }[] };
    const answer = read(body.choices?.[0]?.message?.content ?? "");
    heard.set(name, Date.now());
    pulse.service(`llm:${name}`, true, Date.now() - since);
    return answer;
  } catch (e) {
    if (!over?.aborted) {
      heard.set(name, Date.now());
      pulse.service(`llm:${name}`, false);
      rest(name, e);
    }
    throw e;
  }
}

/** read разбирает текст ответа. Бросил ошибку: считаем, что модель не ответила */
export function ask<T>(
  env: Env,
  model: string,
  messages: Message[],
  wait: number,
  read: (text: string) => T,
): Promise<T> {
  const spare = env.LLM_FALLBACK;
  const line = spare && spare !== model ? [model, spare] : [model];
  if (resting(model) && !resting(line.at(-1)!)) line.reverse();
  const over = new AbortController();
  const signal = AbortSignal.any([over.signal, AbortSignal.timeout(wait)]);

  return new Promise<T>((done, fail) => {
    let next = 0;
    let left = line.length;
    let trouble: unknown;
    const go = () => {
      const name = line[next++];
      if (!name) return;
      request(env, name, messages, signal, read, over.signal).then(
        (answer) => {
          if (over.signal.aborted) return;
          clearTimeout(timer);
          over.abort();
          // Первая не успела даже с форой: минуту начинаем не с неё
          if (name !== line[0] && !resting(line[0]!)) rest(line[0]!, "отвечает долго");
          done(answer);
        },
        (e) => {
          if (over.signal.aborted) return;
          trouble ??= e;
          if (--left) return go();
          clearTimeout(timer);
          fail(trouble);
        },
      );
    };
    const timer = setTimeout(go, wait * HEAD);
    go();
  });
}

export type Role = "main" | "spare" | "sms";
/** Все модели из настроек и кто чем занят. Одна модель может быть сразу в двух ролях */
export function crew(env: Env): { name: string; roles: Role[] }[] {
  if (!env.LLM_BASE_URL || !env.LLM_API_KEY) return [];
  const jobs: [Role, string | undefined][] = [
    ["main", env.LLM_MODEL],
    ["spare", env.LLM_FALLBACK],
    ["sms", env.LLM_MODERATOR || env.LLM_MODEL],
  ];
  const all = new Map<string, Role[]>();
  for (const [role, name] of jobs) if (name) all.set(name, [...(all.get(name) ?? []), role]);
  return [...all].map(([name, roles]) => ({ name, roles }));
}

const SURE = 3; // столько отказов подряд, и считаем, что модель лежит
export const lies = (name: string) => (pulse.streak.get(`llm:${name}`)?.bad ?? 0) >= SURE;

/** Молчит пять минут или в прошлый раз отказала: спрашиваем сами, чтобы узнать о беде раньше гостей */
export function probe(env: Env, now = Date.now()) {
  const due = crew(env).filter(({ name }) => {
    const bad = pulse.streak.get(`llm:${name}`)?.bad ?? 0;
    return now - (heard.get(name) ?? 0) >= (bad ? 0.9 : 5) * MINUTE;
  });
  const messages: Message[] = [{ role: "user", content: "Ответь одним словом: работает?" }];
  const read = (text: string) => {
    if (!text.trim()) throw new Error("пустой ответ");
  };
  return Promise.allSettled(due.map(({ name }) => request(env, name, messages, AbortSignal.timeout(20_000), read)));
}
/** Без запасной модели сами не спрашиваем: переключаться не на кого, хватит запросов гостей */
export function patrol(env: Env) {
  if (!env.LLM_FALLBACK) return;
  void probe(env);
  setInterval(() => void probe(env), MINUTE).unref();
}
