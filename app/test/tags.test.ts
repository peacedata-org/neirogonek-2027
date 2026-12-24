import { describe, expect, it } from "vite-plus/test";
import { Pulse } from "../server/pulse.ts";
import { Tags } from "../server/tags.ts";
import { keyOf, make, parse, REST, tidy, urlOf } from "../tags.ts";

describe("метки ссылок", () => {
  it("готовая ссылка в стандартном виде, русские слова латиницей", () => {
    const tag = make("hello", "Телеграм", "Предпраздничный пост");
    expect(urlOf("https://example.com", tag)).toBe(
      "https://example.com/?utm_source=telegram&utm_medium=social&utm_campaign=predprazdnichnyy_post",
    );
    expect(make("tv", "QR на бумаге", "")).toEqual({ page: "tv", source: "paper", medium: "qr", campaign: "" });
    expect(make("m", "ВК", "").source).toBe("vk");
    expect(make("pc", "Чат дома", "")).toMatchObject({ source: "chat_doma", medium: "link" });
    expect(parse(keyOf(tag))).toEqual(tag);
  });
  it("чужое чистит и укорачивает", () => {
    expect(tidy("<img src=x onerror=1>")).toBe("img_srcx_onerror1");
    expect(tidy("я".repeat(999))).toHaveLength(40);
    for (const x of ["", "hello", "hello||a", "нет|vk", "constructor|vk", "hello|<>|"]) expect(parse(x)).toBe(null);
    expect(parse(`tv|VK|${"a|".repeat(500)}`)).toMatchObject({ source: "vk", medium: "a", campaign: "a" });
  });
  it("предел чужих меток держится и после перезапуска, свои проходят всегда", () => {
    const p = new Pulse(() => 1e12);
    const make2 = () => new Tags(p, () => 1e12);
    let t = make2();
    for (let i = 0; i < 40; i++) p.tally(`tag:come:${t.admit(`hello|x${i}`)}`);
    expect(t.admit("hello|new")).toBe(REST);
    expect(t.admit("hello|x3")).toBe("hello|x3||");
    t = make2();
    expect(t.admit("hello|new")).toBe(REST);
    t.save(parse("hello|new")!, "");
    expect(t.admit("hello|new")).toBe("hello|new||");
    expect(t.report(0).others.find((x) => x.tag === REST)?.sum).toEqual([10, 0, 0, 0]);
  });
  it("сумма за срок, а линия по суткам не короче двух недель", () => {
    const DAY = 24 * 3600_000;
    let now = 1e12;
    const p = new Pulse(() => now);
    const t = new Tags(p, () => now);
    p.tally("tag:come:hello|vk||");
    now += 3 * DAY;
    p.tally("tag:come:hello|vk||");
    const from = t.report(now).starts[13]!;
    const day = t.report(from);
    expect([day.starts.length, day.others[0]!.sum[0], day.others[0]!.days.map((x) => x[0]).join("")]).toEqual([
      14,
      1,
      "00000000001001",
    ]);
    expect(t.report(from - 29 * DAY).starts).toHaveLength(30);
  });
  it("одна метка на вечер, первая, и только если по ней пришли до него", () => {
    let now = 1e12;
    const p = new Pulse(() => now);
    const count = (name: string) => p.read(2, 0, name).reduce((s, r) => s + r.sum, 0);
    p.step("дом", "open", "tv");
    p.step("дом", "on");
    p.tagged("дом", "a", now - 1000);
    p.tagged("дом", "b", now - 1000);
    p.step("дом", "pair");
    expect(["open", "on", "pair"].map((x) => count(`tag:${x}:a`))).toEqual([1, 1, 1]);
    expect(count("tag:open:b")).toBe(0);
    p.step("старый", "open", "tv");
    now += 3600_000;
    p.tagged("старый", "c", now);
    expect(count("tag:open:c")).toBe(0);
  });
});
