@echo off
setlocal
title uitoolkit - uninstall
set "DEST=%APPDATA%\Adobe\CEP\extensions\com.uitoolkit.curves"
if exist "%APPDATA%\Adobe\CEP\extensions\com.nothi.toolkit.curves" rmdir /s /q "%APPDATA%\Adobe\CEP\extensions\com.nothi.toolkit.curves" 2>nul
tasklist /fi "imagename eq AfterFX.exe" 2>nul | find /i "AfterFX.exe" >nul
if not errorlevel 1 (echo After Effects is open: close it first, then run Uninstall again. & echo. & pause & exit /b 1)
if not exist "%DEST%" (echo uitoolkit is not installed here: nothing to remove. & echo. & pause & exit /b 0)
rmdir /s /q "%DEST%" 2>nul
if exist "%DEST%" (
  timeout /t 2 /nobreak >nul
  rmdir /s /q "%DEST%" 2>nul
)
if exist "%DEST%" (
  echo Some files are still in use. Close After Effects ^(and restart the computer if needed^), then run Uninstall again.
  echo Or delete this folder yourself: %DEST%
) else (
  echo uitoolkit removed.
  echo Your settings, presets and AI models stay in %APPDATA%\uitoolkit ^(delete that folder to remove them too^).
)
echo.
pause
