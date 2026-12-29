import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { createSharedComposable } from "@vueuse/core";
import { type InferRequestType, type InferResponseType, parseResponse } from "hono/client";
import { computed, type Ref, watch } from "vue";
import { client, signedOut } from "../../api.ts";

const api = client.api.live;
const carKey = ["car"];
const REFUSAL_MS = 8000;
const SILENT_MS = 5000;

type Car = NonNullable<InferResponseType<typeof api.$get>>;

/** `connected`: the app reaches the car without knowing whether it records. */
export type CarState = Car["state"];

export const isMarkable = (state: CarState) => state === "recording" || state === "reconnecting";

/** `hasCar` is false on the online server, and until the first answer. */
export const useCar = createSharedComposable(() => {
  const { data, isError, dataUpdatedAt, errorUpdatedAt } = useQuery({
    queryKey: carKey,
    queryFn: () => {
      const signal = AbortSignal.timeout(SILENT_MS);
      return parseResponse(api.$get({}, { init: { signal } }));
    },
    refetchInterval: ({ state }) => (state.data === null ? false : 2000),
    // The next reading is the retry: this one already says that the server is out of reach.
    retry: false,
    enabled: () => !signedOut.value,
  });
  const state = computed((): CarState => {
    if (!data.value) return "offline";
    if (!isError.value) return data.value.state;
    return data.value.status?.logger === "running" ? "reconnecting" : "offline";
  });
  /** Null when the server never heard the car. */
  const silentSeconds = computed(() => {
    const heard = data.value?.silentSeconds ?? null;
    if (heard === null || !isError.value) return heard;
    return heard + (errorUpdatedAt.value - dataUpdatedAt.value) / 1000;
  });
  return { car: data, hasCar: computed(() => Boolean(data.value)), state, silentSeconds };
});

function useCommand<T>(send: (input: T) => Promise<Car | null>, during?: CarState) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: send,
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: carKey });
      if (!during) return;
      queryClient.setQueryData<Car | null>(carKey, (car) => car && { ...car, state: during });
    },
    onSuccess: (car) => queryClient.setQueryData(carKey, car),
    onError: () => queryClient.invalidateQueries({ queryKey: carKey }),
  });
}

/** Without a name, the car names the log after the GPS time. */
export function useStart() {
  const send = (name: string) => parseResponse(api.start.$post({ json: name ? { name } : {} }));
  return useCommand(send, "starting");
}

function passing<Command extends { error: Ref<Error | null>; reset: () => void }>(
  command: Command,
) {
  watch(command.error, (error, _, onCleanup) => {
    if (!error) return;
    const timer = setTimeout(command.reset, REFUSAL_MS);
    onCleanup(() => clearTimeout(timer));
  });
  return command;
}

export function useStop() {
  return passing(useCommand(() => parseResponse(api.stop.$post()), "stopping"));
}

export function useMark() {
  type Mark = InferRequestType<typeof api.marks.$post>["json"];
  const send = (json: Mark) => parseResponse(api.marks.$post({ json }));
  return passing(useMutation({ mutationFn: send }));
}

export function useRenameLog() {
  const queryClient = useQueryClient();
  return useCommand(async ({ file, name }: { file: string; name: string }) => {
    const car = await parseResponse(
      api.logs[":name"].$patch({ param: { name: file }, json: { name } }),
    );
    for (const key of ["card", "recordings", "recording"]) {
      queryClient.invalidateQueries({ queryKey: [key] });
    }
    return car;
  });
}
