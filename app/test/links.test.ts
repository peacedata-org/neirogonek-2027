import { describe, expect, test } from "vite-plus/test";
import { explain, type Kind, SAY } from "../server/errors.ts";
import { check, cleanLink, readLink } from "../server/links.ts";
import { sound } from "../server/rate.ts";
import { clipFrom, linkIn } from "../sites.ts";

const ID = "9a7881df5ce273173b49fdeedbf16e1f";

describe("разбор ссылок", () => {
  test.each([
    ["https://vkvideo.ru/video-77521_162222515", "https://vkvideo.ru/video-77521_162222515"],
    ["vk.com/video-77521_162222515?list=ln-abc&t=10s", "https://vkvideo.ru/video-77521_162222515"],
    ["https://vk.com/clip-77521_162222515", "https://vkvideo.ru/video-77521_162222515"],
    ["https://m.vk.ru/video205387401_165548505", "https://vkvideo.ru/video205387401_165548505"],
    ["https://vk.com/clips-74006511?z=clip-74006511_456247211", "https://vkvideo.ru/video-74006511_456247211"],
    ["https://vk.com/wall-1_2?z=video-77521_162222515%2Fclub77521", "https://vkvideo.ru/video-77521_162222515"],
    ["https://vkvideo.ru/playlist/-2207_-2/video-220754053_456243260", "https://vkvideo.ru/video-220754053_456243260"],
    ["https://vk.com/video_ext.php?oid=-77521&id=162222515&hd=2", "https://vkvideo.ru/video-77521_162222515"],
    [`https://rutube.ru/video/${ID}/?r=wd&t=30`, `https://rutube.ru/video/${ID}/`],
    [`rutube.ru/shorts/${ID}`, `https://rutube.ru/video/${ID}/`],
    [`https://rutube.ru/video/private/${ID}/?p=aB-1&r=wd`, `https://rutube.ru/video/private/${ID}/?p=aB-1`],
    [`https://rutube.ru/play/embed/${ID}`, `https://rutube.ru/play/embed/${ID}`],
    ["https://ok.ru/video/10700502075916?fromTime=3", "https://ok.ru/videoembed/10700502075916"],
    ["https://m.ok.ru/video/10700502075916", "https://ok.ru/videoembed/10700502075916"],
    ["https://youtu.be/jNQXAC9IVRw?si=x", "https://www.youtube.com/watch?v=jNQXAC9IVRw"],
    ["https://m.youtube.com/watch?v=jNQXAC9IVRw&list=PL1", "https://www.youtube.com/watch?v=jNQXAC9IVRw"],
    ["https://youtube.com/shorts/jNQXAC9IVRw", "https://www.youtube.com/watch?v=jNQXAC9IVRw"],
    [`Смотри, что нашлось https://rutube.ru/video/${ID}/`, `https://rutube.ru/video/${ID}/`],
  ])("%s", (raw, link) => expect(cleanLink(raw)).toBe(link));

  test("ссылка внутри текста из кнопки «Поделиться»", () => {
    const link = "https://www.youtube.com/watch?v=jNQXAC9IVRw";
    for (const text of [
      "Кошка (https://youtu.be/jNQXAC9IVRw)",
      "Кошка: https://youtu.be/jNQXAC9IVRw.",
      "Наш канал https://t.me/cats, а вот ролик\nhttps://youtu.be/jNQXAC9IVRw?si=x",
      "Смотри youtube.com/watch?v=jNQXAC9IVRw",
      `${"Длинное описание. ".repeat(60)}https://youtu.be/jNQXAC9IVRw`,
    ])
      expect(cleanLink(text)).toBe(link);
    expect(readLink(`${link}&x=${"x".repeat(500)}`)).toEqual({ why: "link" });
  });
  test("подпись до названия", () => {
    const names = ["https://m.youtube.com/watch", "rutube.ru/video/1", "https://vk.cc/a", "https://ok.ru/video/1"];
    expect(names.map((x) => clipFrom(linkIn(x)!.site!))).toEqual([
      "Клип с YouTube",
      "Клип с Rutube",
      "Клип из VK Видео",
      "Клип из OK",
    ]);
  });

  test.each<[string, Kind]>([
    ["https://vk.com/video/@club77521", "list"],
    ["https://vkvideo.ru/playlist/-220754053_-2", "list"],
    ["https://vk.com/videos-77521", "list"],
    ["https://rutube.ru/channel/23704195/", "list"],
    ["https://rutube.ru/plst/12345/", "list"],
    ["https://www.youtube.com/playlist?list=PL1", "list"],
    ["https://www.youtube.com/@channel", "list"],
    ["https://ok.ru/video/c1234", "list"],
    ["https://vk.cc/abc123", "short"],
    ["https://evil.com/video-1_2", "link"],
    ["https://vk.com:8080/video-1_2", "link"],
    ["привет", "link"],
  ])("не ролик: %s", (raw, why) => expect(readLink(raw)).toEqual({ why }));
});

describe("ошибки гостю", () => {
  // Первые пять строк это настоящий вывод yt-dlp 2026.12.12, остальные из его исходников
  test.each<[string, Kind]>([
    [
      "ERROR: [youtube] jNQXAC9IVRw: Sign in to confirm you’re not a bot. This helps protect our community. Use --cookies-from-browser or --cookies for the authentication.",
      "bot",
    ],
    ["ERROR: [vk] This video has been deleted and is no longer available.", "gone"],
    ["ERROR: [Odnoklassniki] 1: Video has not been found", "gone"],
    [
      "ERROR: [rutube] 00000000000000000000000000000000: Unable to download video JSON: HTTP Error 404: Not Found (caused by <HTTPError 404: Not Found>)",
      "gone",
    ],
    [
      "ERROR: [vk] 162222515: Unable to extract player params; please report this issue on  https://github.com",
      "other",
    ],
    ["ERROR: [youtube] x: Private video. Sign in if you've been granted access to this video", "private"],
    ["ERROR: [youtube] x: Sign in to confirm your age. This video may be inappropriate for some users.", "age"],
    ["ERROR: [youtube] x: Join this channel to get access to members-only content", "private"],
    ["ERROR: [youtube] x: Video unavailable. The uploader has not made this video available in your country", "geo"],
    ["ERROR: [vk] 1_2: Video 1_2 is not available in your region.", "geo"],
    ["ERROR: [vk] 1_2: Access denied to video 1_2.", "private"],
    [
      "ERROR: [vk] 1_2: Video 1_2 is only available for registered users, use --username and --password options",
      "private",
    ],
    ["ERROR: [vk] 1_2: Video 1_2 has been removed from public access due to rightholder complaint.", "blocked"],
    ["ERROR: [youtube] Video unavailable. It was blocked due to the claimed content by SME.", "blocked"],
    [
      "ERROR: [youtube] x: Video unavailable. This video contains content from SME, who has blocked it on copyright grounds",
      "blocked",
    ],
    [
      "ERROR: [youtube] x: Video unavailable. This video contains content from SME, who has blocked it in your country on copyright grounds",
      "geo",
    ],
    ["ERROR: [youtube] x: This live event will begin in 2 days.", "live"],
    ["ERROR: [youtube] x: Video unavailable", "gone"],
    ["ERROR: [vk] 1_2: Unable to download webpage: The read operation timed out", "slow"],
    ["ERROR: [rutube] x: Unable to download JSON metadata: HTTP Error 503: Service Unavailable", "slow"],
    ["ERROR: [Odnoklassniki] 1: Requested format is not available", "format"],
  ])("%s", (output, kind) => expect(explain(output).kind).toBe(kind));

  test("предупреждения не путают причину", () => {
    expect(explain("WARNING: sign in for more formats\nERROR: [vk] 1: что-то новое").kind).toBe("other");
  });

  test("по сведениям о ролике", () => {
    const why = (found: Parameters<typeof check>[0]) => {
      try {
        check(found);
        return "";
      } catch (e) {
        return (e as Error).message;
      }
    };
    expect(why({ duration: 3 * 3600 - 1 })).toBe("");
    expect(why({ duration: 3 * 3600 + 1 })).toBe(SAY.long);
    expect(why({ is_live: true })).toBe(SAY.live);
    expect(why({ live_status: "is_upcoming" })).toBe(SAY.live);
    expect(why({ _type: "playlist" })).toBe(SAY.list);
  });
});

test("звук клипа гостя всегда 44,1 кГц: на 48 приставка Яндекс ТВ роняет плеер", () => {
  const aac = (sample_rate: string) => ({ codec_name: "aac", sample_rate });
  const pressed = ["-c:a", "aac", "-b:a", "128k", "-ar", "44100"];
  expect(sound(true, aac("44100"))).toEqual(["-c:a", "copy"]);
  for (const args of [
    sound(true, aac("48000")),
    sound(true, { codec_name: "opus", sample_rate: "44100" }),
    sound(true),
    sound(false, aac("44100")),
    sound(false, aac("48000")),
  ])
    expect(args).toEqual(pressed);
});
