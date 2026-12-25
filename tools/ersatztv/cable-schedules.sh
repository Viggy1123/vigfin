#!/usr/bin/env bash
# vigs-server: prime time at 8 PM and holiday marathons for the ErsatzTV channels.
# Needs Vigfin pulled first (the script lives in ~/docker/vigfin/tools/ersatztv). Safe to run again.
set -e
cd ~/docker/ersatztv
DB=$(sudo find config -maxdepth 3 -name ersatztv.sqlite3 | head -1); echo "Database: $DB"
[ -n "$DB" ] || { echo "ersatztv.sqlite3 not found"; exit 1; }
docker compose stop ersatztv
sudo cp "$DB" "$DB.bak-cable-$(date +%Y%m%d-%H%M)"
sudo python3 -I ~/docker/vigfin/tools/ersatztv/cable_schedules.py "$DB" || { docker compose start ersatztv; exit 1; }
docker compose start ersatztv
