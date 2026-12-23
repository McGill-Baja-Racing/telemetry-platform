import type { RouteLocationNormalized, RouterScrollBehavior } from "vue-router";

/*
 * Pages scroll inside `main`, which the browser does not follow: a page opens at its top, and
 * coming back to one finds it where it was left.
 */

const places = new Map<string, number>();
const page = () => document.querySelector("main");

export function keepPlace(left: RouteLocationNormalized) {
  places.set(left.fullPath, page()?.scrollTop ?? 0);
}

export const scrollBehavior: RouterScrollBehavior = async (to, from, back) => {
  if (to.path === from.path) return;
  const top = (back && places.get(to.fullPath)) || 0;
  // A long list draws its rows as it scrolls: it takes a few steps to be long enough.
  const giveUp = performance.now() + 1000;
  do {
    page()?.scrollTo(0, top);
    await new Promise(requestAnimationFrame);
  } while ((page()?.scrollTop ?? top) < top - 1 && performance.now() < giveUp);
};
