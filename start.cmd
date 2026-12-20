@echo off
setlocal
cd /d "%~dp0"
set "HOST=127.0.0.1"
set "PORT=8787"
set "PYTHONUTF8=1"
if not exist ".venv\Scripts\python.exe" (
  where py.exe >nul 2>&1
  if errorlevel 1 (
    python -m venv .venv
  ) else (
    py -3 -m venv .venv
  )
  if errorlevel 1 goto fail
)
fc /b requirements.txt .venv\installed.txt >nul 2>&1
if errorlevel 1 (
  .venv\Scripts\python.exe -m pip install -r requirements.txt
  if errorlevel 1 goto fail
  copy /y requirements.txt .venv\installed.txt >nul
)
.venv\Scripts\python.exe -B start_local.py
if errorlevel 1 goto fail
exit /b 0
:fail
echo Could not start TeleGlass. Check Python 3.12, the internet connection and port 8787.
pause
exit /b 1
