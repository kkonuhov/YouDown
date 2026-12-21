/**
 * YouDown — Unit-тесты для popup.js
 *
 * Проверяет UI-логику: getActiveTab, setStatus, loadSettings, saveSettings,
 * handleDownload, init.
 *
 * Запуск:
 *   node --test 'extension/tests/*.test.js'
 *   npm test
 */

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert');

// ══════════════════════════════════════════════
// Моки chrome.* API, DOM, таймеров
// ══════════════════════════════════════════════

// Хранилище DOM-элементов (симулирует живую DOM)
const domElements = {};

// Spy-переменные для chrome API
let chromeTabsQueryResult = null;
let chromeStorageGetResult = null;
let chromeStorageSetArgs = null;
let scriptingResult = null;
let scriptingShouldThrow = false;
let scriptingLastArgs = null;

// Spy-переменные для таймеров
let setTimeoutCalls = [];
let clearTimeoutCalls = [];

// Mock-ссылка (создаётся через document.createElement('a'))
const createdLink = { href: '', style: {}, click() {}, remove() {} };

// Массив для отслеживания созданных option
const qualityOptions = [];
function resetQualityOptions() { qualityOptions.length = 0; }

/**
 * Сбрасывает все моки в исходное состояние.
 * Вызывается в beforeEach перед каждым тестом.
 */
function resetMocks() {
  // Очищаем массив созданных option
  resetQualityOptions();

  // DOM-элементы, которые использует popup.js
  domElements.status = { textContent: '', className: '' };
  domElements.outputDir = { value: '' };
  domElements.videoTitle = { textContent: '' };
  domElements.downloadBtn = { disabled: false, addEventListener() {} };
  domElements.quality = {
    value: 'bestvideo+bestaudio/best',
    get innerHTML() { return ''; },
    set innerHTML(val) { qualityOptions.length = 0; },
    appendChild(el) { qualityOptions.push(el); },
  };
  domElements.preferMp4 = { checked: false };
  domElements.playlist = { checked: false };
  domElements.playlistRow = { hidden: false };
  domElements.playlistLabel = { textContent: 'Скачать весь плейлист' };

  // Chrome tabs — по умолчанию валидная YouTube-вкладка
  chromeTabsQueryResult = [
    { id: 1, url: 'https://youtube.com/watch?v=test', title: 'Test Video - YouTube' },
  ];

  // Chrome storage — по умолчанию пусто
  chromeStorageGetResult = {};
  chromeStorageSetArgs = null;
  scriptingResult = [{ result: { name: '', source: '', hasInitialData: false } }];
  scriptingShouldThrow = false;
  scriptingLastArgs = null;

  // Таймеры
  setTimeoutCalls = [];
  clearTimeoutCalls = [];

  // Сброс ссылки
  createdLink.href = '';
  createdLink.style = {};

  // ── Устанавливаем глобальные моки ──

  global.chrome = {
    tabs: {
      query: async () => chromeTabsQueryResult,
    },
    storage: {
      local: {
        get: async () => chromeStorageGetResult,
        set: async (args) => { chromeStorageSetArgs = args; },
      },
    },
    scripting: {
      executeScript: async (args) => {
        scriptingLastArgs = args;
        if (scriptingShouldThrow) throw new Error('Script error');
        return scriptingResult;
      },
    },
  };

  global.document = {
    getElementById: (id) => domElements[id] || null,
    addEventListener: () => {},
    createElement: (tag) => {
      if (tag === 'option') return { value: '', textContent: '' };
      return createdLink;
    },
    body: { appendChild: () => {} },
  };

  global.clearTimeout = (id) => { clearTimeoutCalls.push(id); };
  global.setTimeout = (fn, ms) => {
    const entry = { fn, ms };
    setTimeoutCalls.push(entry);
    return setTimeoutCalls.length;
  };
}

// Подмешиваем isYouTubeUrl как глобальную функцию (как в браузере)
global.isYouTubeUrl = require('../url-utils').isYouTubeUrl;

// ══════════════════════════════════════════════
// Тесты
// ══════════════════════════════════════════════

describe('popup.js', () => {
  let popup;

  beforeEach(() => {
    resetMocks();
    // Сбрасываем кеш require — модуль перезагрузится с нулевым состоянием
    delete require.cache[require.resolve('../popup')];
    popup = require('../popup');
  });

  // ──────────────────────────────────────────────
  // setStatus
  // ──────────────────────────────────────────────

  describe('setStatus', () => {
    it('устанавливает textContent и className', () => {
      popup.setStatus('Готов', 'info');
      assert.strictEqual(domElements.status.textContent, 'Готов');
      assert.strictEqual(domElements.status.className, 'status info');
    });

    it('использует "info" по умолчанию', () => {
      popup.setStatus('Загружено');
      assert.strictEqual(domElements.status.className, 'status info');
    });

    it('не падает если элемент #status отсутствует', () => {
      delete domElements.status;
      popup.setStatus('тест', 'error'); // не должно бросить исключение
      assert.ok(true);
    });
  });

  // ──────────────────────────────────────────────
  // getActiveTab
  // ──────────────────────────────────────────────

  describe('getActiveTab', () => {
    it('возвращает активную вкладку', async () => {
      const tab = await popup.getActiveTab();
      assert.ok(tab);
      assert.strictEqual(tab.url, 'https://youtube.com/watch?v=test');
      assert.strictEqual(tab.title, 'Test Video - YouTube');
    });

    it('возвращает null если вкладок нет', async () => {
      chromeTabsQueryResult = [];
      const tab = await popup.getActiveTab();
      assert.strictEqual(tab, null);
    });

    it('возвращает null при ошибке API', async () => {
      global.chrome.tabs.query = async () => { throw new Error('API error'); };
      const tab = await popup.getActiveTab();
      assert.strictEqual(tab, null);
    });
  });

  // ──────────────────────────────────────────────
  // loadSettings
  // ──────────────────────────────────────────────

  describe('loadSettings', () => {
    it('загружает outputDir из storage', async () => {
      chromeStorageGetResult = { outputDir: '/my/path' };
      await popup.loadSettings();
      assert.strictEqual(domElements.outputDir.value, '/my/path');
    });

    it('использует DEFAULT_DIR если storage пуст', async () => {
      chromeStorageGetResult = {};
      await popup.loadSettings();
      assert.strictEqual(
        domElements.outputDir.value,
        '%USERPROFILE%\\Downloads\\YouDown',
      );
    });

    it('использует DEFAULT_DIR при ошибке storage', async () => {
      global.chrome.storage.local.get = async () => { throw new Error('Storage fail'); };
      await popup.loadSettings();
      assert.strictEqual(
        domElements.outputDir.value,
        '%USERPROFILE%\\Downloads\\YouDown',
      );
    });

    // ── Null-guard: #outputDir отсутствует ──

    it('не падает когда #outputDir отсутствует (storage.get успешен)', async () => {
      chromeStorageGetResult = { outputDir: '/stored/path' };
      delete domElements.outputDir;
      await popup.loadSettings(); // не должно бросить исключение
      assert.ok(true);
    });

    it('не падает когда #outputDir отсутствует (storage.get с ошибкой)', async () => {
      global.chrome.storage.local.get = async () => { throw new Error('fail'); };
      delete domElements.outputDir;
      await popup.loadSettings(); // не должно бросить исключение
      assert.ok(true);
    });

    it('вызывает storage.get даже когда #outputDir отсутствует', async () => {
      // Проверяем, что loadSettings всё равно делает запрос в storage,
      // даже если элемента нет в DOM. Меняем storage mock на spy.
      let storageGetCalled = false;
      global.chrome.storage.local.get = async () => {
        storageGetCalled = true;
        return { outputDir: '/stored/path' };
      };
      delete domElements.outputDir;
      await popup.loadSettings();
      assert.ok(storageGetCalled, 'storage.local.get должен быть вызван');
    });

    it('восстанавливает сохранённое качество из storage', async () => {
      chromeStorageGetResult = {
        quality: 'bestvideo[height<=720]+bestaudio/best[height<=720]',
      };
      await popup.loadSettings();
      assert.strictEqual(
        domElements.quality.value,
        'bestvideo[height<=720]+bestaudio/best[height<=720]',
      );
    });

    it('оставляет качество по умолчанию если в storage нет значения', async () => {
      chromeStorageGetResult = {};
      await popup.loadSettings();
      assert.strictEqual(domElements.quality.value, 'bestvideo+bestaudio/best');
    });

    it('игнорирует некорректное качество из storage', async () => {
      chromeStorageGetResult = { quality: 'bogus-format' };
      await popup.loadSettings();
      assert.strictEqual(domElements.quality.value, 'bestvideo+bestaudio/best');
    });

    it('не падает когда #quality отсутствует', async () => {
      chromeStorageGetResult = { quality: 'bestaudio/best' };
      delete domElements.quality;
      await popup.loadSettings(); // не должно бросить исключение
      assert.ok(true);
    });

    it('восстанавливает включённую настройку MP4 из storage', async () => {
      chromeStorageGetResult = { preferMp4: true };
      await popup.loadSettings();
      assert.strictEqual(domElements.preferMp4.checked, true);
    });

    it('по умолчанию MP4 выключен', async () => {
      chromeStorageGetResult = {};
      await popup.loadSettings();
      assert.strictEqual(domElements.preferMp4.checked, false);
    });

    it('не падает когда #preferMp4 отсутствует', async () => {
      chromeStorageGetResult = { preferMp4: true };
      delete domElements.preferMp4;
      await popup.loadSettings(); // не должно бросить исключение
      assert.ok(true);
    });
  });

  // ──────────────────────────────────────────────
  // saveSettings
  // ──────────────────────────────────────────────

  describe('saveSettings', () => {
    it('сохраняет outputDir в storage', async () => {
      domElements.outputDir.value = '/my/path';
      await popup.saveSettings();
      assert.deepStrictEqual(chromeStorageSetArgs, { outputDir: '/my/path' });
    });

    it('сохраняет обрезанное значение (trim)', async () => {
      domElements.outputDir.value = '  /my/path  ';
      await popup.saveSettings();
      assert.deepStrictEqual(chromeStorageSetArgs, { outputDir: '/my/path' });
    });

    it('не падает при ошибке storage.set', async () => {
      global.chrome.storage.local.set = async () => { throw new Error('fail'); };
      domElements.outputDir.value = '/path';
      await popup.saveSettings(); // не должно бросить исключение
      assert.ok(true);
    });

    // ── Null-guard: #outputDir отсутствует ──

    it('не падает когда #outputDir отсутствует в DOM', async () => {
      delete domElements.outputDir;
      await popup.saveSettings(); // не должно бросить исключение
      assert.ok(true);
    });

    it('не вызывает storage.set когда #outputDir отсутствует', async () => {
      chromeStorageSetArgs = 'MARKER'; // не null — чтобы отличить "не вызван" от null
      delete domElements.outputDir;
      await popup.saveSettings();
      assert.strictEqual(chromeStorageSetArgs, 'MARKER', 'storage.set не должен быть вызван');
    });

    it('сбрасывает customDir в "" когда #outputDir отсутствует', async () => {
      // init -> currentTabUrl установлен + outputDir.value = DEFAULT_DIR
      await popup.init();
      // Сохраняем кастомный путь
      domElements.outputDir.value = 'C:\\custom\\path';
      await popup.saveSettings();
      // Теперь customDir = 'C:\\custom\\path', storage.set вызван
      assert.deepStrictEqual(chromeStorageSetArgs, { outputDir: 'C:\\custom\\path' });

      // Удаляем outputDir из DOM и вызываем saveSettings снова
      delete domElements.outputDir;
      chromeStorageSetArgs = 'MARKER'; // сбрасываем spy
      await popup.saveSettings();
      // storage.set НЕ должен быть вызван
      assert.strictEqual(chromeStorageSetArgs, 'MARKER');

      // handleDownload должен использовать customDir || DEFAULT_DIR
      // customDir = '' (сброшен), значит dir = DEFAULT_DIR
      await popup.handleDownload();
      const url = new URL(createdLink.href);
      assert.strictEqual(
        url.searchParams.get('dir'),
        '%USERPROFILE%\\Downloads\\YouDown',
      );
    });
  });

  // ──────────────────────────────────────────────
  // saveQuality
  // ──────────────────────────────────────────────

  describe('saveQuality', () => {
    it('сохраняет выбранное качество в storage', async () => {
      domElements.quality.value = 'bestvideo[height<=1080]+bestaudio/best[height<=1080]';
      await popup.saveQuality();
      assert.deepStrictEqual(chromeStorageSetArgs, {
        quality: 'bestvideo[height<=1080]+bestaudio/best[height<=1080]',
      });
    });

    it('сохраняет качество по умолчанию', async () => {
      await popup.saveQuality();
      assert.deepStrictEqual(chromeStorageSetArgs, { quality: 'bestvideo+bestaudio/best' });
    });

    it('не сохраняет некорректное значение', async () => {
      domElements.quality.value = 'bogus-format';
      await popup.saveQuality();
      assert.strictEqual(chromeStorageSetArgs, null);
    });

    it('не падает когда #quality отсутствует', async () => {
      delete domElements.quality;
      await popup.saveQuality(); // не должно бросить исключение
      assert.strictEqual(chromeStorageSetArgs, null);
    });

    it('не падает при ошибке storage.set', async () => {
      global.chrome.storage.local.set = async () => { throw new Error('fail'); };
      await popup.saveQuality(); // не должно бросить исключение
      assert.ok(true);
    });
  });

  // ──────────────────────────────────────────────
  // savePreferMp4
  // ──────────────────────────────────────────────

  describe('savePreferMp4', () => {
    it('сохраняет включённую настройку', async () => {
      domElements.preferMp4.checked = true;
      await popup.savePreferMp4();
      assert.deepStrictEqual(chromeStorageSetArgs, { preferMp4: true });
    });

    it('сохраняет выключенную настройку', async () => {
      domElements.preferMp4.checked = false;
      await popup.savePreferMp4();
      assert.deepStrictEqual(chromeStorageSetArgs, { preferMp4: false });
    });

    it('не падает когда #preferMp4 отсутствует', async () => {
      delete domElements.preferMp4;
      await popup.savePreferMp4(); // не должно бросить исключение
      assert.strictEqual(chromeStorageSetArgs, null);
    });

    it('не падает при ошибке storage.set', async () => {
      global.chrome.storage.local.set = async () => { throw new Error('fail'); };
      await popup.savePreferMp4(); // не должно бросить исключение
      assert.ok(true);
    });
  });

  // ──────────────────────────────────────────────
  // isValidQuality
  // ──────────────────────────────────────────────

  describe('isValidQuality', () => {
    it('принимает известные форматы', () => {
      assert.strictEqual(popup.isValidQuality('bestaudio/best'), true);
      assert.strictEqual(popup.isValidQuality('bestvideo+bestaudio/best'), true);
    });

    it('отвергает неизвестные и пустые значения', () => {
      assert.strictEqual(popup.isValidQuality('bogus-format'), false);
      assert.strictEqual(popup.isValidQuality(''), false);
    });
  });

  // ──────────────────────────────────────────────
  // getPlaylistId / getPlaylistName
  // ──────────────────────────────────────────────

  describe('getPlaylistId', () => {
    it('возвращает ID плейлиста из URL видео', () => {
      assert.strictEqual(
        popup.getPlaylistId('https://youtube.com/watch?v=abc&list=PL123'),
        'PL123',
      );
    });

    it('возвращает "" если плейлиста нет', () => {
      assert.strictEqual(popup.getPlaylistId('https://youtube.com/watch?v=abc'), '');
      assert.strictEqual(popup.getPlaylistId('https://youtu.be/abc'), '');
    });

    it('возвращает "" для битого URL', () => {
      assert.strictEqual(popup.getPlaylistId('nope'), '');
    });
  });

  describe('getPlaylistName', () => {
    it('возвращает название из scripting.executeScript', async () => {
      scriptingResult = [{
        result: { name: 'Мой плейлист', source: 'ytInitialData', hasInitialData: true },
      }];
      assert.strictEqual(await popup.getPlaylistName(1, 'PL123'), 'Мой плейлист');
    });

    it('передаёт в страницу ID плейлиста и селекторы, работает в MAIN world', async () => {
      await popup.getPlaylistName(1, 'PL123');
      assert.strictEqual(scriptingLastArgs.target.tabId, 1);
      assert.strictEqual(scriptingLastArgs.world, 'MAIN');
      assert.strictEqual(scriptingLastArgs.args[0], 'PL123');
      assert.ok(Array.isArray(scriptingLastArgs.args[1]));
      assert.ok(scriptingLastArgs.args[1].length > 0);
    });

    it('возвращает "" при пустом результате', async () => {
      assert.strictEqual(await popup.getPlaylistName(1, 'PL123'), '');
    });

    it('возвращает "" при ошибке scripting', async () => {
      scriptingShouldThrow = true;
      assert.strictEqual(await popup.getPlaylistName(1, 'PL123'), '');
    });

    it('возвращает "" если scripting API недоступен', async () => {
      delete global.chrome.scripting;
      assert.strictEqual(await popup.getPlaylistName(1, 'PL123'), '');
    });
  });

  // ──────────────────────────────────────────────
  // populateQualityOptions
  // ──────────────────────────────────────────────

  describe('populateQualityOptions', () => {
    it('создаёт ровно 6 option-ов', () => {
      popup.populateQualityOptions();
      assert.strictEqual(qualityOptions.length, 6);
    });

    it('устанавливает корректный value и textContent для всех option', () => {
      popup.populateQualityOptions();
      const expected = [
        { value: 'bestvideo+bestaudio/best', label: '🎥 Наилучшее видео' },
        { value: 'bestvideo[height<=1080]+bestaudio/best[height<=1080]', label: '📺 1080p Full HD' },
        { value: 'bestvideo[height<=720]+bestaudio/best[height<=720]', label: '📺 720p HD' },
        { value: 'bestvideo[height<=480]+bestaudio/best[height<=480]', label: '📺 480p' },
        { value: 'bestvideo[height<=360]+bestaudio/best[height<=360]', label: '📺 360p' },
        { value: 'bestaudio/best', label: '🎵 Только аудио (MP3)' },
      ];
      expected.forEach((e, i) => {
        assert.strictEqual(qualityOptions[i].value, e.value);
        assert.strictEqual(qualityOptions[i].textContent, e.label);
      });
    });

    it('очищает select перед повторным заполнением', () => {
      popup.populateQualityOptions();
      assert.strictEqual(qualityOptions.length, 6);
      popup.populateQualityOptions();
      assert.strictEqual(qualityOptions.length, 6);
    });

    it('не падает если #quality отсутствует', () => {
      delete domElements.quality;
      popup.populateQualityOptions(); // не должно бросить исключение
      assert.ok(true);
    });

    it('init вызывает populateQualityOptions', async () => {
      await popup.init();
      assert.strictEqual(qualityOptions.length, 6);
    });
  });

  // ──────────────────────────────────────────────
  // handleDownload
  // ──────────────────────────────────────────────

  describe('handleDownload', () => {
    it('показывает ошибку если currentTabUrl пустой', async () => {
      // Перед вызовом handleDownload устанавливаем currentTabUrl в ''
      // Это делаем через init с невалидным сценарием, либо напрямую.
      // Проще: вызываем handleDownload когда URL не установлен.
      // По умолчанию currentTabUrl = '' после загрузки модуля.
      await popup.handleDownload();
      assert.strictEqual(
        domElements.status.textContent,
        'Нет URL видео. Обнови страницу и попробуй снова.',
      );
    });

    it('формирует корректный ytdlp:// URL и вызывает saveSettings', async () => {
      // Сначала init, чтобы установился currentTabUrl
      await popup.init();

      domElements.outputDir.value = 'C:\\Downloads\\YouDown';
      await popup.handleDownload();

      // Проверяем, что сохранили настройки
      assert.ok(chromeStorageSetArgs, 'saveSettings должен быть вызван');
      assert.deepStrictEqual(chromeStorageSetArgs, { outputDir: 'C:\\Downloads\\YouDown' });

      // Проверяем протокол URL
      const url = new URL(createdLink.href);
      assert.strictEqual(url.protocol, 'ytdlp:');
      assert.strictEqual(url.hostname, 'download');
      assert.ok(url.searchParams.has('url'));
      assert.strictEqual(url.searchParams.get('url'), 'https://youtube.com/watch?v=test');
      assert.strictEqual(url.searchParams.get('f'), 'bestvideo+bestaudio/best');
      assert.strictEqual(url.searchParams.get('dir'), 'C:\\Downloads\\YouDown');
    });

    it('по умолчанию НЕ передаёт pl — качается только текущее видео', async () => {
      await popup.init();
      await popup.handleDownload();

      const url = new URL(createdLink.href);
      assert.strictEqual(url.searchParams.has('pl'), false);
    });

    it('передаёт pl=1 если включено «Скачать весь плейлист»', async () => {
      chromeTabsQueryResult = [
        {
          id: 1,
          url: 'https://youtube.com/watch?v=test&list=PLabc123',
          title: 'Test Video - YouTube',
        },
      ];
      await popup.init();
      domElements.playlist.checked = true;
      await popup.handleDownload();

      const url = new URL(createdLink.href);
      assert.strictEqual(url.searchParams.get('pl'), '1');
    });

    it('не передаёт pl без &list=... даже если чекбокс включён', async () => {
      await popup.init();
      domElements.playlist.checked = true;
      await popup.handleDownload();

      const url = new URL(createdLink.href);
      assert.strictEqual(url.searchParams.has('pl'), false);
    });

    it('не падает когда #playlist отсутствует в DOM', async () => {
      await popup.init();
      delete domElements.playlist;
      await popup.handleDownload(); // не должно бросить исключение

      const url = new URL(createdLink.href);
      assert.strictEqual(url.searchParams.has('pl'), false);
    });

    it('по умолчанию не подставляет MP4-формат', async () => {
      await popup.init();
      await popup.handleDownload();
      assert.strictEqual(
        new URL(createdLink.href).searchParams.get('f'),
        'bestvideo+bestaudio/best',
      );
    });

    it('подставляет MP4-формат если настройка включена', async () => {
      chromeStorageGetResult = { preferMp4: true };
      await popup.init();
      await popup.handleDownload();
      assert.strictEqual(
        new URL(createdLink.href).searchParams.get('f'),
        popup.MP4_FORMATS['bestvideo+bestaudio/best'],
      );
    });

    it('не меняет формат «Только аудио» при включённом MP4', async () => {
      chromeStorageGetResult = { preferMp4: true };
      await popup.init();
      domElements.quality.value = 'bestaudio/best';
      await popup.handleDownload();
      assert.strictEqual(
        new URL(createdLink.href).searchParams.get('f'),
        'bestaudio/best',
      );
    });

    it('подсказывает проверить установку, если окно загрузки не открылось', async () => {
      await popup.init();
      await popup.handleDownload();
      assert.ok(domElements.status.textContent.includes('проверь установку'));
    });

    it('блокирует кнопку и устанавливает таймер разблокировки', async () => {
      await popup.init();
      await popup.handleDownload();

      // Кнопка должна быть заблокирована (таймер ещё не сработал)
      assert.strictEqual(domElements.downloadBtn.disabled, true);

      // Проверяем, что setTimeout был вызван с 3000ms
      assert.strictEqual(setTimeoutCalls.length, 1);
      assert.strictEqual(setTimeoutCalls[0].ms, 3000);

      // Вручную запускаем колбэк таймера
      setTimeoutCalls[0].fn();
      assert.strictEqual(domElements.downloadBtn.disabled, false);
    });

    it('очищает предыдущий таймер перед установкой нового', async () => {
      await popup.init();

      // Первый вызов — reenableTimer = null, clearTimeout(null) — без ошибок
      await popup.handleDownload();
      assert.strictEqual(clearTimeoutCalls.length, 1);
      assert.strictEqual(clearTimeoutCalls[0], null);

      // Второй вызов — очищает предыдущий таймер (id=1)
      await popup.handleDownload();
      assert.strictEqual(clearTimeoutCalls.length, 2);
      assert.strictEqual(clearTimeoutCalls[1], 1);
    });

    it('восстанавливает кнопку при ошибке создания ссылки', async () => {
      await popup.init();

      // Симулируем ошибку при click
      createdLink.click = () => { throw new Error('Click failed'); };
      await popup.handleDownload();

      // Кнопка должна быть разблокирована
      assert.strictEqual(domElements.downloadBtn.disabled, false);
      // Должно быть сообщение об ошибке
      assert.ok(domElements.status.textContent.includes('Click failed'));
    });

    it('использует DEFAULT_DIR если outputDir пуст', async () => {
      await popup.init();
      domElements.outputDir.value = '';
      await popup.handleDownload();

      const url = new URL(createdLink.href);
      assert.strictEqual(url.searchParams.get('dir'), '%USERPROFILE%\\Downloads\\YouDown');
    });

    // ── Null-guard: #outputDir отсутствует ──

    it('не падает когда #outputDir отсутствует в DOM', async () => {
      await popup.init();
      delete domElements.outputDir;
      await popup.handleDownload(); // не должно бросить исключение
      assert.ok(true);
    });

    it('использует DEFAULT_DIR когда #outputDir отсутствует и customDir пуст', async () => {
      await popup.init();
      delete domElements.outputDir;
      // После init customDir = '' (storage пуст)
      // saveSettings внутри handleDownload не сможет прочитать outputDir,
      // поэтому customDir останется ''
      // handleDownload использует customDir || DEFAULT_DIR = DEFAULT_DIR
      await popup.handleDownload();

      // Проверяем что dir в протоколе = DEFAULT_DIR
      const url = new URL(createdLink.href);
      assert.strictEqual(
        url.searchParams.get('dir'),
        '%USERPROFILE%\\Downloads\\YouDown',
      );
    });
  });

  // ──────────────────────────────────────────────
  // init
  // ──────────────────────────────────────────────

  describe('init', () => {
    it('показывает ошибку если вкладка не получена', async () => {
      chromeTabsQueryResult = [];
      await popup.init();

      assert.strictEqual(
        domElements.videoTitle.textContent,
        'Не удалось получить вкладку',
      );
      assert.strictEqual(domElements.downloadBtn.disabled, true);
      assert.strictEqual(domElements.status.className, 'status error');
    });

    it('показывает "Открой видео на YouTube" для не-YouTube URL', async () => {
      chromeTabsQueryResult = [
        { id: 1, url: 'https://example.com', title: 'Example' },
      ];
      await popup.init();

      assert.ok(domElements.videoTitle.textContent.includes('Открой видео на YouTube'));
      assert.strictEqual(domElements.downloadBtn.disabled, true);
    });

    it('разрешает кнопку и загружает настройки для YouTube URL', async () => {
      chromeStorageGetResult = { outputDir: '/custom/path' };
      await popup.init();

      assert.strictEqual(domElements.downloadBtn.disabled, false);
      assert.strictEqual(domElements.status.textContent, 'Готов к скачиванию');
      // Настройки загружены
      assert.strictEqual(domElements.outputDir.value, '/custom/path');
    });

    it('обрезает суффикс "- YouTube" из заголовка вкладки', async () => {
      chromeTabsQueryResult = [
        { id: 1, url: 'https://youtube.com/watch?v=test', title: 'Cool Clip - YouTube' },
      ];
      await popup.init();

      assert.strictEqual(domElements.videoTitle.textContent, 'Cool Clip');
    });

    it('использует "YouTube видео" если tab.title отсутствует', async () => {
      chromeTabsQueryResult = [
        { id: 1, url: 'https://youtube.com/watch?v=test' },
      ];
      await popup.init();

      assert.strictEqual(domElements.videoTitle.textContent, 'YouTube видео');
    });

    // ── Null-guard: #videoTitle / #downloadBtn отсутствуют ──

    it('показывает ошибку если #videoTitle отсутствует', async () => {
      delete domElements.videoTitle;
      await popup.init();

      assert.strictEqual(
        domElements.status.textContent,
        'Ошибка инициализации: элементы управления не найдены',
      );
      assert.strictEqual(domElements.status.className, 'status error');
      // populateQualityOptions не вызывался — option-ы не созданы
      assert.strictEqual(qualityOptions.length, 0);
    });

    it('показывает ошибку если #downloadBtn отсутствует', async () => {
      delete domElements.downloadBtn;
      await popup.init();

      assert.strictEqual(
        domElements.status.textContent,
        'Ошибка инициализации: элементы управления не найдены',
      );
      assert.strictEqual(domElements.status.className, 'status error');
      assert.strictEqual(qualityOptions.length, 0);
    });

    // ── Блок плейлиста ──

    it('показывает блок плейлиста и пишет его название в подпись чекбокса', async () => {
      chromeTabsQueryResult = [
        { id: 1, url: 'https://youtube.com/watch?v=test&list=PLabc', title: 'Test - YouTube' },
      ];
      scriptingResult = [{ result: { name: 'Мой плейлист', source: 'ytInitialData' } }];
      await popup.init();

      assert.strictEqual(domElements.playlistRow.hidden, false);
      assert.strictEqual(
        domElements.playlistLabel.textContent,
        'Скачать весь плейлист "Мой плейлист"',
      );
    });

    it('скрывает блок плейлиста если в URL нет &list=', async () => {
      await popup.init();
      assert.strictEqual(domElements.playlistRow.hidden, true);
    });

    it('сбрасывает чекбокс плейлиста при инициализации', async () => {
      domElements.playlist.checked = true;
      await popup.init();
      assert.strictEqual(domElements.playlist.checked, false);
    });

    it('оставляет подпись без названия если оно не прочитано', async () => {
      chromeTabsQueryResult = [
        { id: 1, url: 'https://youtube.com/watch?v=test&list=PLabc', title: 'Test - YouTube' },
      ];
      await popup.init();
      assert.strictEqual(domElements.playlistLabel.textContent, 'Скачать весь плейлист');
    });
  });
});
