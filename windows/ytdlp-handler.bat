@echo off
chcp 65001 >nul
REM ==========================================
REM YouDown — обработчик yt-dlp для Windows
REM Вызывается браузером через протокол ytdlp://
REM ==========================================
REM Этот .bat кладёт URL в переменную окружения
REM и передаёт работу handler.ps1. Так мы избегаем
REM проблем с & и другими спецсимволами в ссылке.
REM ==========================================
REM Отложенное раскрытие переменных ОБЯЗАТЕЛЬНО выключить:
REM иначе cmd вырезает ! из путей (например z:\!install\YouDown)
REM и -File не находит handler.ps1. Это перекрывает глобальную настройку реестра.
setlocal DisableDelayedExpansion

REM Сначала сохраняем URL в переменную (кавычки защищают спецсимволы)
set "YOUTUBE_URL=%~1"

REM Для отладки: раскомментируй следующую строку, чтобы видеть сырой URL в логе
REM echo %DATE% %TIME% - %YOUTUBE_URL% >> "%TEMP%\youdown-debug.log"

REM Проверяем, что URL пришёл
if not defined YOUTUBE_URL (
    echo YouDown: браузер не передал ссылку.
    echo.
    echo Убедись, что протокол ytdlp:// зарегистрирован.
    echo Запусти register-protocol.bat, чтобы исправить.
    echo.
    pause
    exit /b 1
)

REM Запускаем обработчик PowerShell
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0handler.ps1"

REM Если PowerShell завершился с ошибкой — задерживаем окно, чтобы её увидеть
if errorlevel 1 (
    echo.
    echo YouDown завершился с ошибкой (код: %ERRORLEVEL%^).
    pause
)
