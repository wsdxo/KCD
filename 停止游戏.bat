@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not found in PATH.
  pause
  exit /b 1
)
node "scripts\launch.mjs" --stop
if errorlevel 1 (
  echo.
  pause
)
