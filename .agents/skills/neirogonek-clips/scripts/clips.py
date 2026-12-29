#!/usr/bin/env python3
"""Локальная подготовка партии. Отдельная новая папка для каждого запуска."""

import argparse
import collections
import json
import math
import re
import subprocess
import sys
from pathlib import Path


def require(test, message):
    if not test:
        raise ValueError(message)


def save(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def probe(path):
    raw = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-protocol_whitelist",
            "file",
            "-show_streams",
            "-show_format",
            "-of",
            "json",
            str(path),
        ]
    )
    p = json.loads(raw)

    def stream(kind):
        options = [
            s for s in p["streams"] if s["codec_type"] == kind and not s["disposition"]["attached_pic"]
        ]
        require(
            len(options) == 1, "Нужны одно видео и одна аудиодорожка. Выбери дорожки явно в отдельной копии."
        )
        return options[0]

    v, a = stream("video"), stream("audio")
    require(not any(s.get("rotation") for s in v.get("side_data_list", [])), "Сначала выправь поворот кадра")
    duration = float(p["format"]["duration"])
    require(duration > 1 and math.isfinite(duration), "Нет корректной длительности")
    return v, a, duration


def ff(path, *args):
    cmd = [
        "ffmpeg",
        "-nostdin",
        "-hide_banner",
        "-nostats",
        "-n",
        "-threads",
        "2",
        "-filter_threads",
        "2",
        "-protocol_whitelist",
        "file",
        "-i",
        str(path),
        *map(str, args),
    ]
    run = subprocess.run(cmd, capture_output=True, text=True)
    require(not run.returncode, "ffmpeg: " + run.stderr[-650:])
    return run.stderr


def samples(path, d, sheet):
    # Берём с небольшим запасом: tile может не заполниться на роликах с переменной частотой.
    rate = 14 / d
    vf = (
        f"fps={rate:.8f},cropdetect=limit=20:round=2:reset=1:skip=0,"
        "scale=384:240:force_original_aspect_ratio=decrease:reset_sar=1,"
        "pad=384:240:(ow-iw)/2:(oh-ih)/2:color=0x5C4861,tile=3x4:padding=2"
    )
    log = ff(path, "-an", "-vf", vf, "-frames:v", 1, "-q:v", 2, sheet)
    require(sheet.is_file(), "Лист кадров не получился")
    counts = collections.Counter(re.findall(r"crop=(\d+:\d+:\d+:\d+)", log))
    return dict(counts.most_common())


def levels(path):
    log = ff(
        path,
        "-vn",
        "-af",
        "aformat=channel_layouts=stereo,loudnorm=I=-16:LRA=11:TP=-2:print_format=json",
        "-f",
        "null",
        "-",
    )
    result = json.loads(log[log.rfind("{") : log.rfind("}") + 1])
    data = {
        k: float(result[k]) for k in ("input_i", "input_tp", "input_lra", "input_thresh", "target_offset")
    }
    require(all(math.isfinite(x) for x in data.values()), "Тишина или звук не измеряется")
    return data


def encode(src, target, job, info):
    v, a, d = probe(src)
    w, h = v["width"], v["height"]
    crop = job.get("crop", [w, h, 0, 0])
    require(
        type(crop) is list and len(crop) == 4 and all(type(n) is int and n >= 0 and n % 2 == 0 for n in crop),
        "crop: нужны четыре неотрицательных чётных числа [ширина, высота, x, y]",
    )
    cw, ch, x, y = crop
    require(cw >= 16 and ch >= 16 and x + cw <= w and y + ch <= h, "crop за пределами кадра")
    require(job.get("frame_checked") is True, "Посмотри source.jpg, задай crop и frame_checked: true")
    require(v.get("color_transfer") not in ("smpte2084", "arib-std-b67"), "Сначала переведи HDR в SDR")
    # Сохраняем исходную частоту до 30 fps. Для 50/60 и 59.94 берём каждый второй кадр.
    n, den = map(int, v["avg_frame_rate"].split("/"))
    require(den and n > 0, "Частота кадров неизвестна")
    fps = "" if n <= 30 * den else (f"fps={n}/{2 * den}," if 48 * den <= n <= 60 * den else "fps=30,")
    # Телевизор на Android 9 пересчитывает цвета не из BT.709 и не успевает: теряет до трети кадров. Пусто при кадре до
    # 720x480 он читает так же. Поэтому и цвета переводим, и пометку ставим. Не подписан источник: мелкий это BT.601
    matrix = {"bt709": "bt709", "bt2020nc": "bt2020"}.get(v.get("color_space", ""), "bt601")
    if v.get("color_space", "unknown") == "unknown" and (w > 720 or h > 480):
        matrix = "bt709"
    vf = (
        f"crop={cw}:{ch}:{x}:{y},"
        + fps
        + "scale=w='min(iw*sar,854)':h='min(ih,480)':force_original_aspect_ratio=decrease:"
        f"force_divisible_by=2:reset_sar=1:in_color_matrix={matrix}:out_color_matrix=bt709:out_range=tv,format=yuv420p,"
        "setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv"
    )
    m = levels(src)
    info["source_lufs"] = m["input_i"]
    af = (
        "aformat=channel_layouts=stereo,loudnorm=I=-16:LRA=11:TP=-2:linear=true:"
        "measured_I={input_i}:measured_TP={input_tp}:measured_LRA={input_lra}:"
        "measured_thresh={input_thresh}:offset={target_offset}"
    ).format(**m)
    ff(
        src,
        "-map",
        f"0:{v['index']}",
        "-map",
        f"0:{a['index']}",
        "-sn",
        "-dn",
        "-map_metadata",
        "-1",
        "-map_chapters",
        "-1",
        "-vf",
        vf,
        "-c:v",
        "libx264",
        "-threads:v",
        3,
        "-preset",
        "medium",
        "-crf",
        20,
        "-profile:v",
        "main",
        "-maxrate",
        "2300k",
        "-bufsize",
        "4600k",
        "-g",
        60,
        "-af",
        af,
        "-ar",
        44100,  # не 48000: на AAC 48 кГц приставка Яндекс ТВ роняет плеер
        "-ac",
        2,
        "-c:a",
        "aac",
        "-b:a",
        "160k",
        "-movie_timescale",
        1000,
        "-movflags",
        "+faststart",
        target,
    )
    video, audio, dur = probe(target)
    require(
        video["codec_name"] == "h264"
        and video["pix_fmt"] == "yuv420p"
        and audio["codec_name"] == "aac"
        and audio["profile"] == "LC"
        and int(audio["sample_rate"]) == 44100
        and video["width"] <= 854
        and video["height"] <= 480
        and video.get("sample_aspect_ratio") == "1:1"
        and all(video.get(k) == "bt709" for k in ("color_primaries", "color_transfer", "color_space")),
        "Не соблюдён профиль видео или звука",
    )
    require(
        abs(dur - d) < 0.2
        and abs(float(video["duration"]) - float(audio["duration"])) < 0.25
        and max(abs(float(s["start_time"])) for s in (video, audio)) <= 0.1,
        "Проверь сдвиг или длительность A/V",
    )
    m = levels(target)
    info.update(
        seconds=dur,
        output=[video["width"], video["height"]],
        lufs=m["input_i"],
        peak=m["input_tp"],
        gain=round(min(1, 10 ** ((-16 - m["input_i"]) / 20)), 3),
    )
    require(abs(m["input_i"] + 16) <= 1 and m["input_tp"] <= -0.5, "Проверь громкость или пики AAC")
    require(not ff(target, "-v", "error", "-xerror", "-f", "null", "-").strip(), "Ошибки при декодировании")
    return dur


def sidecars(src, job):
    options = {src.with_suffix(ext) for ext in (".json", ".srt", ".lrc", ".vtt", ".txt")}
    options |= {
        p
        for p in src.parent.iterdir()
        if p.name.startswith(src.stem + ".") and p.suffix.lower() in {".lrc", ".vtt", ".srt"}
    }
    if job.get("_library"):
        options.add(job["_library"] / "karaoke" / (job["id"] + ".json"))
    return sorted(set(p.resolve() for p in options if p.is_file()))


def cues(path, d):
    if path.suffix.lower() == ".json":
        return read(path)["lines"]
    raw = path.read_text(encoding="utf-8-sig")
    if path.suffix.lower() == ".lrc":
        require(not re.search(r"\[offset:\s*[+-]?[1-9]", raw, re.I), "Примени offset LRC вручную один раз")
        found = []
        for line in raw.splitlines():
            stamps = re.findall(r"\[(\d+):(\d+(?:[.:]\d+)?)\]", line)
            for m, s in stamps:
                found.append((60 * int(m) + float(s.replace(":", ".")), line.rsplit("]", 1)[1].strip()))
        found.sort()
        return [
            dict(start=t, end=min(t + 6, found[i + 1][0] if i + 1 < len(found) else d), text=x)
            for i, (t, x) in enumerate(found)
            if x
        ]
    require(path.suffix.lower() in (".srt", ".vtt"), "Для обычного текста нужна привязка по вокалу")

    def stamp(t):
        values = t.replace(",", ".").split(":")
        return sum(float(x) * 60**i for i, x in enumerate(reversed(values)))

    lines = []
    for part in re.split(r"\n\s*\n", raw.strip()):
        match = re.search(r"^([\d:,.]+)\s+-->\s+([\d:,.]+)[^\n]*\n(.+)", part, re.M | re.S)
        if match:
            a, b, t = match.groups()
            lines.append(dict(start=stamp(a), end=stamp(b), text=re.sub(r"<[^>]*>", "", t)))
        else:
            require("-->" not in part, "Нераспознанный интервал SRT/VTT")
    return lines


def subtitles(src, job, base, out, d, info):
    candidates = sidecars(src, job)
    info["sidecars"] = [str(p) for p in candidates]
    if job.get("instrumental") is True:
        require(not job.get("subs"), "Указаны и instrumental, и subs")
        info["words"] = "instrumental"
        return
    if job.get("subs"):
        path = (base / job["subs"]).resolve()
    else:
        require(len(candidates) == 1, "Нет слов или несколько вариантов: задай subs")
        path = candidates[0]
    offset = float(job.get("offset", 0))
    lines = []
    prev = 0
    for i, line in enumerate(cues(path, d), 1):
        a, b = (round(float(line[k]) + offset, 3) for k in ("start", "end"))
        t = " ".join(line["text"].split())
        require(prev <= a < b <= d and 0 < len(t) <= 45, f"Строка {i}: границы, пересечение или длина >45")
        lines.append(dict(start=a, end=b, text=t))
        prev = b
    require(lines, "Нет строк")
    save(
        out,
        dict(
            song=job["song"],
            video=job["id"],
            source="Локальные субтитры",
            status="check",
            note="Сверить по вокалу и экрану",
            lines=lines,
        ),
    )
    info["words"] = len(lines)
    info["check_seconds"] = [
        lines[i]["start"]
        for i in sorted({round((len(lines) - 1) * q) for q in (0.05, 0.2, 0.4, 0.6, 0.8, 0.95)})
    ]
    anchors = job.get("anchors", [])
    if anchors:
        delta = []
        thirds = [set(), set(), set()]
        for index, heard in anchors:
            require(type(index) is int and 1 <= index <= len(lines), "Нет такой строки для сверки")
            t = lines[index - 1]["start"]
            require(0 <= heard < d, "Метка за границей ролика")
            thirds[min(2, int(3 * t / d))].add(index)
            delta.append(round(t - heard, 3))
        info["timing_errors"] = delta
        require(max(map(abs, delta)) <= 0.45, "Отклонение от метки >0.45 c")
        info["anchors_by_third"] = [len(s) for s in thirds]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("scan", "build"))
    parser.add_argument("batch", type=Path)
    parser.add_argument("out", type=Path, help="новая папка, не data/clips и не data/karaoke")
    parser.add_argument(
        "--library", type=Path, help="Локальный каталог data: чтение karaoke и списка кандидатов lyrics"
    )
    args = parser.parse_args()
    lyrics = {}
    if args.library and (args.library / "lyrics.json").is_file():
        lyrics = read(args.library / "lyrics.json")
    base = args.batch.resolve().parent
    jobs = read(args.batch)
    require(isinstance(jobs, list) and jobs, "Нужен непустой список клипов")
    seen = set()
    for j in jobs:
        require(
            isinstance(j, dict)
            and set(j) <= set("id song file crop frame_checked offset anchors subs instrumental".split()),
            "Неизвестный параметр в описании клипа",
        )
        require(
            all(isinstance(j.get(k), str) and j[k].strip() for k in ("song", "id", "file")),
            "Обязательны id, song, file",
        )
        key = j["id"]
        require(
            re.fullmatch(r"[a-zA-Z0-9_-]{11}", key) and key not in seen, "ID не уникален или не 11 символов"
        )
        seen.add(key)
    root = args.out.resolve()
    root.mkdir(mode=0o700, parents=True, exist_ok=False)
    results = {}
    for job in jobs:
        key = job["id"]
        folder = root / key
        folder.mkdir()
        info = results[key] = {"song": job["song"], "state": "review"}
        if args.library:
            job["_library"] = args.library.resolve()
            info["lyric_candidates"] = len(lyrics.get(job["song"]) or [])
        try:
            src = (base / job["file"]).resolve(strict=True)
            require(src.is_file(), "Нет файла")
            v, _a, d = probe(src)
            info.update(
                size=[v["width"], v["height"]],
                seconds=d,
                sar=v.get("sample_aspect_ratio"),
                sidecars=[str(p) for p in sidecars(src, job)],
            )
            if args.action == "scan":
                info["crops"] = samples(src, d, folder / "source.jpg")
            else:
                target = folder / (key + ".mp4")
                d = encode(src, target, job, info)
                info["crops"] = samples(target, d, folder / "output.jpg")
                subtitles(src, job, base, folder / (key + ".json"), d, info)
        except (ValueError, TypeError, KeyError, AttributeError, OSError, subprocess.CalledProcessError) as e:
            info["state"] = "hold"
            info["error"] = str(e)
        save(root / "report.json", results)
        print(key, info["state"], info.get("error", ""), flush=True)
    return int(any(r["state"] == "hold" for r in results.values()))


if __name__ == "__main__":
    sys.exit(main())
