# BajaApp

The telemetry app of the McGill Baja team: it collects the car's logs, keeps them and shows them. The team will use it for years with no developer around, often in the pits and in a hurry, so comfort comes first: few choices, plain words, data on screen fast. Students new to the web will also work on this code.

README.md has the setup, every command and where things go. The code standard is in `.claude/rules/`.

## Check a change

- `pnpm check` takes a few seconds: lint, format, unused code, shared code without a doc, types. `pnpm fix` repairs the format.
- One test file: `pnpm --filter web exec vitest run src/format.test.ts`, or `pnpm --filter server exec vitest run src/recordings/import.test.ts` with the database started (`pnpm db`).
- Two sessions testing at the same time each need a database: `TEST_DATABASE_URL=postgres://baja:baja@localhost:5432/<name>_test`. Drop the ones you made, `<name>_laptop_test` and `<name>_online_test` included.
- `pnpm demo` runs the app with a fake car, for anything seen on a page. The `verify` skill has the steps.
- `pnpm bench` times the import and the charts of a long run, for anything that touches samples.

Run the tests of what you changed as you go, and the whole suite once at the end. A migration, the import and the exchange with the online server deserve as much checking as it takes: a mistake there loses runs.

## What is real

- The database `telemetry` holds the team's runs. Migrations only add to it, and are applied to it only once the user says so. Never delete, reset or seed it: try things in a database whose name ends in `_test`.
- `MASTER_URL` in `server/.env` is the real car. On its Wi-Fi, `pnpm dev` can start, stop and rename its recordings: use `pnpm demo` to try those.
- `BajaApp.command`, `BajaApp.cmd` and `laptop/` are for the race computer. On a computer where people develop, they replace the database's container.
- Ports 6173 and 6174 are the `pnpm dev` that someone may have open: leave it running.
- `server/.env` is private. A new setting goes in `server/src/env.ts` and `server/.env.example`.

## What the code does not show

- `samples` is compressed as a log is imported. Deleting or updating its rows through a join decompresses every run, then fails: write the recording's id and its time bounds as constants.
- Runs without a GPS fix, most of them so far, are dated from 1970-01-01.
- `db:generate` writes the migration of a table. Hypertables, triggers and data go in one of their own: `pnpm --filter server exec drizzle-kit generate --custom --name=<what>`.
- Runs, and what people type, are exchanged between the laptop and the online server. A new table of that kind takes an entry in `server/src/cloud/kinds.ts` and a trigger, as in migration 0012, or it stays on one side.
- The car's firmware is another repository, ESP32DataLogger: `master-node/src/web/web_server.c` is the API that `server/src/master/` reads. Show only what the car sends today.
- The car has about 20 signals and gets more each season: no page may be designed for a fixed list.

## Working with others

- `main` only changes through a pull request (CONTRIBUTING.md). Its title is a conventional commit, which the CI checks.
- Several sessions can work in this folder at once. Leave alone the changes you did not make, and never stash, reset or restore the tree.
- When another agent objects to something, check it yourself before you change course.
- Do what was asked. List other work worth doing at the end instead of starting it.
