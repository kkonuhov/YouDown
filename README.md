<p align="center">
  <img src="extension/icons/icon128.png" alt="YouDown" width="96">
</p>

<h1 align="center">YouDown</h1>

<p align="center">
  <strong>Скачивай видео с YouTube в один клик</strong>
  <br>
  Расширение для Chromium-браузеров + yt-dlp на Windows
  <br><br>
  <img src="https://img.shields.io/badge/Windows-0078D6?style=flat&logo=windows&logoColor=white" alt="Windows">
  <img src="https://img.shields.io/badge/Chrome-4285F4?style=flat&logo=google-chrome&logoColor=white" alt="Chrome">
  <img src="https://img.shields.io/badge/Yandex%20Browser-FC3F1D?style=flat&logo=yandex&logoColor=white" alt="Yandex">
  <img src="https://img.shields.io/badge/yt--dlp-333?style=flat&logo=youtube&logoColor=red" alt="yt-dlp">
</p>

---

## Возможности

- ⬇️ **Один клик** — нажал на иконку расширения → выбрал качество → скачал
- 🎚️ **Выбор качества** — от 360p до 4K, а также только аудио (MP3); последний выбор запоминается автоматически
- 📁 **Своя папка** — куда сохранять, решаешь сам
- 🔄 **Автообновление** — yt-dlp обновляется перед каждым скачиванием
- 🖼️ **Обложка и метаданные** — встраиваются в файл
- 🎵 **Аудиорежим** — скачивание только звука с конвертацией в MP3
- 📋 **Плейлисты по выбору** — по умолчанию скачивается только текущее видео; галочка «Скачать весь плейлист» включает закачку всего плейлиста
- 🎞️ **MP4 по желанию** — галочка «Сохранять в MP4» переключает на совместимый формат; выбор запоминается

## Как это работает

```
[YouTube] → [Расширение (popup)] → [ytdlp:// протокол] → [yt-dlp + ffmpeg] → [Готовое видео]
```

Расширение не встраивается в страницу YouTube и не ломает её. Просто окошко с выбором качества и кнопкой — всё остальное делает yt-dlp.

> **Плейлисты:** даже если в адресе есть `&list=...` (например, `youtube.com/watch?v=...&list=...`), по умолчанию скачивается **только текущее видео** (`--no-playlist`). Это защищает от случайной закачки десятков роликов, в том числе из автоподборок YouTube. Если плейлист действительно доступен, в окошке появится галочка с его названием: `Скачать весь плейлист "Название"` — поставь её, чтобы расширение передало `--yes-playlist`.

> **Формат файла:** по умолчанию расширение берёт лучшее доступное качество, поэтому видео часто получается в `.mkv`. Если нужен именно MP4, включи галочку «Сохранять в MP4» — файл будет открываться почти в любом плеере, а выбор запомнится. Качество при этом может быть чуть ниже. На режим «Только аудио (MP3)» галочка не влияет.

## Быстрый старт

```
winget install yt-dlp.yt-dlp
winget install ffmpeg
```

Подробная инструкция по установке — [INSTALL.md](INSTALL.md).

## Требования

- **Windows** 10 / 11
- **Chromium-браузер**: Yandex Browser, Google Chrome или любой другой
- **yt-dlp** + **ffmpeg** (устанавливаются через `winget`)

## Почему yt-dlp?

[youtube-dl](https://github.com/ytdl-org/youtube-dl) — классика, но [yt-dlp](https://github.com/yt-dlp/yt-dlp) — его форк, который обновляется в разы быстрее и поддерживает больше форматов. Он используется как движок: расширение только передаёт ему ссылку.

## Структура проекта

```
YouDown/
├── extension/             ← расширение браузера
│   ├── popup.html         ← окошко выбора качества
│   ├── popup.js           ← логика UI
│   ├── url-utils.js       ← валидация YouTube URL
│   ├── manifest.json      ← конфиг расширения
│   ├── tests/             ← unit-тесты
│   │   ├── shared-test-urls.js
│   │   ├── shared-test-urls.test.js
│   │   ├── url-validation.test.js
│   │   ├── popup.test.js
│   │   └── consistency.test.js
│   └── icons/
├── windows/               ← обработчик для Windows
│   ├── handler.ps1           ← запускает yt-dlp
│   ├── ytdlp-handler.bat
│   ├── register-protocol.bat ← регистрация протокола
│   └── check-install.bat     ← проверка установки
├── docs/                  ← документация и трекинг задач
├── package.json           ← тесты и скрипты
├── AGENTS.md              ← описание для агентов
├── CHANGELOG.md           ← история изменений
├── INSTALL.md             ← инструкция по установке
└── README.md              ← главное описание
```

## Лицензия

Проект распространяется без лицензии (unlicensed).
Вы можете использовать, модифицировать и распространять его как угодно — на свой страх и риск.
Никаких гарантий не предоставляется.
