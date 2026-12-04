#!/bin/bash
cd "$(dirname "$0")"
docker compose down
echo "ISMS-Tool gestoppt. Die Daten bleiben erhalten."
