import { createSharedComposable } from "@vueuse/core";
import { type InferRequestType, parseResponse } from "hono/client";
import { computed, ref } from "vue";
import { client, useDelete, useSave, useShared } from "../api.ts";
import { localDay } from "../format.ts";

const api = client.api.cars;
const key = "cars";

export type Car = InferRequestType<typeof api.$post>["json"] & { id?: number };

const FIRST_CAR: Car = { number: "57", name: "2026 car", since: "2026-01-01" };

/** `cars` is oldest first. */
function carOn<T extends { since: string }>(cars: T[], day: string) {
  return cars.findLast((car) => car.since <= day) ?? cars[0];
}

type Run = { startedAt: string } | { startedAt: string; gpsTime: boolean; importedAt: string };

/** Without GPS time a run starts in 1970, so its import dates it. */
export function dateOf(run: Run) {
  return "gpsTime" in run && !run.gpsTime ? run.importedAt : run.startedAt;
}

export function carOf<T extends { since: string }>(cars: T[], run: Run) {
  return carOn(cars, localDay(dateOf(run)));
}

export const useCars = createSharedComposable(() => {
  const { data, error } = useShared(key, () => parseResponse(api.$get()));
  const cars = computed((): Car[] => {
    if (data.value?.length) return data.value;
    return data.value || error.value ? [FIRST_CAR] : [];
  });
  const inUse = computed((): Car | undefined => carOn(cars.value, localDay(Date.now())));

  const picked = ref<number | "all">();
  const shown = computed(() => {
    if (picked.value === "all") return undefined;
    return cars.value.find(({ id }) => id === picked.value) ?? inUse.value;
  });
  const isNarrowed = computed(() => cars.value.length > 1 && shown.value !== undefined);
  const isOfCar = (run: Run) => !isNarrowed.value || carOf(cars.value, run) === shown.value;
  const isShown = (run: Run & { archived: boolean }) => !run.archived && isOfCar(run);

  return {
    cars,
    inUse,
    picked,
    shown,
    isNarrowed,
    isOfCar,
    isShown,
    isSaved: computed(() => !!data.value),
  };
});

export function useSaveCar() {
  return useSave(api, [key]);
}

export function useDeleteCar() {
  return useDelete(api[":id"], [key]);
}
