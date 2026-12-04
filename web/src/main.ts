import "@fontsource-variable/instrument-sans/wdth.css";
import "@fontsource-variable/geist-mono";
import { VueQueryPlugin } from "@tanstack/vue-query";
import { createApp } from "vue";
import { createRouter, createWebHistory } from "vue-router";
import { handleHotUpdate, routes } from "vue-router/auto-routes";
import App from "./App.vue";
import "./style.css";

// Runs is the first page until Home exists.
const router = createRouter({
  history: createWebHistory(),
  routes: [{ path: "/", redirect: "/runs" }, ...routes],
});
if (import.meta.hot) handleHotUpdate(router);
if (import.meta.env.DEV) import("./overflow.ts");

// A recording never changes once imported, so what was loaded is not read again.
const queries = { staleTime: Number.POSITIVE_INFINITY };

createApp(App)
  .use(router)
  .use(VueQueryPlugin, { queryClientConfig: { defaultOptions: { queries } } })
  .mount("#app");
