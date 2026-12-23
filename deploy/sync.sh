#!/bin/sh
# Домашний компьютер и сервер одной командой. У каждого файла один хозяин, поэтому затирать друг друга им нечем.
#   домой:     комнаты, память и настройки сервера, копией с датой в data/server
#   на сервер: песни эфира со словами, озвученные реплики, потом код, если он изменился
# ./deploy/sync.sh        всё
# ./deploy/sync.sh copy   только копия домой: эфир на сервере не прерывается
set -eu
cd "$(dirname "$0")/.."
far=neirogonek:/srv/neirogonek/data
near=$PWD/data

echo "1. Копия с сервера"
# Базу снимаем её же средствами: простой файл посреди записи мог бы оказаться битым
ssh neirogonek 'cd /srv/neirogonek/src/deploy && rm -f ../../data/copy.db && docker compose exec -T app bun -e "
  import { Database } from \"bun:sqlite\";
  new Database(\"/data/show.db\", { readonly: true }).run(\"VACUUM INTO \x27/data/copy.db\x27\");"'
mkdir -p "$near/server"
chmod 700 "$near/server"
last=$(ls -1d "$near"/server/20* 2>/dev/null | tail -1)
new=$near/server/$(date +%Y-%m-%d_%H-%M-%S)
# Незаконченная копия носит другое имя, за готовую её не примем. Что не изменилось, второй раз места не занимает
rm -rf "$near/server/part"
rsync -a ${last:+--link-dest="$last"} --exclude=/clips --exclude=/karaoke --exclude=/voice --exclude=/phrases \
  --exclude='/links/*/' --exclude='/show.db*' "$far/" "$near/server/part/"
mv "$near/server/part" "$new"
ls -1d "$near"/server/20* | head -n -30 | while read -r old; do rm -rf "$old"; done
echo "   $new, комнат: $(ls "$new/rooms" | wc -l)"
[ "${1:-}" = copy ] && exit

echo "2. Реплики Аркадия"
voice=http://127.0.0.1:2033
if curl -fs -m 3 --noproxy '*' "$voice/health" >/dev/null; then
  VOICE_URL=$voice bun app/server/record.ts || echo "   Озвучили не всё, остальное в следующий раз"
else
  echo "   Голос выключен, новые реплики не озвучены: docker compose -f deploy/home.yaml up -d"
fi

echo "3. Песни и реплики на сервер"
list=$(mktemp)
trap 'rm -f "$list"' EXIT
bun -e '
  const { loadSongs } = await import(`${process.cwd()}/app/server/songs.ts`);
  const { existsSync } = await import("node:fs");
  const files = (await loadSongs("data")).flatMap((s) => [`clips/${s.clip}.mp4`, `karaoke/${s.clip}.json`]);
  await Bun.write(process.argv[1], [...files, "loudness.json", "still.json", "keyframes.json"].filter((f) => existsSync(`data/${f}`)).join("\n"));
' "$list"
rsync -a --partial --stats --files-from="$list" "$near/" "$far/" | grep "files transferred"
[ -d "$near/phrases" ] && rsync -a --delete "$near/phrases/" "$far/phrases/"

echo "4. Код"
songs() { cat tools/playlist/playlist.json tools/playlist/index.html tools/playlist/tags.json | sha256sum; }
there=$(ssh neirogonek 'cd /srv/neirogonek/src/ && cat tools/playlist/playlist.json tools/playlist/index.html tools/playlist/tags.json | sha256sum')
if [ -n "$(git tag --points-at HEAD 'v*')" ] && [ "$(songs)" = "$there" ]; then
  echo "   На сервере уже последняя версия, не перезапускаю"
else
  ./deploy/push.sh
fi
