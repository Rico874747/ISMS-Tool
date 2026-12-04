@echo off
cd /d "%~dp0"
docker compose down
echo ISMS-Tool gestoppt. Die Daten bleiben erhalten.
pause
