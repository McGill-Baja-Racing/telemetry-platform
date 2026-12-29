import "@fontsource-variable/instrument-sans/wdth.css";
import "@fontsource-variable/geist-mono";
import { VueQueryPlugin } from "@tanstack/vue-query";
import { createApp } from "vue";
import { createRouter, createWebHistory, START_LOCATION } from "vue-router";
import { handleHotUpdate, routes } from "vue-router/auto-routes";
import App from "./App.vue";
import { ask, isRefused } from "./api.ts";
import { loadSession } from "./composables/useSession.ts";
import "./oldPhones.ts";
import { keepPlace, scrollBehavior } from "./pageScroll.ts";
import "./style.css";

const router = createRouter({
  history: createWebHistory(),
  routes: [{ path: "/", redirect: "/runs" }, ...routes],
  scrollBehavior,
});
router.beforeEach((_to, from) => keepPlace(from));
// The code of the page did not arrive: a whole new load asks for it again, unless the server is out
// of reach, where it would replace the app with the browser's error page.
router.onError((_error, to, from) => {
  if (from === START_LOCATION) return;
  ask(to.fullPath).then(
    () => location.assign(to.fullPath),
    () => {},
  );
});
if (import.meta.hot) handleHotUpdate(router);
if (import.meta.env.DEV) import("./overflow.ts");

/** Even with no network at all, the server can be on this computer. */
const networkMode = "always";
const queries = {
  networkMode,
  refetchOnReconnect: true,
  retry: (failures: number, error: Error) => failures < 3 && !isRefused(error),
  // A recording never changes. `shallow`: a Vue proxy on every sample is measurably slow.
  staleTime: Number.POSITIVE_INFINITY,
  shallow: true,
} as const;
const defaultOptions = { queries, mutations: { networkMode } } as const;

// The router loads the page's code while the session is read. Nothing shows before the session, or
// the app would flash in front of the sign-in page.
const app = createApp(App)
  .use(VueQueryPlugin, { queryClientConfig: { defaultOptions } })
  .use(router);
await loadSession();
app.mount("#app");

/** The other pages then open at once, even once the Wi-Fi is gone or the server was updated. */
function loadPages() {
  for (const { components } of router.getRoutes()) {
    const page = components?.default as (() => Promise<unknown>) | object | undefined;
    if (typeof page === "function") page().catch(() => {});
  }
}
if (import.meta.env.PROD) setTimeout(loadPages, 2000);
