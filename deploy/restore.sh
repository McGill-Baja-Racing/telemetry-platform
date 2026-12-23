#!/bin/sh
# Puts a backup online: ./restore.sh backups/2026-12-21_030000.dump
# Nothing changes if it fails. The database it replaces stays as telemetry_replaced until the next
# restore.
set -eu
dump=$(realpath "$1")
cd "$(dirname "$0")"
in_db() { docker compose exec -T db "$@"; }
query() { in_db psql -U baja -v ON_ERROR_STOP=1 -q -o /dev/null "$@"; }

in_db dropdb -U baja --if-exists --force telemetry_restored
in_db createdb -U baja --template=template0 telemetry_restored
query telemetry_restored -c "create extension timescaledb" -c "select timescaledb_pre_restore()"
in_db pg_restore -U baja --dbname telemetry_restored --exit-on-error <"$dump"
query telemetry_restored -c "select timescaledb_post_restore()"

# Back online whatever happens next.
trap 'docker compose up -d --wait || exit 1' EXIT
docker compose stop app backup
in_db dropdb -U baja --if-exists --force telemetry_replaced
# In one transaction: both databases change names, or neither.
query postgres -c "alter database telemetry rename to telemetry_replaced;
  alter database telemetry_restored rename to telemetry"
# The rename stops TimescaleDB's scheduler, which compresses old days, and nothing starts it again
# before the database server restarts.
query telemetry -c "select _timescaledb_functions.start_background_workers()"
