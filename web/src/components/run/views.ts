import { hashKey } from "@tanstack/vue-query";
import { createSharedComposable, useLocalStorage } from "@vueuse/core";
import { computed, toRaw, watch } from "vue";
import { useMyTeam } from "../../composables/useMyTeam.ts";
import { teamNamed, teamNav } from "../../navigation.ts";
import type { ChartSettings } from "../chart/types.ts";
import { useSharedViews, useShareView } from "./sharedViews.ts";

export type View = { signals: string[]; charts: Record<string, ChartSettings> };

const brakes = ["front_brake_pressure", "rear_brake_pressure"];
const acceleration = ["mpu_accel_x", "mpu_accel_y", "mpu_accel_z"];
const imu = [...acceleration, "mpu_gyro_x", "mpu_gyro_y", "mpu_gyro_z"];
const shocks = ["front_lin_pot_1", "front_lin_pot_2", "rear_lin_pot_1", "rear_lin_pot_2"];

/** What each view shows until its team shares another: only signals the car sends. */
const firstShown: Record<string, string[]> = {
  "My view": ["gps_speed", "engine_rpm", ...brakes, ...acceleration],
  Suspension: [...shocks, ...imu, "gps_speed", ...brakes],
  Powertrain: ["engine_rpm", "engine_rpm_aim", "bearing_rpm", "gps_speed"],
  Brakes: [...brakes, "mpu_accel_x", "gps_speed"],
  Drivers: ["gps_speed", "engine_rpm", ...brakes],
  Chassis: imu,
};

export const viewNames = Object.keys(firstShown);
const [MY_VIEW] = viewNames;

/** Changes how the view draws the chart called `title`. */
export function setChart(view: View, title: string, settings: ChartSettings) {
  view.charts[title] = settings;
}

/** Takes signals out of the view, such as those of a chart that is closed. */
export function removeSignals(view: View, names: string[]) {
  view.signals = view.signals.filter((name) => !names.includes(name));
}

const firstView = (name: string): View => ({ signals: [...firstShown[name]], charts: {} });
const same = (a: View, b: View) => hashKey([a]) === hashKey([b]);

/**
 * A view per team and one of your own. What is changed here stays in this browser: a team's view
 * changes for everyone once shared, and what its team shares later replaces what was changed here.
 */
export const useRunViews = createSharedComposable(() => {
  const views = useLocalStorage<Record<string, View>>(
    "run-views",
    Object.fromEntries(viewNames.map((name) => [name, firstView(name)])),
    { mergeDefaults: true },
  );
  const name = useLocalStorage("run-view", MY_VIEW);
  const view = computed(() => views.value[name.value] ?? views.value[MY_VIEW]);

  const { data } = useSharedViews();
  const taken = useLocalStorage<Record<string, View>>("team-views", {});
  function take(name: string) {
    views.value[name] = structuredClone(toRaw(taken.value[name])) ?? firstView(name);
  }
  watch(
    data,
    (shared) => {
      for (const { key, signals, charts } of shared?.teams ?? []) {
        const last = structuredClone({ signals: toRaw(signals), charts: toRaw(charts) });
        if (taken.value[key] && same(taken.value[key], last)) continue;
        taken.value[key] = last;
        take(key);
      }
    },
    { immediate: true },
  );

  const isChanged = computed(
    () =>
      data.value !== undefined &&
      name.value in firstShown &&
      name.value !== MY_VIEW &&
      !same(view.value, taken.value[name.value] ?? firstView(name.value)),
  );
  const { mutate, error, isPending } = useShareView();
  const share = () => mutate({ key: name.value, ...view.value });
  const undo = () => take(name.value);

  const myTeam = useMyTeam();
  const team = computed(() => myTeam.value || (teamNamed(name.value)?.label ?? teamNav[0].label));
  return { name, view, team, isChanged, share, undo, isSharing: isPending, shareError: error };
});
