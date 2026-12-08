@echo off
setlocal
title uitoolkit installer
echo Installing uitoolkit...
tasklist /fi "imagename eq AfterFX.exe" 2>nul | find /i "AfterFX.exe" >nul
if not errorlevel 1 (echo After Effects is open: close it first, then run Install again. & echo. & pause & exit /b 1)
set "DEST=%APPDATA%\Adobe\CEP\extensions\com.uitoolkit.curves"
if exist "%APPDATA%\Adobe\CEP\extensions\com.nothi.toolkit.curves" rmdir /s /q "%APPDATA%\Adobe\CEP\extensions\com.nothi.toolkit.curves"
for %%v in (9 10 11 12 13) do reg add "HKCU\Software\Adobe\CSXS.%%v" /v PlayerDebugMode /t REG_SZ /d 1 /f >nul
if exist "%DEST%" rmdir /s /q "%DEST%"
if not exist "%APPDATA%\uitoolkit" mkdir "%APPDATA%\uitoolkit"
if exist "%APPDATA%\uitoolkit\settings.json" move /y "%APPDATA%\uitoolkit\settings.json" "%APPDATA%\uitoolkit\settings.backup.json" >nul
if exist "%APPDATA%\NothiLabs\settings-curves.json" move /y "%APPDATA%\NothiLabs\settings-curves.json" "%APPDATA%\uitoolkit\settings.backup.json" >nul
if exist "%APPDATA%\NothiLabs\settings-curves.backup.json" del /q "%APPDATA%\NothiLabs\settings-curves.backup.json"
rmdir "%APPDATA%\NothiLabs" 2>nul
xcopy "%~dp0com.uitoolkit.curves" "%DEST%\" /e /i /q /y >nul
if errorlevel 1 (echo. & echo Something went wrong. Did you extract the zip first? & pause & exit /b 1)
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-ChildItem -LiteralPath $env:APPDATA\Adobe\CEP\extensions\com.uitoolkit.curves -Recurse | Unblock-File" >nul 2>&1
echo.
echo Done. It starts clean with the default graphs.
echo Restart After Effects, then open Window ^> Extensions ^> uitoolkit
echo.
pause
