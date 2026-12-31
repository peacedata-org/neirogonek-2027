#!/bin/sh
# Домашний компьютер и сервер одной командой. После пуша в main запускается сам, см. deploy/on-push.sh.
# У каждого файла один хозяин, поэтому затирать друг друга им нечем:
#   домой:     комнаты, память и настройки сервера, копией с датой в data/server
#   на сервер: песни эфира со словами и обложками, озвученные реплики
#   туда и туда: код из origin/main, если он изменился
#   на зеркала: только клипы, если зеркала есть (deploy/mirror.sh)
# ./deploy/sync.sh        всё
# ./deploy/sync.sh copy   только копия домой: эфир нигде не прерывается
set -eu
cd "$(dirname "$0")/.."
far=neirogonek:/srv/neirogonek/data
near=$PWD/data
mkdir -p "$near/server"
chmod 700 "$near/server"
# Второй запуск ждёт первого
exec 9>"$near/server/.lock"
flock 9

echo "1. Копия с сервера"
# Базу снимаем её же средствами: простой файл посреди записи мог бы оказаться битым
# Приложение упало: снимаем разовым контейнером, иначе исправление не выложить
ssh neirogonek 'cd /srv/neirogonek/src/deploy && rm -f ../../data/copy.db
  save="import { Database } from \"bun:sqlite\"; new Database(\"/data/show.db\", { readonly: true }).run(\"VACUUM INTO \x27/data/copy.db\x27\")"
  docker compose exec -T app bun -e "$save" || docker compose run --rm --no-deps -T app bun -e "$save"'
last=$(ls -1d "$near"/server/20* 2>/dev/null | tail -1)
new=$near/server/$(date +%Y-%m-%d_%H-%M-%S)
# Незаконченная копия носит другое имя, за готовую её не примем. Что не изменилось, второй раз места не занимает
rm -rf "$near/server/part"
rsync -a ${last:+--link-dest="$last"} --exclude=/clips --exclude=/covers --exclude=/cards --exclude=/karaoke --exclude=/voice --exclude=/phrases --exclude=/assets --exclude=/geo \
  --exclude='/links/*/' --exclude='/show.db*' --exclude=/salt "$far/" "$near/server/part/"
mv "$near/server/part" "$new"
deploy/thin.sh "$near/server"
echo "   $new, комнат: $(ls "$new/rooms" | wc -l)"
[ "${1:-}" = copy ] && exit

stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
deploy/stage.sh "$stage"
export SHOW_DATA="$near"

echo "2. Песни на сервер"
STAGE=$stage bun -e '
  const { loadSongs } = await import(`${process.env.STAGE}/app/server/songs.ts`);
  const { existsSync } = await import("node:fs");
  const data = process.env.SHOW_DATA;
  const files = (await loadSongs(data)).flatMap((s) => [`clips/${s.clip}.mp4`, `karaoke/${s.clip}.json`, `covers/${s.clip}.jpg`, `cards/${s.clip}.jpg`]);
  // Ролик на телевизоре лендинга, собирает tools/teaser/make.py
  files.push("clips/teaser-2027.mp4");
  // Реклама между песнями
  const { AD } = await import(`${process.env.STAGE}/app/ad.ts`);
  files.push(`clips/${AD.clip}.mp4`);
  // Отрывки к «Кино наоборот», режет tools/kino/cut.py
  const { MOVIES } = await import(`${process.env.STAGE}/app/server/questions.ts`);
  const { sceneId } = await import(`${process.env.STAGE}/app/server/game.ts`);
  files.push(...MOVIES.map(([film]) => `clips/${sceneId(film)}.mp4`));
  // И ролики к рекламной паузе в «Что за кадром?»
  const { frame } = await import(`${process.env.STAGE}/app/server/frames.ts`);
  files.push(...frame.flatMap((q) => (q.film ? [`clips/${sceneId(q.film)}.mp4`] : [])));
  await Bun.write(`${process.env.STAGE}/files`, [...files, "loudness.json", "still.json", "keyframes.json"].filter((f) => existsSync(`${data}/${f}`)).join("\n"));
'
rsync -a --partial --stats --files-from="$stage/files" "$near/" "$far/" | grep "files transferred"
cp "$stage/files" "$near/server/files.new"
mv "$near/server/files.new" "$near/server/files" # по нему check.py сверяет копии
rm "$stage/files"

echo "3. Код на сервере"
songs() { cat playlist.json index.html tags.json | sha256sum; }
there=$(ssh neirogonek 'cd /srv/neirogonek/src/tools/playlist && cat playlist.json index.html tags.json | sha256sum')
if [ -n "$(git tag --points-at origin/main 'v*')" ] && [ "$(cd "$stage/tools/playlist" && songs)" = "$there" ]; then
  echo "   Уже последняя версия, не перезапускаю"
else
  deploy/push.sh
fi
# Слова песен и версии клипов приложение читает при запуске, а при прежнем коде контейнер не меняется: приехали новые, перезапускаем
fresh() { echo "up=\$(docker inspect -f '{{.State.StartedAt}}' $1) && [ -n \"\$(find '$2/karaoke' '$2/clips' -name '*.*' -newerct \"\$up\" -print -quit)\" ] && docker restart $1 >/dev/null && echo '   Новые слова или клипы, перезапустил'"; }
ssh neirogonek "$(fresh neirogonek-app-1 "${far#*:}")" || true
# Клипы эфира отдаёт сам Caddy: через приложение в наплыв гостей пульт отвечал бы до секунды дольше.
# Хранить клип месяц разрешает только Caddy и только если узнал и файл, и версию из адреса. У приложения сутки
clip=$(STAGE=$stage bun -e '
  const { version } = await import(`${process.env.STAGE}/app/server/files.ts`);
  const [file] = (await Bun.file(`${process.env.SHOW_DATA}/server/files`).text()).split("\n");
  console.log(`${file.slice(0, -4).replace("clips", "clip")}?v=${version(`${process.env.SHOW_DATA}/${file}`)}`);
')
bad=0
# У домена бывает и второй адрес, вход через второй сервер (docs/second.md). Проверяем Caddy главного: спрашиваем его в упор
at=$(ssh -G neirogonek 2>/dev/null | awk '$1 == "hostname" {print $2}')
case $at in *[!0-9.]* | "") only="" ;; *) only="--noproxy neirogonek.dorblustudio.ru --resolve neirogonek.dorblustudio.ru:443:$at" ;; esac
# shellcheck disable=SC2086
if curl -fsSI $only --retry 5 --retry-delay 2 --retry-all-errors "https://neirogonek.dorblustudio.ru/$clip" | grep -qi "^cache-control:.*max-age=2592000"; then
  echo "   Клипы отдаёт Caddy"
else
  bad=1
  echo "   ПЛОХО: клипы отдаёт приложение, а не Caddy. Смотри @clip в deploy/caddy/Caddyfile, проверка: curl -I https://neirogonek.dorblustudio.ru/$clip"
fi

echo "4. Код дома"
# Если образ не изменился, контейнер продолжает работать как был
docker build -q -f "$stage/deploy/Dockerfile" -t neirogonek-home-app "$stage" >/dev/null
docker compose -f deploy/home.yaml up -d --no-build app 2>&1 | tail -1
sh -c "$(fresh neirogonek-home-app-1 "$near")" || true
curl -fsS --retry 10 --retry-delay 2 --retry-all-errors --noproxy '*' -o /dev/null http://127.0.0.1:2028/tv && echo "   http://localhost:2028/tv"

flock -u 9
echo "5. Песни на зеркала"
# Зеркал обычно нет. Не доехало: гости берут эти песни с главного сервера, а выкладка идёт дальше
timeout 1800 deploy/mirror.sh sync || echo "   Не вышло, довезти: deploy/mirror.sh sync"

# Запас всего сайта на втором сервере, если он заведён (docs/second.md). Главному это не мешает: не вышло, идём дальше
if [ "$(ssh -G neirogonek-msk 2>/dev/null | awk '$1 == "hostname" {print $2}')" != neirogonek-msk ]; then
  echo "5а. Запас на втором сервере"
  { timeout -k 10 900 deploy/second.sh code && timeout -k 10 900 deploy/second.sh data; } 9>&- || echo "   Не вышло, довезти: deploy/second.sh code, потом data"
fi

# В самом конце: новых реплик может набраться на полчаса, выкладка их не ждёт
echo "6. Реплики Аркадия"
exec 8>"$near/server/.voice.lock"
flock -n 8 || { echo "   Уже озвучиваются, новые допишем в следующий раз"; exit $bad; }
docker compose -f deploy/home.yaml up -d voice stt 2>&1 | grep -iE "error|recreated" || true
voice=http://127.0.0.1:2033
if curl -fsS --retry 20 --retry-delay 3 --retry-all-errors --noproxy '*' "$voice/health" -o /dev/null 2>/dev/null; then
  VOICE_URL=$voice bun "$stage/app/server/record.ts" && whole=--delete || echo "   Озвучили не всё, остальное в следующий раз"
else
  echo "   Голос не отвечает, новые реплики не озвучены"
fi
# Старые записи убираем, только когда готовы все новые
[ ! -d "$near/phrases" ] || rsync -a ${whole:-} "$near/phrases/" "$far/phrases/"

echo "7. Сверка копий"
deploy/check.py "$near" || echo "   Есть файлы без целой копии, смотри выше"
exit $bad
