#!/bin/sh
# Saves the database to deploy/backups and keeps two weeks of them. The backup service runs it.
set -eu
file=/backups/$(date +%Y-%m-%d_%H%M%S).dump
# A dump that fails, on a full disk for one, must not stay to fill it more.
trap 'rm -f "$file.part"' EXIT
pg_dump --format=custom --file="$file.part"
mv "$file.part" "$file"
find /backups -name '*.dump' -mtime +14 -delete
echo "Saved $file"
