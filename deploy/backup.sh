#!/bin/sh
# Saves the database to deploy/backups and keeps two weeks of them. The backup service runs it with
# --if-due, which does nothing while the last backup is less than a day old.
set -eu
[ "${1-}" = --if-due ] && [ -n "$(find /backups -name '*.dump' -mmin -1440)" ] && exit 0
file=/backups/$(date +%Y-%m-%d_%H%M%S).dump
# A dump that fails, on a full disk for one, must not stay to fill it more.
trap 'rm -f "$file.part"' EXIT
pg_dump --format=custom --file="$file.part"
mv "$file.part" "$file"
# The last 14 stay whatever their age: a laptop left unused for weeks keeps its history. Only the
# daily run deletes: the save made before a restore must not take the old file being restored.
if [ "${1-}" = --if-due ]; then
  ls /backups/*.dump | head -n -14 | xargs -r -I{} find {} -mtime +14 -delete
fi
echo "Saved $file"
# Importing logs into days already compressed leaves empty files behind (3.3 GB here for 95 MB of
# data). This gives the space back.
{ vacuumdb --quiet --force-index-cleanup && reindexdb --quiet; } || echo "Could not tidy up" >&2
