import { useQuery } from "@tanstack/vue-query";
import { type InferRequestType, type InferResponseType, parseResponse } from "hono/client";
import { computed, type MaybeRefOrGetter, toValue } from "vue";
import { client, useDelete, useSend } from "../../api.ts";
import { formatClock } from "../../format.ts";
import type { Range } from "../chart/view.ts";
import { runLink } from "../run/queries.ts";
import { durationOf } from "../run/run.ts";

const api = client.api.notes;
const notesKey = "notes";

export type Note = InferResponseType<typeof api.$get, 200>[number];
export type Reply = Note["replies"][number];

type Written = { text: string; team: string; author: string };
export type NoteDraft =
  | (Written &
      (
        | { runId: number; at: number | null }
        | { replyTo: number }
        | { id: number; at: number | null }
      ))
  | (Omit<Written, "text"> & { text?: string; mark: number });

/** The notes of a run, of a team or with some words, newest first. */
export function useNotes(query: MaybeRefOrGetter<InferRequestType<typeof api.$get>["query"]>) {
  const params = computed(() => toValue(query));
  return useQuery({
    queryKey: [notesKey, params],
    queryFn: () => parseResponse(api.$get({ query: params.value })),
    staleTime: 0,
    // The list stays in place while a search is typed, but never shows another run's notes.
    placeholderData: (previous) => (params.value.run ? undefined : previous),
  });
}

export function useSaveNote() {
  return useSend(
    (draft: NoteDraft): Promise<Pick<Reply, "id" | "author">> => {
      if ("runId" in draft) return parseResponse(api.$post({ json: draft }));
      if ("mark" in draft) {
        const { mark, ...json } = draft;
        const param = { id: String(mark) };
        return parseResponse(client.api.live.marks[":id"].$patch({ param, json }));
      }
      if ("replyTo" in draft) {
        const { replyTo, ...json } = draft;
        const param = { id: String(replyTo) };
        return parseResponse(api[":id"].replies.$post({ param, json }));
      }
      const { id, ...json } = draft;
      return parseResponse(api[":id"].$put({ param: { id: String(id) }, json }));
    },
    [notesKey],
  );
}

export function useDeleteNote() {
  return useDelete(api[":id"], [notesKey]);
}

/** Where a note is in its run, such as "at 8:38". */
export function momentLabel(at: number | null) {
  return at === null ? "Whole run" : `at ${formatClock(at, false)}`;
}

/** The part of a run that shows the moment `at`: 10 s on each side, less in a short run. */
export function momentRange(at: number, duration: number): Range {
  const around = Math.min(10, duration / 4);
  return [Math.max(at - around, 0), Math.min(at + around, duration)];
}

/** The run page at a note's moment. */
export function noteLink({ recordingId, at, run }: Note) {
  return runLink(recordingId, at === null ? null : momentRange(at, durationOf(run)));
}
