import { useDebounceFn, useMutationObserver, useResizeObserver } from "@vueuse/core";

/**
 * In development, outlines in red and logs every element that spills sideways out of its parent,
 * as the signal list once did over the charts when its longest name set its width. A positioned
 * element, a negative margin, or a parent that clips or scrolls may go past the parent's edges.
 */
const reported = new WeakSet<Element>();

function spill(element: HTMLElement, parent: HTMLElement) {
  const own = getComputedStyle(element);
  if (own.position === "absolute" || own.position === "fixed") return 0;
  const box = element.getBoundingClientRect();
  if (box.width === 0) return 0;
  const room = parent.getBoundingClientRect();
  const right = box.right - room.right + Math.min(0, Number.parseFloat(own.marginRight));
  const left = room.left - box.left + Math.min(0, Number.parseFloat(own.marginLeft));
  return Math.max(right, left);
}

/** How far an element spills out of a parent that lets it show, or 0. */
function spillOf(element: Element) {
  const parent = element.parentElement;
  if (!(element instanceof HTMLElement) || !parent) return 0;
  const room = getComputedStyle(parent);
  return room.overflowX === "visible" && room.display !== "contents" ? spill(element, parent) : 0;
}

/** Spilling at the last check: a spill is only reported once the layout has settled on it. */
const suspects = new WeakSet<Element>();

/** Outlines and logs a settled spill, clears one that ended; true for a spill to check again. */
function judge(element: HTMLElement, by: number) {
  if (by <= 1) {
    suspects.delete(element);
    if (reported.delete(element)) element.style.outline = "";
    return false;
  }
  if (!suspects.has(element)) {
    suspects.add(element);
    return true;
  }
  if (!reported.has(element)) {
    reported.add(element);
    element.style.outline = "2px dashed red";
    console.error(`Spills ${Math.round(by)}px out of its parent`, element);
  }
  return false;
}

const check = useDebounceFn(() => {
  let again = false;
  for (const element of document.querySelectorAll<HTMLElement>("#app *")) {
    if (judge(element, spillOf(element))) again = true;
  }
  if (again) setTimeout(check, 1000);
}, 500);

useResizeObserver(document.body, check);
useMutationObserver(document.body, check, { childList: true, subtree: true, characterData: true });
