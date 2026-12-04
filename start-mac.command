#!/bin/bash
cd "$(dirname "$0")"
echo "ISMS-Tool wird gestartet ..."
if ! command -v docker >/dev/null 2>&1; then
  echo "Docker wurde nicht gefunden. Bitte zuerst Docker Desktop oder Podman Desktop installieren und starten."
  echo "Anleitung: docs/ANLEITUNG.md"
  read -p "Enter zum Schliessen"
  exit 1
fi
[ -f .env ] || cp .env.example .env
if ! docker compose up -d --build; then
  echo "Start fehlgeschlagen. Laeuft Docker Desktop? Details siehe oben."
  read -p "Enter zum Schliessen"
  exit 1
fi
echo "Warte auf die Anwendung ..."
for i in $(seq 1 60); do
  curl -sf http://localhost:3000/api/health >/dev/null && break
  sleep 2
done
open http://localhost:3000
echo ""
echo "Das ISMS-Tool laeuft: http://localhost:3000"
echo "Anmeldung beim ersten Start: admin@example.ch / admin"
echo "Zum Beenden: stop-mac.command"
