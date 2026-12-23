# Голос Аркадия

`serve.py` держит [Libra-TTS](https://huggingface.co/Ekam/Libra-TTS) на видеокарте и озвучивает реплики многих гостей одновременно. Его запускает `app/start.sh`.

## Установка

Нужны видеокарта NVIDIA, `ffmpeg` и `uv`. Из корня проекта:

```bash
uv venv --python 3.12 cache/tts/lb
env -u http_proxy -u https_proxy -u all_proxy -u HTTP_PROXY -u HTTPS_PROXY -u ALL_PROXY \
  uv pip install --python cache/tts/lb/bin/python --torch-backend cu126 -r tools/voice/requirements.txt
```

Модель (около 1 ГБ) сама скачается при первом запуске в `cache/tts/hf`, в git она не попадает. Версии пакетов и модели закреплены. `tokenizers` новее 0.22 не ставить: с 0.23 модель не работает.

## Запуск

Отдельным сервисом в Docker, поднимается сам после перезагрузки: `docker compose -f deploy/home.yaml up -d --build`. Папка с моделью у обоих способов общая. Без Docker:

```bash
ARKADY_VOICE=znatok cache/tts/lb/bin/python tools/voice/serve.py
```

`ARKADY_VOICE` выбирает голос по умолчанию: `maestro`, `znatok`, `teatr`, `patriarch`, `rasskazchik`, `baron`, `diktor`. Они описаны в начале `serve.py`. Порт меняет `ARKADY_VOICE_PORT`, обычно 2031.

```bash
curl --noproxy '*' 127.0.0.1:2031/speak -d '{"text": "<sigh> Добрый вечер. Да, это я."}' -o arkady.mp3
curl --noproxy '*' 127.0.0.1:2031/health    # {"ready": true, "waiting": 0, "voice": "znatok"}
```

- `voice` и `style` можно не указывать. Манеры: `wry`, `documentary`, `dramatic`, `serious`, `calm`, `warm`, `cheerful`, `excited`, `sad`, `tender`, `whispering`, `frightened`.
- Ответ: mp3, 24 кГц, громкость около −16 LUFS.
- Ошибки: 400 плохой запрос, 413 текст длиннее 600 знаков, 503 модель ещё грузится или уже ждут 40 реплик, 500 не получилось озвучить.

`ARKADY_TEMPO` ускоряет речь без изменения высоты голоса, по умолчанию 1.2. Сайт читает ту же переменную: по ней он отличает новые записи от старых.

## Вздохи, смешки, паузы

Метка пишется прямо в тексте, там, где звук нужен: `<sigh> Я готовился целый день. <short pause> Вчера. <chuckle>`

- Для Аркадия: `<sigh>` вздох, `<chuckle>` смешок, `<laugh>` смех, `<tsk>` цоканье, `<breath>` вдох, `<exhales>` выдох, `<short pause>`, `<long pause>`.
- Ещё есть: `<giggle>`, `<snicker>`, `<gasp>`, `<heavy breath>`, `<phew>`, `<cough>`, `<sneeze>`, `<yawn>`, `<sob>`, `<cry>`, `<whimper>`, `<groan>`, `<shout>`.
- Незнакомые метки сервис выбрасывает, вслух их не читает. Хватает одной-двух на реплику.
- `<throat-clearing>` не использовать: в начале фразы голос читает её вслух по-английски. Проверено распознаванием, остальные метки для Аркадия чистые.
- Паузу делает и точка: «Вчера. С обеда.»

## Лицензии

- Libra-TTS, код и модель: Apache 2.0, публичный сайт разрешён.
- Прежний Piper `ruslan` убран: его данные CC BY-NC-SA 4.0, только некоммерческое использование.
