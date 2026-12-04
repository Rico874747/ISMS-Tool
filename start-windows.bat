@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ISMS-Tool wird gestartet ...
where docker >nul 2>nul
if errorlevel 1 (
  echo.
  echo Docker wurde nicht gefunden. Bitte zuerst Docker Desktop oder Podman Desktop installieren und starten.
  echo Anleitung: docs\ANLEITUNG.md
  pause
  exit /b 1
)
if not exist .env copy .env.example .env >nul
docker compose up -d --build
if errorlevel 1 (
  echo.
  echo Start fehlgeschlagen. Laeuft Docker Desktop? Details siehe oben.
  pause
  exit /b 1
)
echo Warte auf die Anwendung ...
timeout /t 15 /nobreak >nul
start http://localhost:3000
echo.
echo Das ISMS-Tool laeuft: http://localhost:3000
echo Anmeldung beim ersten Start: admin@example.ch / admin
echo Zum Beenden: stop-windows.bat
pause
