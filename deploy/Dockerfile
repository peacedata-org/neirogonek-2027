# Сборка из корня репозитория: docker build -f deploy/Dockerfile .
FROM oven/bun:1.5.0-debian AS build
WORKDIR /src/app
COPY app/package.json app/bun.lock ./
RUN bun install --frozen-lockfile
COPY app ./
RUN bun run build
# Весь сервер одним файлом, карта внутри: в журнале ошибок видны настоящие строки
RUN bun build --compile --minify --sourcemap=linked server/main.ts --outfile /neirogonek

FROM debian:trixie-slim
# ffmpeg и yt-dlp (через uv, ему нужен python3) работают с клипами по ссылкам от гостей
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg python3 ca-certificates tzdata \
  && rm -rf /var/lib/apt/lists/* && useradd -u 1000 -m bun
COPY --from=ghcr.io/astral-sh/uv:0.11 /uv /uvx /usr/local/bin/
COPY --from=build /neirogonek /usr/local/bin/neirogonek
# Тот же файл работает и как обычный Bun: он нужен yt-dlp для YouTube и sync.sh для копии базы
RUN printf '#!/bin/sh\nBUN_BE_BUN=1 exec /usr/local/bin/neirogonek "$@"\n' >/usr/local/bin/bun && chmod +x /usr/local/bin/bun
ENV TZ=Europe/Moscow SHOW_ROOT=/src/app SHOW_DATA=/data HOME=/cache SOUND_DIR=/cache/sound UV_CACHE_DIR=/cache/uv UV_PYTHON_PREFERENCE=only-system
WORKDIR /src/app
# version кладёт stage.sh, без неё образ тоже собирается
COPY app/facts.json app/letters.json app/version* ./
COPY app/web/art ./web/art
COPY app/web/cover ./web/cover
COPY app/web/guide ./web/guide
COPY app/web/hello/og.jpg app/web/hello/gift.jpg ./web/hello/
COPY tools/playlist/playlist.json tools/playlist/index.html tools/playlist/tags.json /src/tools/playlist/
COPY --from=build /src/app/dist ./dist
RUN mkdir -p /cache /data && chown bun:bun /cache /data
USER bun
# Проба: сервер обязан подняться и отдать страницу. Нет: образ не соберётся, и в эфире останется прежняя версия
RUN export SHOW_DATA=/tmp/try && mkdir $SHOW_DATA && timeout 30 sh -c 'neirogonek & \
  until bun -e "process.exit((await fetch(\"http://127.0.0.1:2028/tv\").catch(() => ({}))).ok ? 0 : 1)"; do kill -0 $! || exit 1; sleep 0.3; done' \
  && rm -r $SHOW_DATA
CMD ["neirogonek"]
