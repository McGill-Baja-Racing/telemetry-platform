# Code quality

The bar: the smallest, clearest code that does the job, with nothing written twice. A reviewer should find nothing to delete.

## Reuse before writing

- Before adding a function, component, type, constant or query, look for one that already does it: `rg "export (async )?(function|const|type)" web/src server/src`, the building blocks at `/design-system`, and the folder that owns the topic ("Where things go" in README.md).
- Something close exists: use it, or extend it where it lives. Never copy it and change a line.
- The same logic a second time, even three lines: extract it in this change, into the module that owns the topic, and use it in both places.
- Shared homes on the web side: formatting in `web/src/format.ts`, run maths in `components/run/run.ts`, API queries in `components/run/queries.ts`, signal styles in `web/src/signals.ts`, page building blocks in `components/ui/`. On the server, helpers shared by a feature's routes live in that feature's folder.
- What the API returns is typed by the Hono client (`InferResponseType`, or the query's `data`), never retyped by hand on the web side.

## Keep it small

- No code for a need that does not exist yet: no prop, option, parameter or export that nothing uses.
- A change deletes what it leaves unused: exports, props, CSS, files.
- Reach for what is installed (Vue, VueUse, Reka UI, TanStack Query, Drizzle, TimescaleDB) before writing code or adding a dependency.

## Before saying it is done

- Run `pnpm check`, and `pnpm test` when server code changed.
- Read the diff once for anything written twice or left unused, in the diff and against the rest of the code.

## Layout

- Text never sets a column's width. A stack is `grid grid-cols-1`, and a flex or grid child whose text does not wrap gets `min-w-0` and `truncate`.
- In development, `web/src/overflow.ts` outlines in red and logs anything that spills out of its parent. Check every page you touched at phone, tablet and desktop widths before saying it is done.
