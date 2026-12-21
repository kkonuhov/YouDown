@echo off
chcp 65001 >nul
REM ==========================================
REM YouDown — регистрация протокола ytdlp://
REM Запускай этот файл из папки, где лежит ytdlp-handler.bat
REM Запись идёт в HKCU — права администратора не нужны
REM ==========================================
setlocal DisableDelayedExpansion

set "HANDLER=%~dp0ytdlp-handler.bat"

if not exist "%HANDLER%" (
    echo [!] Файл ytdlp-handler.bat не найден рядом с этим скриптом:
    echo     %HANDLER%
    echo     Положи register-protocol.bat в ту же папку, что и обработчик.
    echo.
    pause
    exit /b 1
)

reg add "HKCU\Software\Classes\ytdlp" /ve /t REG_SZ /d "URL:YouDown Protocol" /f >nul
if errorlevel 1 goto :failed
reg add "HKCU\Software\Classes\ytdlp" /v "URL Protocol" /t REG_SZ /d "" /f >nul
if errorlevel 1 goto :failed
reg add "HKCU\Software\Classes\ytdlp\shell\open\command" /ve /t REG_SZ /d "\"%HANDLER%\" \"%%1\"" /f >nul
if errorlevel 1 goto :failed

echo [OK] Протокол ytdlp:// зарегистрирован для текущего пользователя:
echo     %HANDLER%
echo.
echo Если браузер открыт — перезапусти его.
echo.
pause
exit /b 0

:failed
echo [!] Не удалось записать в реестр.
echo     Попробуй запустить файл от имени администратора.
echo.
pause
exit /b 1
