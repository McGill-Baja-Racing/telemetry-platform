import { and, asc, desc, eq, getTableColumns, ilike, inArray, isNull, or } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { db } from "../db/index.ts";
import { notes, recordings } from "../db/schema.ts";
import { idParam, MAX_ID, notFound, recordingTimes, validated } from "../recordings/routes.ts";

/** A list gives this many of the latest notes; a search still looks through all of them. */
const LISTED = 200;

const id = z.number().int().positive().max(MAX_ID);

/** What someone writes, in a note as in a reply. */
const written = z.object({
  text: z
    .string()
    .trim()
    .min(1, "Write what you saw")
    .max(2000, "A note takes at most 2,000 characters"),
  team: z.string().trim().min(1, "Pick a team").max(40),
  author: z.string().trim().min(1, "Give your name").max(40),
});

/** Seconds from the start of the run, or null for the whole run. */
const at = z.number().min(0, "That is before the run starts").nullable();

const noteBody = written.extend({ runId: id, at });
const editBody = written.extend({ at });

const listQuery = z.object({
  run: z.coerce.number().pipe(id).optional(),
  team: z.string().optional(),
  q: z.string().trim().max(100).optional(),
});

const noNote = { error: "No such note" };
const afterRun = { error: "That is after the run ends" };

function isAfter(at: number | null, times: { startMs: number; endMs: number }) {
  return at !== null && at > (times.endMs - times.startMs) / 1000;
}

/** The notes whose text or author, or a reply's, holds `words`. */
function holding(words: string) {
  const pattern = `%${words.replace(/[\\%_]/g, "\\$&")}%`;
  const found = or(ilike(notes.text, pattern), ilike(notes.author, pattern));
  return or(found, inArray(notes.id, db.select({ id: notes.replyTo }).from(notes).where(found)));
}

export const noteRoutes = new Hono()
  /** Notes, newest first, each with its run and its replies, oldest first. */
  .get("/", validated("query", listQuery), async (c) => {
    const { run, team, q } = c.req.valid("query");
    const found = await db
      .select({
        ...getTableColumns(notes),
        run: {
          name: recordings.name,
          startedAt: recordings.startedAt,
          endedAt: recordings.endedAt,
          gpsTime: recordings.gpsTime,
        },
      })
      .from(notes)
      .innerJoin(recordings, eq(recordings.id, notes.recordingId))
      .where(
        and(
          isNull(notes.replyTo),
          run ? eq(notes.recordingId, run) : undefined,
          team ? eq(notes.team, team) : undefined,
          q ? holding(q) : undefined,
        ),
      )
      .orderBy(desc(notes.createdAt), desc(notes.id))
      .limit(LISTED);
    const replies = await db
      .select()
      .from(notes)
      .where(
        inArray(
          notes.replyTo,
          found.map((note) => note.id),
        ),
      )
      .orderBy(asc(notes.createdAt), asc(notes.id));
    const answers = Map.groupBy(replies, (reply) => reply.replyTo);
    return c.json(found.map((note) => ({ ...note, replies: answers.get(note.id) ?? [] })));
  })
  .post("/", validated("json", noteBody), async (c) => {
    const { runId, ...note } = c.req.valid("json");
    const times = await recordingTimes(runId);
    if (!times) return c.json(notFound, 404);
    if (isAfter(note.at, times)) return c.json(afterRun, 400);
    const [saved] = await db
      .insert(notes)
      .values({ ...note, recordingId: runId })
      .returning();
    return c.json(saved, 201);
  })
  .post("/:id/replies", idParam, validated("json", written), async (c) => {
    const { id } = c.req.valid("param");
    const [note] = await db
      .select({ recordingId: notes.recordingId })
      .from(notes)
      .where(and(eq(notes.id, id), isNull(notes.replyTo)));
    if (!note) return c.json(noNote, 404);
    const [saved] = await db
      .insert(notes)
      .values({ ...c.req.valid("json"), recordingId: note.recordingId, replyTo: id })
      .returning();
    return c.json(saved, 201);
  })
  /** Changes a note or a reply. A reply has no moment of its own. */
  .put("/:id", idParam, validated("json", editBody), async (c) => {
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");
    const [note] = await db
      .select({ recordingId: notes.recordingId, replyTo: notes.replyTo })
      .from(notes)
      .where(eq(notes.id, id));
    const times = note && (await recordingTimes(note.recordingId));
    if (!times) return c.json(noNote, 404);
    if (isAfter(body.at, times)) return c.json(afterRun, 400);
    const [saved] = await db
      .update(notes)
      .set({ ...body, at: note.replyTo === null ? body.at : null })
      .where(eq(notes.id, id))
      .returning();
    return c.json(saved);
  })
  .delete("/:id", idParam, async (c) => {
    const [deleted] = await db
      .delete(notes)
      .where(eq(notes.id, c.req.valid("param").id))
      .returning({ id: notes.id });
    return deleted ? c.body(null, 204) : c.json(noNote, 404);
  });
