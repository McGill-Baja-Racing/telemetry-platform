import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { createSharedComposable } from "@vueuse/core";
import { type InferRequestType, type InferResponseType, parseResponse } from "hono/client";
import { computed, type Ref, watch } from "vue";
import { client, signedOut } from "../../api.ts";

const api = client.api.live;
const carKey = ["car"];
const REFUSAL_MS = 8000;

type Car = NonNullable<InferResponseType<typeof api.$get>>;

/** `connected` is for when the app reaches the car without knowing whether it records. */
export type CarState = Car["state"];

export type CarValue = { label: string; value: string; unit?: string };

/** While it records, in range or not: a moment can be marked. */
export const isMarkable = (state: CarState) => state === "recording" || state === "reconnecting";

/**
 * The car as the server last heard it, read every 2 s for the whole app. `hasCar` is false on the
 * online server, and until the first answer.
 */
export const useCar = createSharedComposable(() => {
  const { data, isError } = useQuery({
    queryKey: carKey,
    queryFn: () => parseResponse(api.$get()),
    refetchInterval: 2000,
    // The next reading is the retry: this one already says that the server is out of reach.
    retry: false,
    enabled: () => !signedOut.value,
  });
  const state = computed((): CarState => {
    if (!data.value) return "offline";
    if (!isError.value) return data.value.state;
    return data.value.status?.logger === "running" ? "reconnecting" : "offline";
  });
  return { car: data, hasCar: computed(() => Boolean(data.value)), state };
});

/** Sends the car a command. Its answer is the car's new state, known at once everywhere here. */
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

/** A refusal shows for a while, then the car's state again. */
function passing<Command extends { error: Ref<Error | null>; reset: () => void }>(
  command: Command,
) {
  watch(command.error, (error) => {
    if (error) setTimeout(command.reset, REFUSAL_MS);
  });
  return command;
}

/** Stops the car's recording. The page shows "stopping" at once, before the car answers. */
export function useStop() {
  return passing(useCommand(() => parseResponse(api.stop.$post()), "stopping"));
}

/** Marks this instant of the recording: a note of its run, once the log is imported. */
export function useMark() {
  type Mark = InferRequestType<typeof api.marks.$post>["json"];
  const send = (json: Mark) => parseResponse(api.marks.$post({ json }));
  return passing(useMutation({ mutationFn: send }));
}

/** Renames a finished log on the car, and the run it became here. */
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
