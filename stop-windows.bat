@echo off
cd /d "%~dp0"
docker compose down
echo LUEG gestoppt. Die Daten bleiben erhalten.
pause
