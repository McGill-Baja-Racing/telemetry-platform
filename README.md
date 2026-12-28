# BajaApp

The telemetry app of McGill Baja Racing. It collects the car's logs over Wi-Fi, keeps them, and shows them live in the pits and afterwards.

## At the track

It runs on any member's computer: Windows 11, macOS or Linux.

**Install it once.**

1. Install Git and Docker.
   - Windows: [Git](https://git-scm.com/downloads/win) and [Docker Desktop](https://docs.docker.com/desktop/setup/install/windows-install/), both with the default choices.
   - macOS: [Docker Desktop](https://www.docker.com/products/docker-desktop/) or [OrbStack](https://orbstack.dev). macOS offers to install Git when you type `git --version` in Terminal.
   - Linux: Git and [Docker Engine](https://docs.docker.com/engine/install/). Then type `sudo systemctl enable --now docker` and `sudo usermod -aG docker $USER`, sign out and in again.
2. In Docker's settings, turn on starting when you sign in.
3. In Terminal, in your home folder and not one that OneDrive or iCloud copies, type `git clone https://github.com/McGill-Baja-Racing/telemetry-platform.git`. Do not rename the folder afterwards: Docker keeps the runs under its name.

**Start it.** Open the folder and double-click `BajaApp.cmd` on Windows or `BajaApp.command` on macOS. On Linux, type `sh laptop/laptop.sh` in the folder. The first time takes a few minutes and needs internet.

The app opens at <http://localhost>, and from then on starts with the computer. The window that started it also backs up, restores and updates.

- **Collect the logs:** join the car's Wi-Fi, `BajaDAQ`. Each finished recording comes by itself, once.
- **Open it on a phone:** on the same Wi-Fi, go to `http://<the computer's name>.local` or `http://<its IP address>`.
- **Keep the data safe:** it is saved every day in `deploy/backups`, on this computer only. Now and then, choose Back up and copy the newest file to a USB stick.
- **Change computers:** install the app on the new one, copy that file into its `deploy/backups`, and choose Restore. It replaces what the new computer had.

**When something is wrong**

| What you see                         | What to do                                                                                                |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| "Docker did not start"               | Open Docker, wait until it says it is running, then start the app again.                                  |
| Another page opens at `localhost`    | Another program uses port 80. Type `echo APP_PORT=8080 > .env` in the folder, then start the app again.   |
| The car is never found               | Join `BajaDAQ`. On a Mac, allow Docker or OrbStack in System Settings, Privacy & Security, Local Network. |
| Phones cannot open the app (Windows) | Allow Docker Desktop in the firewall, on public networks too.                                             |
| Anything else                        | Send all the text of the window to a developer, or to Claude.                                             |

## Develop

You need [Node 26](.node-version), pnpm and Docker. To try the app with a fake car and its own database:

```bash
pnpm install
pnpm demo                             # http://localhost:6184
```

To work on it, with a page that reloads on save:

```bash
cp server/.env.example server/.env
pnpm db && pnpm --filter server db:migrate
pnpm dev                              # http://localhost:6173
```

On the car's Wi-Fi, `pnpm dev` talks to the real car. Remove `MASTER_URL` from `server/.env` to prevent it.

| Command                            | What it does                                                      |
| ---------------------------------- | ----------------------------------------------------------------- |
| `pnpm check`                       | lint, format, unused code, missing docs and types, as the CI does |
| `pnpm fix`                         | repairs the format                                                |
| `pnpm test`                        | every test, in a database of their own                            |
| `pnpm dupes`                       | finds copied code                                                 |
| `pnpm bench 20`                    | times the import and the charts of a run of 20 million samples    |
| `pnpm --filter server db:generate` | turns a change of `db/schema.ts` into a migration                 |
| `pnpm --filter server db:studio`   | browses the database                                              |

### Where things go

Code is grouped by feature: one folder on the server, one in `web/src/components/`.

```
server/src/
  app.ts        mounts every feature's routes; their types feed the web app
  db/           tables and migrations
  master/       the car's HTTP API and the format of its logs
  collector/    downloads new logs from the car
  recordings/   imports logs, serves runs, their samples and laps
  live/         the car right now, and recording from here
  health/       how each board of the car did during a run
  formulas/     calculated signals
  exports/      CSV files and their saved formats
  notes/        notes, replies and moments marked while recording
  teams/        what each team reads in the runs of a day
  tracks/       start and sector lines, skipped laps
  cars/         each season's car
  views/        signal names and team views
  cloud/        exchange between the laptop and the online server
  session/      sign-in with the club's password
  upkeep/       warns when backups stop or the disk fills up
web/src/
  pages/        one file per page, which gives its address
  components/   ui/ holds the building blocks, chart/ the chart, shell/ the frame around every page
  composables/  small shared state
  format.ts     how times, values and days read
  signals.ts    how the car's signals show
  style.css     colours, sizes and shadows
laptop/         the race computer
deploy/         the online server
```

To build a page, open `/design-system` in the app: it shows every building block with its name. The code standard is in [.claude/rules](.claude/rules), and how to send a change in [CONTRIBUTING.md](CONTRIBUTING.md).

## Online

The same app can run on a server, so that everyone reaches the data from anywhere. It needs Docker, Git, a domain name that points to it, and ports 80 and 443 open.

```bash
git clone https://github.com/McGill-Baja-Racing/telemetry-platform.git
cd telemetry-platform/deploy
cp .env.example .env                  # then set the domain and the club's password
docker compose up -d --build --wait
```

- **Update:** `git pull`, `docker compose pull https`, then the last command again.
- **Change the password:** edit `.env`, then the last command again. It signs everyone out, and the race computers need the new one too.
- **Back up:** every day in `deploy/backups`. Copy a file elsewhere now and then, since they are lost with the server.
- **Restore:** `./restore.sh backups/<file>`. Nothing changes if it fails.

To link a race computer, set `CLOUD_URL` and `CLOUD_PASSWORD` in its `server/.env` and start the app again. Runs, notes and everything else people save then go both ways whenever there is internet, and pick up where they stopped after a cut. The race computer itself asks for no password: anyone on its Wi-Fi can read and change what it holds. If two people change the same note, formula or format before the computers meet, both versions are kept.

## CSV files in a script

Files start with a byte order mark, so that Excel reads them. With pandas, use `pd.read_csv(file)`, or add `sep=";", decimal=","` for a file made with **Decimal mark 1,5**. With Python's `csv` module, open the file with `encoding="utf-8-sig"`.
