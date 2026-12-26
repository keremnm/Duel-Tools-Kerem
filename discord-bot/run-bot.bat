@echo off
REM Runs the KDT Discord bot locally for testing. Requires a .env file in
REM this same folder (discord-bot\) with DISCORD_BOT_TOKEN, DISCORD_GUILD_ID,
REM KDT_API_BASE, and KDT_ADMIN_TOKEN set — same values as the Railway
REM service's Variables tab, just in a local file instead (see .env.example).
REM This script and .env are for local testing only; Railway doesn't use
REM this file at all — it reads its own Variables tab directly.

cd /d "%~dp0"

if not exist ".env" (
  echo.
  echo [!] No .env file found in this folder.
  echo     Copy .env.example to .env and fill in the real values first.
  echo.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo Installing dependencies - first run only, this may take a minute...
  call npm install
  if errorlevel 1 (
    echo.
    echo [!] npm install failed - see the error above.
    pause
    exit /b 1
  )
)

echo Starting KDT Discord Bot...
echo (Ctrl+C to stop)
echo.
call npm start

pause
