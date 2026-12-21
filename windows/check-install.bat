@echo off
chcp 65001 >nul
REM ==========================================
REM YouDown — проверка установки
REM Запусти этот файл и пришли вывод разработчику
REM ==========================================
setlocal DisableDelayedExpansion

echo Проверка установки YouDown
echo ==========================
echo.

echo [1] Регистрация протокола:
set "REGCMD="
for /f "usebackq tokens=2,* skip=1" %%A in (`reg query "HKCR\ytdlp\shell\open\command" /ve 2^>nul`) do set "REGCMD=%%B"
if not defined REGCMD (
    echo     НЕТ — запусти register-protocol.bat
) else (
    echo     %REGCMD%
    echo %REGCMD% | find /i "%~dp0ytdlp-handler.bat" >nul
    if errorlevel 1 (
        echo     [!] В реестре указан другой обработчик:
        echo         ожидается: %~dp0ytdlp-handler.bat
        echo     Запусти register-protocol.bat из этой папки.
    ) else (
        echo     OK — указывает на обработчик рядом с этим скриптом
    )
)
echo.

echo [2] Файлы рядом с этим скриптом:
for %%F in (ytdlp-handler.bat handler.ps1 find-yt-dlp.ps1 find-ffmpeg.ps1) do (
    if exist "%~dp0%%F" (
        echo     ЕСТЬ  %%F
    ) else (
        echo     НЕТ   %%F
    )
)
echo.

echo [3] yt-dlp:
where yt-dlp >nul 2>&1
if errorlevel 1 (
    echo     Не найден в PATH. Установи: winget install yt-dlp.yt-dlp
) else (
    where yt-dlp
)
echo.

echo [4] ffmpeg:
where ffmpeg >nul 2>&1
if errorlevel 1 (
    echo     Не найден в PATH. Установи: winget install ffmpeg
) else (
    where ffmpeg
)
echo.
pause
