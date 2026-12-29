# Code quality

The bar: the smallest, clearest code that does the job, with nothing written twice. A reviewer should find nothing to delete, and a student new to the project should understand a file on the first read.

## Reuse before writing

- Before adding a function, component, type, constant or query, look for one that already does it: `rg "export (async )?(function|const|type)" web/src server/src`, the building blocks at `/design-system`, and the folder that owns the topic ("Where things go" in README.md).
- Something close exists: use it, or extend it where it lives. Never copy it and change a line.
- The same logic a second time, even three lines: extract it in this change, into the module that owns the topic, and use it in both places. `pnpm dupes` finds what was missed.
- Shared homes on the web side: formatting in `web/src/format.ts`, run maths in `components/run/run.ts`, API queries in `components/run/queries.ts`, signal styles in `web/src/signals.ts`, page building blocks in `components/ui/`. On the server, helpers shared by a feature's routes live in that feature's folder.
- What the API returns is typed by the Hono client (`InferResponseType`, or the query's `data`), never retyped by hand on the web side.

## Easy to read

- A function does one thing, which its name says. Names are full words, with the unit where there is one: `durationSeconds`, `startMs`.
- Plain code over clever code: early returns rather than nested conditions, a few named steps rather than one dense expression, a simple type rather than a generic one that has a single use.
- The same problem is solved the same way everywhere. A new pattern needs a reason that the old one cannot meet.
- Speed is the one reason for harder code, where `pnpm bench` shows that it pays. Keep it in one function, with a comment that gives the measure.

## Keep it small

- No code for a need that does not exist yet: no prop, option, parameter or export that nothing uses.
- A change deletes what it leaves unused: exports, props, CSS, files.
- Reach for what is installed (Vue, VueUse, Reka UI, TanStack Query, Drizzle, TimescaleDB) before writing code or adding a dependency.
- Before saying it is done, read the diff once for anything written twice or left unused, in the diff and against the rest of the code.
