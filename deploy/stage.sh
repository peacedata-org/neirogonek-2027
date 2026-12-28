#!/bin/sh
# Раскладывает в папку $1 то, что лежит в origin/main. Отбор песен берём из рабочей папки: его ведут отдельно.
set -eu
cd "$(dirname "$0")/.."
git fetch -q origin main
# Проверки серверу не нужны: без них правка одних проверок ничего не пересобирает и эфир не прерывает
git archive origin/main app deploy tools/voice ':!app/test' | tar -x -C "$1"
# Caddy отдаёт эти файлы и пока приложение перезапускается. Текст берём из той же версии, что и сервер.
STAGE=$1 bun -e '
  const { SEO } = await import(`${process.env.STAGE}/app/server/seo.ts`);
  for (const path of ["/sitemap.xml", "/robots.txt", "/llms.txt"])
    await Bun.write(`${process.env.STAGE}/deploy/caddy/seo${path}`, SEO[path].body);
'
# Последний коммит, который менял сам сайт: правка документов и проверок версию не меняет, и домашний эфир из-за неё не перезапускается
git log -1 --format="%h %cs" origin/main -- app deploy/Dockerfile ':!app/test' >"$1/app/version"
mkdir -p "$1/tools/playlist"
cp tools/playlist/playlist.json tools/playlist/index.html tools/playlist/tags.json "$1/tools/playlist/"
