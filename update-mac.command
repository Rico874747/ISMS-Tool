#!/bin/bash
# LUEG aktualisieren: neuesten Stand von GitHub holen und neu starten. Daten bleiben erhalten.
cd "$(dirname "$0")"
REPO="${LUEG_REPO:-https://github.com/Rico874747/ISMS-Tool.git}"
pause() { read -p "Enter zum Schliessen"; }
echo "LUEG wird aktualisiert ..."
if ! command -v git >/dev/null 2>&1 || ! git --version >/dev/null 2>&1; then
  echo "Git fehlt. macOS bietet jetzt die Installation an (Entwicklerwerkzeuge); danach dieses Skript erneut starten."
  xcode-select --install 2>/dev/null
  pause; exit 1
fi
if ! command -v docker >/dev/null 2>&1; then
  echo "Docker wurde nicht gefunden. Bitte Docker Desktop starten."; pause; exit 1
fi
if [ ! -d .git ]; then
  # Erstinstallation aus dem ZIP: Ordner einmalig mit GitHub verbinden (.env bleibt erhalten)
  echo "Ordner wird einmalig mit GitHub verbunden ..."
  git init -q && git remote add origin "$REPO" 2>/dev/null
  if ! git fetch -q origin main; then echo "Abruf fehlgeschlagen. Bei GitHub angemeldet? Siehe docs/ANLEITUNG.md, Abschnitt «Aktualisieren»."; pause; exit 1; fi
  git checkout -q -f -B main origin/main && git branch -q -u origin/main main
else
  BEFORE=$(git rev-parse --short HEAD)
  if ! git pull -q --ff-only origin main; then
    echo "Aktualisieren fehlgeschlagen. Bei GitHub angemeldet? Wurden Dateien im Ordner von Hand geaendert?"
    echo "Details siehe oben und docs/ANLEITUNG.md, Abschnitt «Aktualisieren»."; pause; exit 1
  fi
  [ "$BEFORE" = "$(git rev-parse --short HEAD)" ] && echo "Bereits auf dem neuesten Stand ($BEFORE)."
fi
chmod +x ./*.command 2>/dev/null
echo "Neue Version: $(git log -1 --format='%h %s')"
./start-mac.command
