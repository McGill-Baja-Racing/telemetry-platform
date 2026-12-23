#!/bin/sh
# Runs the app on the club's laptop: sh laptop.sh start | update | backup | restore [file]
# The .command files beside it do the same by double-click.
set -eu

fail() {
  echo "$1" >&2
  exit 1
}

start_docker() {
  docker info >/dev/null 2>&1 && return
  echo "Starting Docker."
  # The one `docker` talks to: with both installed, the other one holds none of the runs.
  case $(docker context show 2>/dev/null) in orbstack) app=OrbStack ;; *) app=Docker ;; esac
  open -a "$app" 2>/dev/null ||
    fail "Install Docker Desktop or OrbStack, or start it, then try again."
  seconds=0
  until docker info >/dev/null 2>&1; do
    [ "$seconds" -lt 120 ] || fail "Docker did not start. Open it, then try again."
    sleep 2
    seconds=$((seconds + 2))
  done
}

# The name of the app's image, with the tag given.
image() {
  APP_TAG=${1-latest} docker compose config --images app | grep -- -app:
}

backup() {
  docker compose run --rm -T backup sh /backup.sh
}

# Builds this version, saves the data, then applies the migrations. Until the last line, the app that
# is there is untouched, and stays the one `start` brings back.
install() {
  echo "Building the app. This takes a few minutes and needs internet."
  APP_TAG=next docker compose build app
  backup
  echo "Updating the database."
  APP_TAG=next docker compose run --rm --no-deps -T app node src/db/migrate.ts ||
    fail "The database could not be updated. Nothing changed: the app that was there still works."
  docker tag "$(image next)" "$(image)"
}

up() {
  if ! docker compose up -d --no-build --wait --wait-timeout 180; then
    docker compose logs --tail 30 db app backup
    fail "The app did not start. See 'When it does not start' in README.md."
  fi
  port=$(docker compose port app 3000)
  url=http://localhost:${port##*:}
  echo "The app is running: $url"
  open "$url" 2>/dev/null || xdg-open "$url" 2>/dev/null || true
}

# Lists the backups, newest first, and prints the one picked.
pick() {
  files=$(ls -t ../deploy/backups/*.dump 2>/dev/null | head -n 20)
  [ -n "$files" ] || fail "There is no backup yet."
  number=0
  for each in $files; do
    number=$((number + 1))
    echo "$number) $(date -r "$each" '+%A %B %-d %Y, %H:%M')" >&2
  done
  printf 'Number of the backup to restore: ' >&2
  read -r picked
  echo "$files" | sed -n "${picked}p"
}

file=${2:+$(realpath "$2")}
cd "$(dirname "$0")"
# Relative, so that they also hold in deploy/, beside this folder, where restore.sh runs.
export COMPOSE_FILE=../compose.yaml:../laptop/compose.yaml COMPOSE_PATH_SEPARATOR=:
start_docker
[ -f ../server/.env ] || cp ../server/.env.example ../server/.env
# Made here: Docker would make them as root, and on Linux the app could not write in them.
mkdir -p ../server/outbox ../deploy/backups

case ${1-} in
  start)
    docker image inspect "$(image)" >/dev/null 2>&1 || install
    up
    ;;
  update)
    git pull --ff-only || fail "Could not get the new version. Is there internet? Nothing changed."
    # The new version of this script does the rest.
    exec sh ./laptop.sh install
    ;;
  install)
    old=$(docker image inspect -f '{{.Id}}' "$(image)" 2>/dev/null) || old=
    install
    up
    # Each version is 400 MB. Docker refuses to remove one that is still in use.
    [ -z "$old" ] || docker image rm "$old" >/dev/null 2>&1 || true
    ;;
  backup) backup ;;
  restore)
    [ -n "$file" ] || file=$(pick)
    [ -f "$file" ] || fail "No such backup."
    docker compose up -d --wait db
    backup || echo "The data as it is now could not be saved first."
    sh ../deploy/restore.sh "$file" || fail "The restore failed. Nothing changed."
    echo "Restored."
    ;;
  *) fail "Use: sh laptop.sh start | update | backup | restore [file]" ;;
esac
