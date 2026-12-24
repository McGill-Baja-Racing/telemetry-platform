import { useQuery } from "@tanstack/vue-query";
import { createSharedComposable } from "@vueuse/core";
import { type InferRequestType, parseResponse } from "hono/client";
import { computed, ref } from "vue";
import { client, useSend } from "../api.ts";
import { localDay } from "../format.ts";

const api = client.api.cars;
const key = "cars";

/** A car, or one to save as a new car without its `id`. */
export type Car = InferRequestType<typeof api.$post>["json"] & { id?: number };

/** The car of a server that keeps none. */
const FIRST_CAR: Car = { number: "57", name: "2026 car", since: "2026-01-01" };

/** The car in use on a day: the last one to start by then. `cars` is oldest first. */
function carOn<T extends { since: string }>(cars: T[], day: string) {
  return cars.findLast((car) => car.since <= day) ?? cars[0];
}

/** The API gives when a run was imported, unless it only lists runs with GPS time. */
type Run = { startedAt: string } | { startedAt: string; gpsTime: boolean; importedAt: string };

/** The car that made a run: without GPS time a run starts in 1970, so its import dates it. */
export function carOf<T extends { since: string }>(cars: T[], run: Run) {
  return carOn(cars, localDay("gpsTime" in run && !run.gpsTime ? run.importedAt : run.startedAt));
}

/**
 * The car whose runs the app shows, among the club's. It opens on the one in use today, whatever
 * was looked at last.
 */
export const useCars = createSharedComposable(() => {
  const { data, error } = useQuery({
    queryKey: [key],
    queryFn: () => parseResponse(api.$get()),
    staleTime: 0,
    retry: false,
  });
  const cars = computed((): Car[] => {
    if (data.value?.length) return data.value;
    return data.value || error.value ? [FIRST_CAR] : [];
  });
  const inUse = computed((): Car | undefined => carOn(cars.value, localDay(Date.now())));

  /** Another car's id, or every car. */
  const picked = ref<number | "all">();
  const shown = computed(() => {
    if (picked.value === "all") return undefined;
    return cars.value.find(({ id }) => id === picked.value) ?? inUse.value;
  });
  const isNarrowed = computed(() => cars.value.length > 1 && shown.value !== undefined);
  const isOfCar = (run: Run) => !isNarrowed.value || carOf(cars.value, run) === shown.value;
  /** Whether the lists have a run: made by the car shown, and not archived. */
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
  return useSend(
    ({ id, ...json }: Car) =>
      parseResponse(
        id === undefined
          ? api.$post({ json })
          : api[":id"].$put({ param: { id: String(id) }, json }),
      ),
    [key],
  );
}

export function useDeleteCar() {
  return useSend(
    (id: number) => parseResponse(api[":id"].$delete({ param: { id: String(id) } })),
    [key],
  );
}
