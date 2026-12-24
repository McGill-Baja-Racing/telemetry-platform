/**
 * Moments marked while the car records. A mark holds its log's name and the car's clock: once the
 * log is imported, it becomes a note of its run.
 */
import { createReadStream } from "node:fs";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "../db/index.ts";
import { marks, notes } from "../db/schema.ts";
import { firstUtc, RECORD_BYTES, readSamples } from "../master/log-format.ts";
import { recordingTimes } from "../recordings/routes.ts";

/**
 * A mark this far outside a run is from another log of the same name. Within it, such as a moment
 * marked after the car lost power, it goes to the run's end.
 */
const SLACK_SECONDS = 600;

type Mark = typeof marks.$inferInsert;

export async function addMark(mark: Mark) {
  const [saved] = await db.insert(marks).values(mark).returning();
  return saved;
}

/** What someone types after marking. The mark's note, if it has one by now, gets the same. */
export async function writeMark(
  id: number,
  words: Partial<Pick<Mark, "text" | "team" | "author">>,
) {
  const [mark] = await db.update(marks).set(words).where(eq(marks.id, id)).returning();
  if (mark?.noteId) await db.update(notes).set(words).where(eq(notes.id, mark.noteId));
  return mark;
}

/** Marks follow their log when it is renamed on the car. */
export function renameMarks(from: string, to: string) {
  return db
    .update(marks)
    .set({ log: to })
    .where(and(eq(marks.log, from), isNull(marks.noteId)));
}

/**
 * Turns the moments marked in the log `log` into notes of its run, each once. `path` and `utcBytes`
 * are the log as it came off the car, as `importRecording` takes them.
 */
export async function placeMarks(log: string, recordingId: number, path: string, utcBytes: number) {
  await db.transaction(async (tx) => {
    // Locked, so that words typed meanwhile wait, then reach the note.
    const pending = await tx
      .select()
      .from(marks)
      .where(and(eq(marks.log, log), isNull(marks.noteId)))
      .for("update");
    if (pending.length === 0) return;
    const times = await recordingTimes(recordingId);
    if (!times) return;
    const offsetMs = await gpsOffsetMs(path, utcBytes);
    const duration = (times.endMs - times.startMs) / 1000;

    for (const { id, carMs, text, team, author, createdAt } of pending) {
      const at = (offsetMs + carMs - times.startMs) / 1000;
      if (at < -SLACK_SECONDS || at > duration + SLACK_SECONDS) continue;
      const [note] = await tx
        .insert(notes)
        .values({
          recordingId,
          at: Math.min(Math.max(at, 0), duration),
          text,
          team,
          author,
          createdAt,
        })
        .returning({ id: notes.id });
      await tx.update(marks).set({ noteId: note.id }).where(eq(marks.id, id));
    }
  });
}

/** GPS time minus the car's clock, as the import works it out: 0 for a log without GPS time. */
async function gpsOffsetMs(path: string, utcBytes: number) {
  const first = utcBytes > 0 && (await firstUtc(createReadStream(path, { end: utcBytes - 1 })));
  if (!first) return 0;
  const start = utcBytes + first.index * RECORD_BYTES;
  const record = createReadStream(path, { start, end: start + RECORD_BYTES - 1 });
  for await (const [sample] of readSamples(record)) {
    if (sample) return first.utcMs - sample.timestampMs;
  }
  return 0;
}
