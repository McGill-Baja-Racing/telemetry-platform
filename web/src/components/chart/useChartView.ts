import { isFocusedElementEditable, onKeyStroke, useDebounceFn } from "@vueuse/core";
import {
  type ComputedRef,
  computed,
  type InjectionKey,
  inject,
  provide,
  type Ref,
  ref,
  watch,
} from "vue";
import { panBy, type Range, sameRange, zoomAround } from "./view.ts";

export type ChartView = {
  view: ComputedRef<Range | null>;
  shown: ComputedRef<Range>;
  bounds: () => Range;
  minSpan: number;
  show: (range: Range | null) => void;
  /** Below 1 zooms in. */
  zoom: (factor: number) => void;
  /** By a share of the view: −0.25 moves back a quarter of it. */
  pan: (share: number) => void;
};

const key: InjectionKey<ChartView> = Symbol("chart view");

/** While one of these has the focus, the arrows are its own. */
const WIDGETS = "[role=listbox],[role=menu],[role=tablist],[role=radiogroup],[role=dialog]";

/**
 * The x range shared by every chart of a page, moved by the strip, the map, buttons and keys.
 * Charts follow at once; `range` follows when the moving pauses, so data loads only where it
 * settles.
 */
export function provideChartView(range: Ref<Range | null>, bounds: () => Range, minSpan: number) {
  const view = ref<Range | null>(range.value);
  let settled = range.value;
  watch(range, (next) => {
    if (!sameRange(next, settled)) view.value = settled = next;
  });
  const settle = useDebounceFn(
    () => {
      settled = view.value;
      range.value = view.value;
    },
    150,
    { maxWait: 600 },
  );
  const shown = computed(() => view.value ?? bounds());

  function show(next: Range | null) {
    const [low, high] = bounds();
    const from = Math.max(next?.[0] ?? low, low);
    const to = Math.min(next?.[1] ?? high, high);
    view.value = from > low || to < high ? [from, to] : null;
    settle();
  }
  function zoom(factor: number) {
    const [from, to] = shown.value;
    show(zoomAround(shown.value, (from + to) / 2, factor, bounds(), minSpan));
  }
  function pan(share: number) {
    const [from, to] = shown.value;
    show(panBy(shown.value, share * (to - from), bounds()));
  }

  const keys: Record<string, () => void> = {
    "+": () => zoom(0.5),
    "=": () => zoom(0.5),
    "-": () => zoom(2),
    ArrowLeft: () => pan(-0.25),
    ArrowRight: () => pan(0.25),
    "0": () => show(null),
  };
  onKeyStroke(Object.keys(keys), (event) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    if (isFocusedElementEditable() || (event.target as Element).closest?.(WIDGETS)) return;
    event.preventDefault();
    keys[event.key]();
  });

  const chartView: ChartView = {
    view: computed(() => view.value),
    shown,
    bounds,
    minSpan,
    show,
    zoom,
    pan,
  };
  provide(key, chartView);
  return chartView;
}

/** The chart view of the page, or null on a page without one. */
export function useChartView() {
  return inject(key, null);
}

/** The chart view of the page, for a part that only exists inside one. */
export function usePageChartView() {
  const chartView = inject(key, null);
  if (!chartView) throw new Error("This part needs a page that calls provideChartView");
  return chartView;
}
