#!/bin/sh
# Раскладывает в папку $1 то, что лежит в origin/main. Отбор песен берём из рабочей папки: его ведут отдельно.
set -eu
cd "$(dirname "$0")/.."
git fetch -q origin main
git archive origin/main app deploy tools/voice | tar -x -C "$1"
mkdir -p "$1/tools/playlist"
cp tools/playlist/playlist.json tools/playlist/index.html tools/playlist/tags.json "$1/tools/playlist/"
