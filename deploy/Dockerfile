# Сборка из корня репозитория: docker build -f deploy/Dockerfile .
FROM oven/bun:1.5.0-debian AS build
WORKDIR /src/app
COPY app/package.json app/bun.lock ./
RUN bun install --frozen-lockfile
COPY app ./
RUN bun run build

FROM oven/bun:1.5.0-debian
# ffmpeg, yt-dlp (через uv) и node нужны клипам по ссылкам от гостей
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg nodejs python3 ca-certificates tzdata \
  && rm -rf /var/lib/apt/lists/*
COPY --from=ghcr.io/astral-sh/uv:0.11 /uv /uvx /usr/local/bin/
ENV TZ=Europe/Moscow SHOW_DATA=/data HOME=/cache UV_CACHE_DIR=/cache/uv UV_PYTHON_PREFERENCE=only-system
WORKDIR /src/app
# version кладёт stage.sh, без неё образ тоже собирается
COPY app/package.json app/*.ts app/facts.json app/letters.json app/version* ./
COPY app/server ./server
COPY app/web/art ./web/art
COPY app/web/guide ./web/guide
COPY app/web/hello/og.jpg ./web/hello/og.jpg
COPY tools/playlist/playlist.json tools/playlist/index.html tools/playlist/tags.json /src/tools/playlist/
COPY --from=build /src/app/dist ./dist
RUN mkdir -p /cache /data && chown bun:bun /cache /data
USER bun
# Проба: сервер обязан подняться и отдать страницу. Нет: образ не соберётся, и в эфире останется прежняя версия
RUN export SHOW_DATA=/tmp/try && mkdir $SHOW_DATA && timeout 30 sh -c 'bun server/index.ts & \
  until bun -e "process.exit((await fetch(\"http://127.0.0.1:2028/tv\").catch(() => ({}))).ok ? 0 : 1)"; do kill -0 $! || exit 1; sleep 0.3; done' \
  && rm -r $SHOW_DATA
CMD ["bun", "server/index.ts"]
