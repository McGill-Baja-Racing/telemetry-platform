<script setup lang="ts">
import { ArrowLeftRight, Ban } from "@lucide/vue";
import { computed } from "vue";
import { formatChange, formatClock, formatLap, formatValue } from "../../format.ts";
import type { Range } from "../chart/view.ts";
import type { Column } from "../ui/types.ts";
import UiButton from "../ui/UiButton.vue";
import UiIconButton from "../ui/UiIconButton.vue";
import UiTable from "../ui/UiTable.vue";
import UiTag from "../ui/UiTag.vue";
import { bestSectors, type Lap, lapGap, sectorGaps, sectorsOf, stoppedTime, type Track } from "./run.ts";

/**
 * The laps of a run with their sectors: the best times in purple, and beside each one how far it is
 * from the best lap, so that the sectors add up to the lap. Picking a time shows that part on the
 * charts, and a skipped lap is dimmed, without gaps. "Compare with…" opens the best two side by
 * side, to change from there.
 */
const { runId, laps, best, track } = defineProps<{
  runId: string;
  laps: Lap[];
  best?: Lap;
  /** None for a car that did not drive. */
  track?: Track;
}>();
const emit = defineEmits<{ pick: [range: Range]; skip: [lap: Lap] }>();

/** Seconds a stop lasts at least: slower than that, the car may only have turned tightly. */
const MIN_STOP = 5;

const bests = computed(() => bestSectors(laps));
const columns = computed((): Column[] => [
  { key: "lap", label: "Lap" },
  { key: "time0", label: "Time" },
  ...bests.value.map((_, i): Column => ({ key: `time${i + 1}`, label: `S${i + 1}` })),
  { key: "distance", label: "Distance", align: "right", optional: true },
  { key: "skip", label: "", optional: true },
]);

const lengthOf = (lap: Lap) => lap.end - lap.start;

/** The time of the lap, then of each of its sectors, or null for one around a line it missed. */
function timesOf(lap: Lap) {
  const other = lap === best || lap.skipped ? undefined : best;
  const gaps = other ? sectorGaps(lap, other) : [];
  const whole = {
    range: [lap.start, lap.end] as Range,
    text: formatLap(lengthOf(lap)),
    best: lap === best,
    gap: other && lapGap(lap, other),
  };
  const sectors = sectorsOf(lap).map((range, i) => {
    if (!range) return null;
    const text = formatValue(range[1] - range[0], 1);
    // As shown: GPS is no more precise than that, so equal times are all the best.
    const isBest = !lap.skipped && text === formatValue(bests.value[i], 1);
    return { range, text, best: isBest, gap: gaps[i] };
  });
  return [whole, ...sectors];
}

const rows = computed(() =>
  laps.map((lap, index) => ({
    lap,
    n: index + 1,
    times: timesOf(lap),
    stopped: track ? stoppedTime(track, lap) : 0,
    distance: `${formatValue(lap.distance, 0)} m`,
  })),
);

/** How much faster the best lap would be with the best time of every sector. */
const toGain = computed(() => {
  if (!best || bests.value.length === 0) return 0;
  return lengthOf(best) - bests.value.reduce((sum, time) => sum + time, 0);
});
</script>

<template>
  <div v-if="laps.length" class="grid grid-cols-1 gap-3">
    <div class="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
      <p class="text-muted">
        <template v-if="toGain > 0">
          Best sectors combined:
          <b class="num font-semibold text-fg">{{ formatValue(toGain, 1) }} s</b> faster than the best lap
        </template>
      </p>
      <UiButton :to="{ path: '/compare', query: { runs: `${runId},${runId}` } }">
        <ArrowLeftRight />Compare with…
      </UiButton>
    </div>
    <UiTable :columns :rows :row-key="(row) => row.n">
      <template #cell-lap="{ row }">
        <button type="button" class="cursor-pointer font-medium hover:underline" :class="{ 'text-faint': row.lap.skipped }" @click="emit('pick', [row.lap.start, row.lap.end])">
          Lap {{ row.n }}
        </button>
        <UiTag v-if="row.lap === best" color="best" class="ml-2 max-sm:hidden">Best</UiTag>
        <span v-if="row.stopped > MIN_STOP" class="num ml-1.5 text-sm text-faint max-xl:hidden">
          Stopped {{ formatClock(row.stopped, false) }}
        </span>
      </template>
      <template #cell-distance="{ row }">
        <span class="text-faint">{{ row.distance }}</span>
      </template>
      <template #cell-skip="{ row }">
        <UiIconButton
          size="sm"
          :label="row.lap.skipped ? 'Count in the best times' : 'Leave out of the best times'"
          class="-my-1.5 transition group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:-my-3 pointer-coarse:opacity-100"
          :class="{ 'opacity-0': !row.lap.skipped }"
          @click="emit('skip', row.lap)"
        >
          <Ban />
        </UiIconButton>
      </template>
      <template v-for="(_, i) in bests.length + 1" :key="i" #[`cell-time${i}`]="{ row }">
        <template v-if="row.times[i]">
          <button
            type="button"
            class="num cursor-pointer text-right hover:underline"
            :class="[i === 0 ? 'min-w-13' : 'min-w-6.5 sm:min-w-8', { 'font-semibold text-best': row.times[i].best, 'text-faint': row.lap.skipped }]"
            @click="emit('pick', row.times[i].range)"
          >
            {{ row.times[i].text }}
          </button>
          <span
            v-if="row.times[i].gap != null"
            class="num ml-1.5 hidden text-sm sm:inline"
            :class="row.times[i].gap < 0 ? 'text-ok' : 'text-faint'"
            title="Against the best lap"
          >
            {{ formatChange(row.times[i].gap, 1) }}
          </span>
        </template>
        <span v-else class="inline-block min-w-6.5 text-right text-faint sm:min-w-8" title="The car left the track around a sector line">–</span>
      </template>
    </UiTable>
  </div>
  <p v-else class="text-faint">
    {{ track ? "No laps found. Click the track on the Charts tab to set the start line" : "No GPS track of the car moving, so no laps" }}
  </p>
</template>
