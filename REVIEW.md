# Review instructions

The worst that can happen here is losing or altering a run, or sending the car a command that nobody asked for. Both are always Important.

- Then come the pages that make people wait: work that grows with the length of a run, one query per signal, or a run held in memory.
- A claim about behaviour names the file and line that show it.
- If a problem is part of a pattern, say so, so that every case is fixed.
- Code that does again what a shared function already does is worth a comment. Name that function.
- When a table that people type into changes, check that the laptop and the online server still exchange it (`server/src/cloud/kinds.ts` and its trigger).
- Skip the lockfile, the generated migrations' `meta` folder, and what `pnpm check` already refuses.
- Style and naming are a Nit, three at most.
