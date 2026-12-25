import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { Trivia } from "../server/trivia.ts";

const FACTS = { песня: ["а", "б", "в", "г"] };

test("факты в комнате не повторяются, пока не кончатся, и помнятся после перезапуска", async () => {
  const dir = mkdtempSync(`${tmpdir()}/trivia-`);
  try {
    const heard: string[] = [];
    for (let i = 0; i < 4; i++) {
      const t = new Trivia(`${dir}/show.db`, FACTS); // каждый раз как после перезапуска
      const fact = t.pick("дом", "песня")!;
      t.told("дом", "песня", fact);
      heard.push(fact);
      await Bun.sleep(3);
    }
    expect([...heard].sort()).toEqual(["а", "б", "в", "г"]);
    const t = new Trivia(`${dir}/show.db`, FACTS);
    expect(t.pick("дом", "песня")).toBe(heard[0]!); // всё рассказано: самый давний
    expect(t.pick("дача", "песня", () => 0)).toBe("а"); // у другой комнаты своя память
    expect(t.pick("дом", "без фактов")).toBeNull();
    t.sweep(Date.now() + 91 * 24 * 3600_000); // срок вышел: сервер забывает и без перезапуска
    expect(t.pick("дом", "песня", () => 0)).toBe("а");
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("письмо в редакцию звучит в комнате один раз", () => {
  const dir = mkdtempSync(`${tmpdir()}/trivia-`);
  try {
    const t = new Trivia(`${dir}/show.db`, FACTS);
    expect(t.fresh("дом", "песня", null)).toBeNull();
    expect(t.fresh("дом", "песня", "Пишет Тамара")).toBe("Пишет Тамара");
    t.told("дом", "песня", "Пишет Тамара");
    expect(t.fresh("дом", "песня", "Пишет Тамара")).toBeNull();
    expect(t.fresh("дача", "песня", "Пишет Тамара")).toBe("Пишет Тамара");
    expect(["а", "б", "в", "г"]).toContain(t.pick("дом", "песня")!); // письмо за факт не считается
  } finally {
    rmSync(dir, { recursive: true });
  }
});
