# Голос Аркадия

`serve.py` держит на видеокарте [Qwen3-TTS](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-Base) и читает реплики голосом «Комика»: молодой весёлый радиодиджей. Голос придуман моделью по описанию, живого прототипа у него нет.

Каждую реплику модель читает несколько раз, сервис оставляет лучший дубль: похож на себя, не пищит и не басит, не тянет. Гостю два дубля, записи впрок до десяти, и слова сверяет распознавание. Потом из записи убираются вдохи, идёт радийная обработка (`RADIO` в `sound.py`) и громкость −16 LUFS.

## Запуск

Нужны видеокарта NVIDIA (3,5 ГБ памяти), Docker и nvidia-container-toolkit. Поднимается сам после перезагрузки: `docker compose -f deploy/home.yaml up -d --build voice`. Первая сборка идёт минут десять: движок [qwentts.cpp](https://github.com/ServeurpersoCom/qwentts.cpp) собирается под карту, поколение задаёт `ARCH` в `Dockerfile`.

Папка `cache/tts/komik`, в git её нет:

- `qwen-talker-1.7b-base-Q8_0.gguf` и `qwen-tokenizer-12hz-Q8_0.gguf`: [модель для движка](https://huggingface.co/Serveurperso/Qwen3-TTS-GGUF);
- `voxceleb_resnet34_LM.onnx`: [узнаёт диктора](https://huggingface.co/Wespeaker/wespeaker-voxceleb-resnet34-LM);
- `arkady.spk`, `arkady.rvq`, `arkady.txt`: тембр, образец подачи и его слова; `arkady.npy`: средний отпечаток голоса, с ним сверяются дубли. Копия в `data/docs/voices-2026-12-26/golos`.

```bash
curl --noproxy '*' 127.0.0.1:2033/speak -d '{"text": "Добрый вечер! Да, это я."}' -o arkady.mp3
curl --noproxy '*' 127.0.0.1:2033/health    # {"ready": true, "waiting": 0, "voice": "komik"}
```

- `"careful": true`: запись впрок. Уступает живым гостям, в журнал пишет, что услышало распознавание.
- Ответ: mp3, 24 кГц, 64 кбит/с, около −16 LUFS.
- Ошибки: 400 плохой запрос, 413 текст длиннее 600 знаков, 503 голос ещё грузится или уже ждут 40 реплик, 500 не получилось.
- `ARKADY_SEATS`: сколько дублей считается одновременно, по умолчанию 2. Больше мест, больше видеопамяти.

Меток вздохов и смеха этот голос не знает, настроение даёт сам текст: восклицания и короткие фразы. Чтение названий подсказывает `app/server/spoken.ts`. Сменили голос или обработку: меняем метку `NAME` в `app/server/voice.ts`, иначе сайт возьмёт старые записи.

## Лицензии

Qwen3-TTS: Apache 2.0. qwentts.cpp: MIT. WeSpeaker VoxCeleb: CC BY 4.0. Публичный сайт разрешён.
