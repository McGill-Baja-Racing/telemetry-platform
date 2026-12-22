import { computed, ref, watch } from "vue";
import { onLetter } from "../../composables/onLetter.ts";
import { sameRange } from "../chart/useChartView.ts";
import type { Range } from "../chart/view.ts";
import { momentRange, useNotes } from "../notes/notes.ts";
import { secondsParam } from "./queries.ts";

/**
 * The notes of a run page: the one opened, the one whose moment the address shows, and the moment a
 * new one is written about, which N or `write` takes from the cursor.
 */
export function useRunNotes(page: {
  runId: () => string;
  duration: () => number;
  range: () => Range | null;
  cursor: () => number;
}) {
  const { data } = useNotes(() => ({ run: page.runId() }));
  /** Those about the whole run first, then in the order of their moments. */
  const notes = computed(() => (data.value ?? []).toSorted((a, b) => (a.at ?? -1) - (b.at ?? -1)));

  /** The note whose moment is shown, as a link from the Notes page does. */
  const linked = computed(() => {
    const range = page.range();
    return notes.value.find(
      ({ at }) => at !== null && sameRange(range, momentRange(at, page.duration())),
    );
  });
  const picked = ref<number>();
  const writing = ref<number>();
  watch(page.runId, () => {
    picked.value = undefined;
    writing.value = undefined;
  });
  /** A link opens its note, which stays open when the charts move on. */
  watch(
    linked,
    (note) => {
      if (note) picked.value = note.id;
    },
    { immediate: true },
  );
  const opened = computed(() => notes.value.find((note) => note.id === picked.value));

  function write() {
    const duration = page.duration();
    if (duration <= 0) return;
    // The times of a chart's buckets can fall just outside the run.
    writing.value = Number(secondsParam(Math.min(Math.max(page.cursor(), 0), duration)));
  }

  onLetter("n", write);

  return { notes, linked, opened, picked, writing, write };
}
