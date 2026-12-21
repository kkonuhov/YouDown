/**
 * YouDown — popup script
 * Получает URL текущей вкладки YouTube и отправляет в yt-dlp.
 */

const QUALITY_LABELS = {
  'bestvideo+bestaudio/best': '🎥 Наилучшее видео',
  'bestvideo[height<=1080]+bestaudio/best[height<=1080]': '📺 1080p Full HD',
  'bestvideo[height<=720]+bestaudio/best[height<=720]': '📺 720p HD',
  'bestvideo[height<=480]+bestaudio/best[height<=480]': '📺 480p',
  'bestvideo[height<=360]+bestaudio/best[height<=360]': '📺 360p',
  'bestaudio/best': '🎵 Только аудио (MP3)',
};

// MP4-совместимые варианты форматов (H.264 + AAC): работают в большинстве плееров,
// но качество может быть ниже, чем у VP9/AV1 из «Наилучшего видео»
const MP4_FORMATS = {
  'bestvideo+bestaudio/best': 'bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]',
  'bestvideo[height<=1080]+bestaudio/best[height<=1080]': 'bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[height<=1080][ext=mp4]',
  'bestvideo[height<=720]+bestaudio/best[height<=720]': 'bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/best[height<=720][ext=mp4]',
  'bestvideo[height<=480]+bestaudio/best[height<=480]': 'bestvideo[height<=480][ext=mp4]+bestaudio[ext=m4a]/best[height<=480][ext=mp4]',
  'bestvideo[height<=360]+bestaudio/best[height<=360]': 'bestvideo[height<=360][ext=mp4]+bestaudio[ext=m4a]/best[height<=360][ext=mp4]',
};

const DEFAULT_DIR = '%USERPROFILE%\\Downloads\\YouDown';

const $ = id => document.getElementById(id);

// Проверка, что значение quality — один из известных форматов (защита от мусора в storage)
function isValidQuality(value) {
  return Object.prototype.hasOwnProperty.call(QUALITY_LABELS, value);
}

// Селекторы названия плейлиста на странице YouTube (пробуем по порядку)
const PLAYLIST_NAME_SELECTORS = [
  'ytd-playlist-panel-renderer #playlist-name',
  '.title.ytd-playlist-panel-renderer',
  'ytd-playlist-header-renderer #text',
  'ytd-playlist-header-renderer yt-formatted-string',
  'ytmusic-detail-header-renderer .title',
  'ytd-playlist-sidebar-renderer #playlist-name',
  '#playlist-name',
];

// Плейлист доступен, если в URL видео есть параметр &list=...
function getPlaylistId(url) {
  try {
    return new URL(url).searchParams.get('list') || '';
  } catch (e) {
    return '';
  }
}

// Название плейлиста читаем со страницы (разрешение activeTab + scripting).
// Основной источник — данные YouTube ytInitialData: они есть даже если панель плейлиста свёрнута.
async function getPlaylistName(tabId, playlistId) {
  if (typeof chrome === 'undefined' || !chrome.scripting?.executeScript || !tabId) {
    console.warn('YouDown: chrome.scripting недоступен — нажми ↻ Перезагрузить на странице расширений');
    return '';
  }
  try {
    const injected = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: (listId, selectors) => {
        let name = '';
        let source = '';

        // 1) Внутренние данные страницы — самый надёжный источник
        const data = window.ytInitialData;
        if (data) {
          let visited = 0;
          const visit = (obj, depth) => {
            if (!obj || typeof obj !== 'object' || depth > 12 || visited > 20000 || name) return;
            visited++;
            const panel = obj.playlistPanelRenderer;
            if (panel && panel.title) {
              const title = panel.title;
              name = title.runs ? title.runs.map(r => r.text).join('') : (title.simpleText || '');
              if (name) source = 'ytInitialData';
            }
            for (const key of Object.keys(obj)) {
              const val = obj[key];
              if (val && typeof val === 'object') visit(val, depth + 1);
            }
          };
          visit(data, 0);
        }

        // 2) Разметка: обычный YouTube и YouTube Music
        if (!name) {
          for (const selector of selectors) {
            const el = document.querySelector(selector);
            const text = el && el.textContent && el.textContent.trim();
            if (text) { name = text; source = selector; break; }
          }
        }

        // 3) Чип под видео со ссылкой на этот плейлист
        if (!name && listId) {
          for (const link of document.querySelectorAll('a[href*="list="]')) {
            if (!(link.getAttribute('href') || '').includes('list=' + listId)) continue;
            const text = (link.textContent || '').trim();
            if (text && text.length <= 200 && !/^https?:/.test(text)) {
              name = text;
              source = 'chip';
              break;
            }
          }
        }
        return { name, source, hasInitialData: !!data };
      },
      args: [playlistId, PLAYLIST_NAME_SELECTORS],
    });
    const result = injected?.[0]?.result;
    if (!result?.name) {
      console.warn('YouDown: название плейлиста не найдено:', result);
    }
    return result?.name || '';
  } catch (e) {
    console.warn('YouDown: не удалось прочитать название плейлиста:', e);
    return '';
  }
}

let currentTabUrl = '';
let customDir = '';
let preferMp4 = false;
let reenableTimer = null;

// ──────────────────────────────────────────────
// Заполнить <select id="quality"> из QUALITY_LABELS
// ──────────────────────────────────────────────
function populateQualityOptions() {
  const select = $('quality');
  if (!select) return;
  select.innerHTML = '';
  for (const [value, label] of Object.entries(QUALITY_LABELS)) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    select.appendChild(option);
  }
}

// ──────────────────────────────────────────────
// Получить активную вкладку
// ──────────────────────────────────────────────
async function getActiveTab() {
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    return tabs?.[0] || null;
  } catch (e) {
    console.error('YouDown: tabs.query error:', e);
    return null;
  }
}

// ──────────────────────────────────────────────
// Статус
// ──────────────────────────────────────────────
function setStatus(text, type) {
  const el = $('status');
  if (el) {
    el.textContent = text;
    el.className = 'status ' + (type || 'info');
  }
}

// ──────────────────────────────────────────────
// Загрузить настройки
// ──────────────────────────────────────────────
async function loadSettings() {
  let result = {};
  try {
    result = await chrome.storage.local.get(['outputDir', 'quality', 'preferMp4']);
    customDir = result.outputDir || '';
    const el = $('outputDir');
    if (el) el.value = customDir || DEFAULT_DIR;
  } catch (e) {
    const el = $('outputDir');
    if (el) el.value = DEFAULT_DIR;
  }

  // Восстанавливаем последнее выбранное качество (если оно сохранено и корректно)
  const select = $('quality');
  if (select && result && isValidQuality(result.quality)) {
    select.value = result.quality;
  }

  // Настройка MP4 запоминается и не сбрасывается при следующем открытии
  preferMp4 = !!(result && result.preferMp4 === true);
  const mp4El = $('preferMp4');
  if (mp4El) mp4El.checked = preferMp4;
}

// ──────────────────────────────────────────────
// Сохранить настройку MP4
// ──────────────────────────────────────────────
async function savePreferMp4() {
  const mp4El = $('preferMp4');
  if (!mp4El) return;
  preferMp4 = mp4El.checked === true;
  try {
    await chrome.storage.local.set({ preferMp4 });
  } catch (e) {
    console.warn('YouDown: savePreferMp4 failed:', e);
  }
}

// ──────────────────────────────────────────────
// Сохранить выбранное качество
// ──────────────────────────────────────────────
async function saveQuality() {
  const select = $('quality');
  if (!select) return;
  const value = select.value;
  if (!isValidQuality(value)) return;
  try {
    await chrome.storage.local.set({ quality: value });
  } catch (e) {
    console.warn('YouDown: saveQuality failed:', e);
  }
}

// ──────────────────────────────────────────────
// Сохранить настройки
// ──────────────────────────────────────────────
async function saveSettings() {
  const el = $('outputDir');
  if (!el) { customDir = ''; return; }
  const val = el.value.trim();
  customDir = val;
  try {
    await chrome.storage.local.set({ outputDir: val });
  } catch (e) {
    console.warn('YouDown: saveSettings failed:', e);
  }
}

// ──────────────────────────────────────────────
// Инициализация
// ──────────────────────────────────────────────
async function init() {
  const titleEl = $('videoTitle');
  const btnEl = $('downloadBtn');

  // Если DOM-элементы отсутствуют — не продолжаем
  if (!titleEl || !btnEl) {
    setStatus('Ошибка инициализации: элементы управления не найдены', 'error');
    return;
  }

  populateQualityOptions();
  const tab = await getActiveTab();

  if (!tab) {
    titleEl.textContent = 'Не удалось получить вкладку';
    btnEl.disabled = true;
    setStatus('Попробуй перезагрузить расширение', 'error');
    return;
  }

  currentTabUrl = tab.url || '';

  // Проверяем YouTube
  if (!isYouTubeUrl(currentTabUrl)) {
    titleEl.textContent = '❌ Открой видео на YouTube';
    btnEl.disabled = true;
    setStatus('Расширение работает только на страницах YouTube', 'error');
    return;
  }

  // Показываем название видео
  const title = (tab.title || 'YouTube видео').replace(/\s*-\s*YouTube\s*$/, '');
  titleEl.textContent = title;

  // Блок плейлиста показываем только если он реально есть в URL
  const playlistId = getPlaylistId(currentTabUrl);
  const playlistCheckbox = $('playlist');
  if (playlistCheckbox) playlistCheckbox.checked = false; // не наследуем состояние прошлого окошка
  const playlistRow = $('playlistRow');
  const labelEl = $('playlistLabel');
  if (labelEl) labelEl.textContent = 'Скачать весь плейлист';
  if (playlistRow) playlistRow.hidden = !playlistId;
  if (playlistId) {
    const name = await getPlaylistName(tab.id, playlistId);
    if (labelEl && name) labelEl.textContent = `Скачать весь плейлист "${name}"`;
  }

  // Загружаем настройки
  await loadSettings();

  btnEl.disabled = false;
  setStatus('Готов к скачиванию', 'info');
}

// ──────────────────────────────────────────────
// Скачивание
// ──────────────────────────────────────────────
async function handleDownload() {
  if (!currentTabUrl) {
    setStatus('Нет URL видео. Обнови страницу и попробуй снова.', 'error');
    return;
  }

  // Очищаем предыдущий таймер разблокировки кнопки
  clearTimeout(reenableTimer);

  const selectedFormat = $('quality').value;
  const qualityLabel = QUALITY_LABELS[selectedFormat] || selectedFormat;
  const format = (preferMp4 && MP4_FORMATS[selectedFormat])
    ? MP4_FORMATS[selectedFormat]
    : selectedFormat;

  // Сохраняем папку перед отправкой
  await saveSettings();

  // Формируем URL протокола
  const params = new URLSearchParams({ url: currentTabUrl, f: format });
  const dir = customDir || DEFAULT_DIR;
  params.append('dir', dir);

  // По умолчанию качаем только текущее видео, даже если в URL есть &list=...
  // Галочка «Скачать весь плейлист» явно включает закачку всего плейлиста
  if ($('playlist')?.checked === true && getPlaylistId(currentTabUrl)) {
    params.append('pl', '1');
  }

  const protocolUrl = `ytdlp://download?${params.toString()}`;

  setStatus(`⏳ Отправляю запрос: ${qualityLabel}${format !== selectedFormat ? ' в MP4' : ''}...`, 'info');
  $('downloadBtn').disabled = true;

  // Отправляем через скрытую ссылку (работает с custom protocol)
  try {
    const link = document.createElement('a');
    link.href = protocolUrl;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();

    setStatus(`✅ Запрос отправлен! Видео в: ${dir}. Если окно загрузки не открылось — проверь установку`, 'success');

    reenableTimer = setTimeout(() => {
      $('downloadBtn').disabled = false;
    }, 3000);
  } catch (e) {
    setStatus(`❌ Ошибка: ${e.message}`, 'error');
    $('downloadBtn').disabled = false;
  }
}

// ──────────────────────────────────────────────
// События — привязываем только после загрузки DOM
// ──────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  const btnEl = $('downloadBtn');
  const dirEl = $('outputDir');
  const qualityEl = $('quality');
  const mp4El = $('preferMp4');
  if (btnEl) btnEl.addEventListener('click', handleDownload);
  if (dirEl) dirEl.addEventListener('change', saveSettings);
  if (qualityEl) qualityEl.addEventListener('change', saveQuality);
  if (mp4El) mp4El.addEventListener('change', savePreferMp4);
  init();
});

// CommonJS-экспорт для тестирования в Node.js
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    populateQualityOptions, getActiveTab, setStatus, loadSettings, saveSettings, saveQuality,
    savePreferMp4, isValidQuality, MP4_FORMATS, getPlaylistId, getPlaylistName, init, handleDownload,
  };
}
