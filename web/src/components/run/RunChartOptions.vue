<script setup lang="ts">
import { AudioWaveform, ChartLine, Ellipsis, EyeOff } from "@lucide/vue";
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from "reka-ui";
import { computed, ref, watch } from "vue";
import type { ChartSeries, ChartSettings } from "../chart/types.ts";
import UiButton from "../ui/UiButton.vue";
import UiIconButton from "../ui/UiIconButton.vue";
import UiSegmented from "../ui/UiSegmented.vue";
import UiTextField from "../ui/UiTextField.vue";

/**
 * The options of a chart of `series`, opened from its header. Settings apply as they change. With
 * `timeOnly`, the chart has no frequencies to show.
 */
const { series, timeOnly } = defineProps<{ series: ChartSeries[]; timeOnly?: boolean }>();
const settings = defineModel<ChartSettings>({ required: true });
const emit = defineEmits<{ remove: [] }>();

function update(change: ChartSettings) {
  settings.value = { ...settings.value, ...change };
}

const axis = computed({
  get: () => (settings.value.y ? "fixed" : "auto"),
  set: (value) => update({ y: value === "fixed" ? extent() : undefined }),
});
const smoothing = computed({
  get: () => String(settings.value.smoothing ?? 0),
  set: (seconds) => update({ smoothing: Number(seconds) }),
});

/** The shown values, widened to round numbers: 0 to 1,999 gives 0 to 2,000. */
function extent(): [number, number] {
  const values = series.flatMap((line) => line.values.filter((value) => value !== null));
  const low = Math.min(...values);
  const high = Math.max(...values);
  if (!(high > low)) return values.length ? [low - 1, low + 1] : [0, 1];
  const step = 10 ** (Math.floor(Math.log10(high - low)) - 1);
  const round = (value: number) => Number(value.toPrecision(12));
  return [round(Math.floor(low / step) * step), round(Math.ceil(high / step) * step)];
}

/** The fields keep what is typed, such as "1.50", until it is a different number. */
const min = ref("");
const max = ref("");
watch(
  () => settings.value.y,
  (y) => {
    if (y && (min.value === "" || Number(min.value) !== y[0])) min.value = String(y[0]);
    if (y && (max.value === "" || Number(max.value) !== y[1])) max.value = String(y[1]);
  },
  { immediate: true },
);
const typed = computed(() => min.value !== "" && max.value !== "");
const crossed = computed(() => typed.value && Number(min.value) >= Number(max.value));
watch([min, max], ([low, high]) => {
  if (settings.value.y && typed.value && !crossed.value) update({ y: [Number(low), Number(high)] });
});
</script>

<template>
  <PopoverRoot>
    <PopoverTrigger as-child>
      <UiIconButton label="Chart options" size="sm" class="-my-0.75 pointer-coarse:-my-2.5">
        <Ellipsis />
      </UiIconButton>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        align="end"
        :side-offset="6"
        aria-label="Chart options"
        class="popover grid w-72 origin-(--reka-popover-content-transform-origin) p-1"
      >
        <div v-if="timeOnly || !settings.frequency" class="mb-1 grid gap-2.5 border-b border-line px-3 pt-2 pb-3">
          <div class="flex items-center justify-between gap-4">
            <span class="text-muted">Y axis</span>
            <UiSegmented
              v-model="axis"
              label="Y axis"
              :options="[
                { label: 'Auto', value: 'auto' },
                { label: 'Fixed', value: 'fixed' },
              ]"
            />
          </div>
          <div v-if="settings.y" class="grid grid-cols-2 gap-2">
            <UiTextField v-model="min" type="number" label="Y axis minimum">
              <span class="text-sm">Min</span>
            </UiTextField>
            <UiTextField v-model="max" type="number" label="Y axis maximum">
              <span class="text-sm">Max</span>
            </UiTextField>
            <p v-if="crossed" role="alert" class="col-span-2 text-sm text-crit">Min must be below max</p>
          </div>
          <div class="flex items-center justify-between gap-4">
            <span class="text-muted">Smoothing</span>
            <UiSegmented
              v-model="smoothing"
              label="Smoothing"
              :options="[
                { label: 'Off', value: '0' },
                { label: '0.5 s', value: '0.5' },
                { label: '2 s', value: '2' },
              ]"
            />
          </div>
        </div>
        <UiButton v-if="!timeOnly" variant="quiet" @click="update({ frequency: !settings.frequency })">
          <component :is="settings.frequency ? ChartLine : AudioWaveform" />
          {{ settings.frequency ? "Show over time" : "Show frequencies" }}
        </UiButton>
        <UiButton variant="quiet" @click="emit('remove')"><EyeOff />Remove from the view</UiButton>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
