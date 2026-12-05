#!/bin/bash
cd "$(dirname "$0")"
docker compose down
echo "LUEG gestoppt. Die Daten bleiben erhalten."
