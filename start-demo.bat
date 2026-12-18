@echo off
setlocal
cd /d "%~dp0"
set "PY="
where python >nul 2>nul && set "PY=python"
if "%PY%"=="" (
  where py >nul 2>nul && set "PY=py"
)
if "%PY%"=="" (
  echo [ERROR] Python 3 not found in PATH.
  echo Please install Python 3, then run: python demo_launcher.py
  pause
  exit /b 1
)
%PY% demo_launcher.py %*
if errorlevel 1 pause
endlocal
