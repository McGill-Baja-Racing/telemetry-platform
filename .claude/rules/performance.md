# Performance

Build for a run of 50 million samples, four times the longest so far, and for more signals every season. 500 million may come in two or three years: do not build for it yet, but choose nothing that would have to be rebuilt then. Nobody should wait to see data: a page or a chart answers in under a second, however long the run is. What cannot is done once, while the log is imported.

- The work grows with what is on screen, never with the length of the run. A chart asks for about one point per pixel and gets the lowest and highest value of each bucket, so no peak is lost.
- What a page needs from a whole run is computed at import and stored, as `sample_seconds` is, then deleted with the run.
- Never hold a run in memory, on the server or in the browser: stream files, write with `COPY`, and let PostgreSQL do the sums.
- One query for all the signals of a page, never one per signal.
- A query on `samples` filters on `recording_id`, `can_id` and the time: rows are stored in that order, and without them every run is decompressed. One that reads a whole run in that order (`order by can_id, time`) is 2 to 3 times faster.
- Over millions of rows, milliseconds are `round(date_part('epoch', time) * 1000)`: `extract(epoch from time)` counts in decimal, 5 times slower.
- The import writes samples compressed (`copySamples` in `server/src/recordings/import.ts`), with a setting that TimescaleDB calls experimental: run its tests before moving to another version of TimescaleDB.
- In the browser, samples live in a `shallowRef` or a typed array: Vue making each one reactive costs more than drawing it.

## Measure before and after

A change on the path of the samples starts and ends with `pnpm bench 20` (20 million samples, about 15 seconds). Find what is slow before fixing it, change the biggest cause first, and keep a change only if it is clearly faster and every test passes. Give both times in the pull request.

Reference, on an Apple M5 Pro with 20 signals, 2026-12-23:

| Samples | Import | Whole run | 10 minutes | 10 seconds | Statistics |
| ------- | ------ | --------- | ---------- | ---------- | ---------- |
| 5 M     | 1.5 s  | 0.22 s    | 0.18 s     | 0.01 s     | 0.01 s     |
| 30 M    | 8.9 s  | 0.03 s    | 0.19 s     | 0.01 s     | 0.04 s     |
| 50 M    | 14.8 s | 0.04 s    | 0.19 s     | 0.01 s     | 0.06 s     |

The import takes 0.3 s per million samples, so about 2 min 30 for 500 M, and two thirds of it is one PostgreSQL process compressing. The slowest answer is a calculated signal over a long run: 1.7 s for two signals over the longest one, 7.4 M samples. Calculated signals refuse to read more than 10 M (`server/src/formulas/calculate.ts`).
