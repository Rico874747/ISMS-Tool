@echo off
rem LUEG aktualisieren: neuesten Stand von GitHub holen und neu starten. Daten bleiben erhalten.
chcp 65001 >nul
cd /d "%~dp0"
set REPO=https://github.com/Rico874747/ISMS-Tool.git
echo LUEG wird aktualisiert ...
where git >nul 2>nul
if errorlevel 1 (
  echo.
  echo Git wurde nicht gefunden. Bitte einmalig "Git for Windows" installieren: https://git-scm.com/download/win
  echo Danach dieses Skript erneut starten.
  pause
  exit /b 1
)
where docker >nul 2>nul
if errorlevel 1 (
  echo Docker wurde nicht gefunden. Bitte Docker Desktop starten.
  pause
  exit /b 1
)
if not exist .git (
  echo Ordner wird einmalig mit GitHub verbunden ...
  git init -q
  git remote add origin %REPO% 2>nul
  git fetch -q origin main
  if errorlevel 1 goto fehler
  git checkout -q -f -B main origin/main
  git branch -q -u origin/main main
) else (
  git pull -q --ff-only origin main
  if errorlevel 1 goto fehler
)
for /f "delims=" %%v in ('git log -1 --format^="%%h %%s"') do echo Version: %%v
call start-windows.bat
exit /b 0

:fehler
echo.
echo Aktualisieren fehlgeschlagen. Bei GitHub angemeldet? Wurden Dateien im Ordner von Hand geaendert?
echo Details siehe oben und docs\ANLEITUNG.md, Abschnitt "Aktualisieren".
pause
exit /b 1
