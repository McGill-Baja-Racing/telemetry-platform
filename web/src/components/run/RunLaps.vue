<script setup lang="ts">
import { ArrowLeftRight, Ban, ChevronRight } from "@lucide/vue";
import { computed, ref } from "vue";
import { useRouter } from "vue-router";
import { formatChange, formatClock, formatLap, formatValue } from "../../format.ts";
import type { Range } from "../chart/view.ts";
import type { Column } from "../ui/types.ts";
import UiIconButton from "../ui/UiIconButton.vue";
import UiTable from "../ui/UiTable.vue";
import UiTag from "../ui/UiTag.vue";
import type { Gate } from "./laps.ts";
import { bestSectors, type Lap, lapGap, type Point, sectorGaps, sectorsOf, stoppedTime, type Track } from "./run.ts";
import TrackMap from "./TrackMap.vue";

/**
 * The laps of a run with their sectors: best times in purple, and beside each how far it is from
 * the best lap. Picking a row shows that lap on the charts, picking a sector's time that sector. The
 * map beside them, whose lines can be moved, shows the speed on the lap last pointed at. The slot
 * goes under it.
 */
const { runId, laps, best, track, gates } = defineProps<{
  runId: string;
  laps: Lap[];
  best?: Lap;
  track?: Track;
  gates: Gate[];
}>();
const emit = defineEmits<{ pick: [range: Range]; skip: [lap: Lap]; place: [line: number, point: Point] }>();

const router = useRouter();
const MIN_STOP = 5;

const bests = computed(() => bestSectors(laps));
const columns = computed((): Column[] => [
  { key: "lap", label: "Lap" },
  { key: "time0", label: "Time" },
  ...bests.value.map((_, i): Column => ({ key: `time${i + 1}`, label: `S${i + 1}` })),
  {
    key: "distance",
    label: "Distance",
    align: "right",
    optional: bests.value.length > 0 ? "wide" : true,
  },
  { key: "actions", label: "", optional: true },
  { key: "open", label: "", optional: bests.value.length > 2 && "wide" },
]);

const lengthOf = (lap: Lap) => lap.end - lap.start;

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

/** The number of the lap pointed at. */
const pointed = ref<number>();
const mapped = computed(
  () =>
    rows.value.find(({ n }) => n === pointed.value) ??
    rows.value.find(({ lap }) => lap === best) ??
    rows.value[0],
);

const toGain = computed(() => {
  if (!best || bests.value.length === 0) return 0;
  return lengthOf(best) - bests.value.reduce((sum, time) => sum + time, 0);
});

function compareWithBest(lap: number) {
  if (!best) return;
  const pair = `${lap},${laps.indexOf(best) + 1}`;
  router.push({ path: "/compare", query: { runs: `${runId},${runId}`, laps: pair } });
}

const emptyText = computed(() => {
  if (!track) return "No GPS track of the car moving, so no laps";
  return `No laps found. ${gates.length ? "Drag" : "Click the track to set"} the start line`;
});

const timeClass = ({ lap, times }: (typeof rows.value)[number], i: number) => ({
  "font-semibold text-best": times[i]?.best,
  "text-faint": lap.skipped,
});

/** From three sectors on, only where there is room for all of them. */
function gapClass(i: number) {
  if (bests.value.length === 0) return undefined;
  return i > 0 && bests.value.length > 2 ? "hidden @2xl:inline" : "hidden @xl:inline";
}

const actionClass =
  "-my-1.5 transition group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:-my-3 pointer-coarse:opacity-100";
</script>

<template>
  <div class="flex flex-col gap-8 @4xl:flex-row @4xl:items-start">
    <div v-if="laps.length" class="@container grid min-w-0 flex-1 grid-cols-1 gap-3">
      <p v-if="toGain > 0" class="text-muted">
        Best sectors combined:
        <b class="num font-semibold text-fg">{{ formatValue(toGain, 1) }} s</b> faster than the best lap
      </p>
      <UiTable :columns :rows :row-key="(row) => row.n" :active="(row) => row === mapped" @pick="({ lap }) => emit('pick', [lap.start, lap.end])" @point="({ n }) => (pointed = n)">
        <template #cell-lap="{ row }">
          <!-- For the keyboard: its click goes up to the row. -->
          <button type="button" class="cursor-pointer font-medium" :class="{ 'text-faint': row.lap.skipped }">
            Lap {{ row.n }}
          </button>
          <UiTag v-if="row.lap === best" color="best" class="ml-2 max-sm:hidden">Best</UiTag>
          <span
            v-if="row.stopped > MIN_STOP"
            class="num ml-1.5 text-sm text-faint"
            :class="{ 'max-xl:hidden': bests.length > 0 }"
          >
            Stopped {{ formatClock(row.stopped, false) }}
          </span>
        </template>
        <template #cell-distance="{ row }">
          <span class="text-faint">{{ row.distance }}</span>
        </template>
        <template #cell-actions="{ row }">
          <div class="flex justify-end gap-1">
            <UiIconButton
              v-if="best && row.lap !== best"
              size="sm"
              label="Compare with the best lap"
              class="opacity-0"
              :class="actionClass"
              @click.stop="compareWithBest(row.n)"
            >
              <ArrowLeftRight />
            </UiIconButton>
            <UiIconButton
              size="sm"
              :label="row.lap.skipped ? 'Count in the best times' : 'Leave out of the best times'"
              :class="[actionClass, { 'opacity-0': !row.lap.skipped }]"
              @click.stop="emit('skip', row.lap)"
            >
              <Ban />
            </UiIconButton>
          </div>
        </template>
        <template #cell-open><ChevronRight class="ml-auto size-3.5 text-faint" /></template>
        <template v-for="(_, i) in bests.length + 1" :key="i" #[`cell-time${i}`]="{ row }">
          <template v-if="row.times[i]">
            <span v-if="i === 0" class="num inline-block sm:min-w-13" :class="timeClass(row, i)">{{ row.times[i].text }}</span>
            <button
              v-else
              type="button"
              class="num min-w-6.5 cursor-pointer text-right hover:underline sm:min-w-8"
              :class="timeClass(row, i)"
              @click.stop="emit('pick', row.times[i].range)"
            >
              {{ row.times[i].text }}
            </button>
            <span
              v-if="row.times[i].gap != null"
              class="num ml-1.5 text-sm text-faint"
              :class="gapClass(i)"
              title="Against the best lap"
            >
              {{ formatChange(row.times[i].gap, 1) }}
            </span>
          </template>
          <span v-else class="inline-block min-w-6.5 text-right text-faint sm:min-w-8" title="The car left the track around a sector line">–</span>
        </template>
      </UiTable>
    </div>
    <p v-else class="flex-1 text-faint">{{ emptyText }}</p>
    <section v-if="track" class="grid grid-cols-1 gap-3 @max-4xl:max-w-lg @4xl:sticky @4xl:top-4 @4xl:w-80 @4xl:flex-none">
      <h2 v-if="mapped" class="text-base">Speed on lap {{ mapped.n }}</h2>
      <TrackMap :track :range="mapped ? [mapped.lap.start, mapped.lap.end] : null" :gates @place="(line, point) => emit('place', line, point)" />
      <slot />
    </section>
  </div>
</template>
