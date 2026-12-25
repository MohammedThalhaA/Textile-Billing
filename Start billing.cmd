@echo off
rem Double-click this file to start the billing software. Close the window to stop it.
title Billing
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is missing. Please install it from https://nodejs.org and start this file again.
  pause
  exit /b 1
)
if not exist "node_modules\next" (
  echo Getting the software ready. This takes some minutes, once.
  call npm install
  if errorlevel 1 goto wrong
)
if not exist ".next\BUILD_ID" (
  call npm run build
  if errorlevel 1 goto wrong
)

echo.
echo The billing software opens in the browser: http://localhost:4310
echo Keep this window open while you work.
echo.
start "" /b cmd /c "ping -n 5 127.0.0.1 >nul & start http://localhost:4310"
call npm start

:wrong
echo.
echo It has stopped. The lines above say why.
pause