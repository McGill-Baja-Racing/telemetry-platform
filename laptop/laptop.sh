#!/bin/sh
# The app on the race computer. BajaApp.command and BajaApp.cmd, at the top of the repository, run it
# by double-click: it starts the app, then offers the rest in a menu.
# In a terminal: sh laptop/laptop.sh [backup | restore | update]
set -eu

# Git Bash on Windows: what docker.exe gets must stay as written here, /backup.sh and COMPOSE_FILE.
export MSYS_NO_PATHCONV=1 MSYS2_ENV_CONV_EXCL=COMPOSE_FILE

# What Enter leaves at the end of a line typed on Windows.
return=$(printf '\r')

fail() {
  echo "$1" >&2
  exit 1
}

start_docker() {
  command -v docker >/dev/null ||
    fail "Docker is missing. Install it as 'At the track' in README.md says, then try again."
  docker compose version >/dev/null 2>&1 ||
    fail "Docker Compose is missing. Install Docker from docker.com, which brings it: see README.md."
  docker info >/dev/null 2>&1 && return
  echo "Starting Docker."
  case $(uname -s) in
    Darwin)
      # The one `docker` talks to: with both installed, the other one holds none of the runs.
      case $(docker context show 2>/dev/null) in orbstack) app=OrbStack ;; *) app=Docker ;; esac
      open -a "$app" 2>/dev/null ||
        fail "Install Docker Desktop or OrbStack, or start it, then try again."
      ;;
    Linux)
      case $(docker info 2>&1) in *"permission denied"*)
        fail "Your account may not use Docker yet. Type 'sudo usermod -aG docker \$USER', then sign out and in again." ;;
      esac
      docker desktop start >/dev/null 2>&1 ||
        fail "Docker is not running. Type 'sudo systemctl enable --now docker', then try again."
      ;;
    *)
      docker desktop start >/dev/null 2>&1 ||
        fail "Open Docker Desktop, wait until it says it is running, then try again."
      ;;
  esac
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

# Opens a page or a folder with whatever this system has.
show() {
  xdg-open "$1" 2>/dev/null || open "$1" 2>/dev/null || explorer.exe "$1" 2>/dev/null || true
}

up() {
  echo "Starting the app."
  if ! said=$(docker compose up -d --no-build --wait --wait-timeout 180 2>&1); then
    case $said in *"port is already allocated"* | *"address already in use"* | *"orts are not available"*)
      # Port 80 is taken, by another web server for one: 8080 from now on.
      if [ -z "${APP_PORT-}" ] && ! grep -qs '^APP_PORT=' ../.env; then
        printf '\nAPP_PORT=8080\n' >>../.env
        echo "Something else on this computer uses port 80: the app moves to port 8080."
        up
        return
      fi
      ;;
    esac
    echo "$said" >&2
    docker compose logs --tail 30 db app backup
    fail "The app did not start. See 'When something is wrong' in README.md."
  fi
  port=$(docker compose port app 3000)
  url=http://localhost:${port##*:}
  url=${url%:80}
  show "$url"
}

# Each choice is a run of its own, so that one that fails comes back here. It ends with `exit`:
# Update replaces this file, which the shell must not read any further.
menu() {
  while :; do
    cat <<MENU

BajaApp is running at $url

  1      Open it
  2      Back up now
  3      Restore a backup
  4      Update (needs internet)
  Enter  Close this window. The app keeps running.

MENU
    printf 'Number: '
    read -r choice || exit 0
    case ${choice%"$return"} in
      1) show "$url" ;;
      2) sh ./laptop.sh backup || true ;;
      3) sh ./laptop.sh restore || true ;;
      4) sh ./laptop.sh update || true ;;
      '') exit 0 ;;
    esac
  done
}

# Lists the backups, newest first, and prints the one picked.
pick() {
  files=$(ls -t ../deploy/backups/*.dump 2>/dev/null | head -n 20)
  [ -n "$files" ] || fail "There is no backup yet."
  number=0
  # Line by line: a file copied from another computer may have spaces in its name.
  echo "$files" | while IFS= read -r each; do
    number=$((number + 1))
    # The size tells a full backup from the empty one of a new installation.
    size=$(du -h "$each" | awk '{print $1}')
    echo "$number) $(date -r "$each" '+%A %B %-d %Y, %H:%M'), $size"
  done >&2
  printf 'Number of the backup to restore: ' >&2
  read -r picked
  picked=${picked%"$return"}
  case $picked in '' | *[!0-9]*) return ;; esac
  echo "$files" | sed -n "${picked}p"
}

# Some Linux file managers close the window as the script ends, before an error is read.
if [ -n "${CLICKED-}" ] && [ "$(uname -s)" = Linux ]; then
  trap '[ $? = 0 ] || { printf "Press Enter to close."; read -r _ || true; }' EXIT
fi
unset CLICKED

cd "$(dirname "$0")"
# Relative, so that they also hold in deploy/, beside this folder, where restore.sh runs.
export COMPOSE_FILE=../compose.yaml:../laptop/compose.yaml COMPOSE_PATH_SEPARATOR=:
start_docker
[ -f ../server/.env ] || cp ../server/.env.example ../server/.env
# Made here, as Docker would make it as root.
mkdir -p ../deploy/backups

case ${1-} in
  '')
    docker image inspect "$(image)" >/dev/null 2>&1 || install
    up
    menu
    ;;
  update)
    command -v git >/dev/null || fail "Git is missing. Install it, then try again: see README.md."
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
  backup)
    backup
    echo "The newest file in deploy/backups, which opens now, holds everything."
    (cd ../deploy/backups && show .)
    ;;
  restore)
    file=$(pick)
    [ -f "$file" ] || fail "No such backup."
    docker compose up -d --wait db
    backup || echo "The data as it is now could not be saved first."
    sh ../deploy/restore.sh "$file" || fail "The restore failed. Nothing changed."
    echo "Restored."
    ;;
  *) fail "Use: sh laptop/laptop.sh [backup | restore | update]" ;;
esac
