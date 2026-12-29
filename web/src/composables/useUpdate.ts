import { useIsMutating } from "@tanstack/vue-query";
import { START_LOCATION, useRouter } from "vue-router";
import { ask } from "../api.ts";
import { isImporting } from "../components/run/logImport.ts";
import { isMarkable, useCar } from "../components/shell/car.ts";

/** Later than that, a reload would surprise someone already reading the page. */
const GIVE_UP_MS = 3000;

/** Null in development, and for a page that is not the app's, like a proxy's error. */
export const builtName = (html: string) => html.match(/\/assets\/app-[\w-]+\.js/)?.[0] ?? null;

async function servedName() {
  const response = await ask("/", { signal: AbortSignal.timeout(GIVE_UP_MS) });
  return builtName(await response.text());
}

function isTyping() {
  const fields = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    "form :is(input, textarea), :is(input, textarea):focus",
  );
  return [...fields].some(({ value }) => value !== "");
}

/** Old code cannot always read a newer server's answers: a page change then loads the new code. */
export function useUpdate() {
  const running = builtName(document.head.innerHTML);
  const { state } = useCar();
  const sending = useIsMutating();
  const isBusy = () =>
    sending.value > 0 || isImporting.value || isMarkable(state.value) || isTyping();

  useRouter().afterEach(async (to, from) => {
    if (from === START_LOCATION || to.path === from.path) return;
    const served = await servedName().catch(() => null);
    if (served && served !== running && !isBusy()) location.reload();
  });
}
