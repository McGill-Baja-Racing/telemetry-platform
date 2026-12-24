# Baja Telemetry

Car telemetry, live in the pits and stored in the cloud: a Vue + Tailwind frontend and a Hono API in TypeScript, on PostgreSQL with TimescaleDB.

## The race computer

In a race the app runs in Docker on a computer in the pits, any member's: Windows 11, macOS or Linux. Once started, it starts again with Docker: nothing needs to be typed every day.

**Install, once.** Git and Docker first.

- **Windows 11:** [Git](https://git-scm.com/downloads/win) with the default choices, then [Docker Desktop](https://docs.docker.com/desktop/setup/install/windows-install/) (keep WSL 2, restart if it asks).
- **macOS:** [Docker Desktop](https://www.docker.com/products/docker-desktop/) or [OrbStack](https://orbstack.dev). Type `git --version` in Terminal: macOS offers to install Git if it is missing.
- **Linux:** Git, and [Docker Engine](https://docs.docker.com/engine/install/) from Docker's own packages. Then type `sudo systemctl enable --now docker` and `sudo usermod -aG docker $USER`, which lets your account use Docker and so gives it administrator rights. Sign out and in again.

Then:

1. In Docker Desktop's settings, turn on **Start Docker Desktop when you sign in** (OrbStack: **Start at login**).
2. Open Terminal in your home folder, not one that OneDrive or iCloud copies, and type `git clone https://github.com/McGill-Baja-Racing/telemetry-platform.git`. If the computer already has this folder with runs, keep it.
3. Start the app, as below. The first time takes a few minutes and needs internet. The app then opens at <http://localhost>.

|         | Windows: double-click | macOS: double-click      | Linux: type in the folder     |
| ------- | --------------------- | ------------------------ | ----------------------------- |
| Start   | `laptop\Start.cmd`    | `laptop/Start.command`   | `sh laptop/laptop.sh start`   |
| Update  | `laptop\Update.cmd`   | `laptop/Update.command`  | `sh laptop/laptop.sh update`  |
| Back up | `laptop\Backup.cmd`   | `laptop/Backup.command`  | `sh laptop/laptop.sh backup`  |
| Restore | `laptop\Restore.cmd`  | `laptop/Restore.command` | `sh laptop/laptop.sh restore` |

On Linux, some file managers also run a `.command` file: right-click it, **Run as a Program**.

Do not rename the folder: Docker keeps the runs under its name, and a renamed one starts empty. Phones on the same Wi-Fi as the computer open `http://<the computer's name>.local`, or `http://<its IP address>`.

**Start.** The app starts by itself once you sign in after a reboot. If it does not answer, Start.

**Update.** On a Wi-Fi with internet, Update. It saves the data, gets the new version and updates the database. If it fails, the version you had keeps working and the data is as before.

**Back up.** The data is saved by itself every day into `deploy/backups`, and two weeks are kept. The bar at the bottom of the app says when that stops working, or when the disk is nearly full. These copies are on this computer only: now and then, Back up, which saves and opens that folder, and copy the newest file to a USB stick or the club's Drive.

**Restore.** Restore, then type the number of a backup. The data as it is now is saved first, so a wrong pick is undone the same way. A restore that fails changes nothing.

**Change computers.**

1. On the old one, Back up, and copy the newest file of `deploy/backups` to a USB stick.
2. On the new one, install as above and Start. If it already had the app, Update.
3. Copy the file into its `deploy/backups`, Restore, and type the number of that file: it is much bigger than the empty one of a new installation.

The new computer then has the runs, notes and everything else of the old one. What it had is replaced, as two computers are not merged: its runs still on the car's SD card are collected again, the others stay in the backup made just before the restore.

**When it does not start**, read the last lines of the window.

- "Docker is missing" or "Git is missing": install it as above. On Windows, sign out and in again afterwards.
- "Docker did not start": open Docker, wait until it says it is running, then Start again.
- The app is at <http://localhost:8080>: something else uses port 80, so the app moved, and wrote it in the file `.env`. If 8080 is taken too, write another number there.
- The page that opens is not the app: something else uses port 80. In the folder, type `echo APP_PORT=8080 > .env`, then Start.
- The app is there but never finds the car: join the car's Wi-Fi, and on a Mac allow Docker or OrbStack in System Settings, Privacy & Security, Local Network.
- Phones cannot open it on Windows: allow Docker Desktop in the firewall, on public networks too.
- Anything else: copy all the text of the window and send it to a developer, or to Claude.

These files are for the race computer. On a computer where you develop, use `pnpm dev`: Start updates the database and replaces its container.

## Setup

For developing the app. You need Node 26 (`fnm install` reads `.node-version`), pnpm and Docker (OrbStack or Docker Desktop).

```bash
pnpm install
cp server/.env.example server/.env
pnpm db                               # PostgreSQL + TimescaleDB in Docker
pnpm --filter server db:migrate
pnpm dev                              # app on http://localhost:6173, API on 6174
```

Install the editor extensions VS Code suggests (Vue, Biome, Tailwind CSS): files are formatted on save.

## Collecting logs from the car

Join the car's Wi-Fi (`BajaDAQ`) with the app running, on the laptop or with `pnpm dev`. The server asks the master board for its logs every 10 seconds, downloads each new one once, and imports it into the database. The app lists the imported recordings and shows the download in progress.

- Only completed logs are collected: the one being recorded shows up after Stop.
- Each hour of running is about 80 MB to download: the `.bin` log and its `.utc` GPS time companion. The master's firmware must serve `.utc` files (`format=utc`).
- A renamed log is recognized by its content and not imported twice.
- Without the car's Wi-Fi, copy a log and its `.bin.utc` companion off the SD card and use Import a log file on Runs.
- The master's address is `MASTER_URL` in `server/.env`. Remove that line on a computer that never sees the car: the app then collects nothing and hides the live view.
- To see each check, the download speed and the import time, run `NODE_DEBUG=collector pnpm dev`.

## CSV files

An export opens by double-click in Excel. **Decimals 1,5** makes the file that Excel expects on a computer set to French: `;` between columns and `,` in numbers. For a script:

- pandas: `pd.read_csv(file)`, or `pd.read_csv(file, sep=";", decimal=",")` for a `1,5` file.
- Python's `csv` module: open the file with `encoding="utf-8-sig"`, since it starts with a byte order mark.

## Sharing with the online server

Set `CLOUD_URL` and `CLOUD_PASSWORD` in `server/.env` on the laptop, then start the app again. Every run it imports from then on also waits in `server/outbox`, and goes to the online server once there is internet. The car bar says how many are left.

- After a cut, the run that was being sent starts over, and the ones already sent do not. A run that is already online is recognized by its content.
- Notes, drivers, run names, formulas, export formats, track lines, skipped laps, archived runs, cars, names of signals and team views go both ways, so anyone can write on the laptop or online.
- When both changed the same note, formula or format before they met, the last version stays and the other is kept beside it. Anything else, such as a driver or a track line, is the last one saved. A deletion never removes what the other side changed or answered since.
- Set `CLOUD_URL` right after restoring the laptop's database online. Notes on a run that is not online stay on the laptop, and the car bar counts them.
- Nothing starts being sent while the car's logs are coming in.

## The online server

`deploy/` has all it needs: the database, the app, daily backups and Caddy, which gets the HTTPS certificate. On a server with Docker and Git, whose domain name points to it and whose ports 80 and 443 are open:

```bash
git clone https://github.com/McGill-Baja-Racing/telemetry-platform.git
cd telemetry-platform/deploy
cp .env.example .env                  # then set the domain and the club's password
docker compose up -d --build --wait
```

Everything starts again after a reboot. To deploy a new version, which also applies its migrations, run `git pull`, then the last command again.

Members sign in with the club's password. Changing it in `deploy/.env` and running the last command signs everyone out: do it when someone who should no longer have access knows it. The laptop then needs the new one.

**Back up.** The database is saved to `deploy/backups` every day, for two weeks. `docker compose exec backup sh /backup.sh` saves it now. Copy one elsewhere from time to time, since these are lost with the server: `scp <server>:telemetry-platform/deploy/backups/<file> .`

**Restore.** `./restore.sh backups/<file>` in `deploy/`. Nothing changes if it fails.

**Start with the laptop's runs.** Save its database, copy the file to the server and restore it there:

```bash
docker compose exec -T db pg_dump -U baja --format=custom telemetry > runs.dump
```

## Commands

| Command                            | What it does                                                               |
| ---------------------------------- | -------------------------------------------------------------------------- |
| `pnpm dev`                         | database, then frontend and backend, which reload on save                  |
| `pnpm db`                          | database only, for migrations or Drizzle Studio                            |
| `pnpm check`                       | lint, format, unused code (knip), missing docs and types (what CI runs)    |
| `pnpm dupes`                       | copied blocks of code (jscpd), not yet part of `pnpm check`                |
| `pnpm fix`                         | format and fix what Biome can                                              |
| `pnpm test`                        | tests, in their own `telemetry_test` database (needs `pnpm db`)            |
| `pnpm demo`                        | the app with a fake car on port 6184, to try things safely                 |
| `pnpm bench 20`                    | times the import and the charts of a run of 20 million samples             |
| `pnpm build`, then `pnpm start`    | production: one process serves the API and the built frontend on port 3000 |
| `pnpm --filter server db:generate` | turn changes in `db/schema.ts` into a migration                            |
| `pnpm --filter server db:migrate`  | apply migrations                                                           |
| `pnpm --filter server db:studio`   | browse the database                                                        |

## Where things go

```
server/src/index.ts     starts the server
server/src/app.ts       mounts every feature's routes; their types feed the frontend
server/src/env.ts       environment variables, checked at startup
server/src/db/          Drizzle schema and migrations
server/src/master/      the master board: its HTTP API and the format of its log files
server/src/collector/   pulls new logs from the master
server/src/cloud/       sends the laptop's runs to the online server, and exchanges notes and other saved work with it
server/src/session/     sign-in with the club's password, when the server has one
server/src/recordings/  imports logs, serves recordings and their samples to the charts, and finds a start line for laps when the team set none
server/src/exports/     CSV downloads of runs, and the formats teams save for them
server/src/formulas/    calculated signals: formulas over the car's signals, for charts and exports
server/src/live/        the car right now: its state, samples, place, laps and calculated signals as they come, and recording from here
server/src/health/      the health frames of a run: how each node did, and what failed
server/src/notes/       notes on a run or one of its moments, their replies, and moments marked while the car records
server/src/teams/       what each team reads in the runs of a day
server/src/tracks/      the start and sector lines of each track, and the laps left out of the bests
server/src/cars/        each season's car, and from which day it is the one driven
server/src/views/       signal names and what each team's view shows, as members set them
server/src/upkeep/      what the car bar says when the backups stop or the disk fills up
web/src/main.ts         starts the frontend
web/src/pages/          one file per page; the routes are generated from the file names
web/src/navigation.ts   the sidebar; an entry appears once its page exists
web/src/style.css       the design's colours, type sizes, radii and shadows
web/src/overflow.ts     in development, outlines whatever spills out of its parent
web/src/components/     the building blocks (ui/), the chart (chart/), the sidebar and car bar (shell/), and one folder per feature
web/src/composables/    small shared state: your name and team, the theme, the address
web/src/api.ts          typed client for the API
web/src/format.ts       how times, values and days read
web/src/signals.ts      how the car's signals show until someone chooses otherwise
web/src/search.ts       searching by words, in any order
laptop/                 the race computer: start, update, back up and restore
deploy/                 the online server, and what the laptop shares with it: the image, backups and restore
scripts/                checks of the code that no installed tool does
CLAUDE.md               what Claude Code must know here that the code does not show
.claude/                the code standard (reuse, docs, speed, layout) and how to try the app, for Claude Code
REVIEW.md               what a review by Claude looks at first
```

Group code by feature, not by layer: everything about recordings is in `server/src/recordings/`.

Query the database with Drizzle (`db`). The raw `sql` client is only for what Drizzle cannot write, such as `COPY` and TimescaleDB's `time_bucket`.

## Building a page

Every page is made of the same building blocks. Open `/design-system` in the app to see each one with its name.

- Start with `<UiPage title="…">`, split it with `<UiSection title="…">`, and pick from `web/src/components/ui/`: `UiButton`, `UiSelect`, `UiTabs`, `UiTable`, `UiFigures` and the rest.
- Colours are the design's tokens: `bg-screen`, `text-muted`, `border-line`, `bg-axis-z`. Tailwind's own palette is removed, and the light theme swaps the same names, so no `dark:` class is needed.
- Measured values go in `<UiValue value="48.4" unit="km/h" />`: tabular, slightly condensed digits, with the unit after.
- Read the API with `parseResponse(client.api.recordings.$get())` from `hono/client`: it throws on an error, so a page never shows an error body as data.
- Red (`live`) is only for what is live and for actions on the car, never for a data series.
- Icons come from `@lucide/vue`, such as `<Download />` inside a button. The mono font is only for file names, signal keys and formulas.
