import type { ChartView } from "./useChartView.ts";
import { type Range, touchView, wheelView, zoomAround } from "./view.ts";

function fraction(element: HTMLElement, clientX: number) {
  const box = element.getBoundingClientRect();
  return (clientX - box.left) / box.width;
}

/** Binds `wheelView` to `element`, whose width shows `axis`. */
export function bindWheel(element: HTMLElement, view: ChartView, axis: () => Range) {
  // Safari sends a trackpad pinch as gesture events rather than as Ctrl scroll. On a touch screen
  // it sends them too, but there `bindTouch` already follows the fingers.
  const trackpad = matchMedia("(pointer: fine)").matches;
  let pinch: { view: Range; at: number } | undefined;

  element.addEventListener(
    "wheel",
    (event) => {
      if (pinch && event.ctrlKey) return event.preventDefault();
      const place = {
        at: fraction(element, event.clientX),
        width: element.clientWidth,
        axis: axis(),
      };
      const next = wheelView(event, place, view.shown.value, view.bounds(), view.minSpan);
      if (!next) return;
      event.preventDefault();
      view.show(next);
    },
    { passive: false },
  );
  element.addEventListener("gesturestart", (event) => {
    event.preventDefault();
    if (!trackpad) return;
    const [from, to] = axis();
    const at = from + fraction(element, (event as MouseEvent).clientX) * (to - from);
    pinch = { view: view.shown.value, at };
  });
  element.addEventListener("gesturechange", (event) => {
    event.preventDefault();
    const { scale } = event as Event & { scale: number };
    if (pinch) view.show(zoomAround(pinch.view, pinch.at, 1 / scale, view.bounds(), view.minSpan));
  });
  element.addEventListener("gestureend", () => {
    pinch = undefined;
  });
}

/** On a touch screen, one finger pans and two pinch. A vertical swipe still scrolls the page. */
export function bindTouch(element: HTMLElement, view: ChartView) {
  element.style.touchAction = "pan-y";
  const fingers = new Map<number, number>();
  let start: { view: Range; places: number[] } | undefined;
  const places = () => [...fingers.values()].map((clientX) => fraction(element, clientX));
  const restart = () => {
    start = fingers.size > 0 ? { view: view.shown.value, places: places() } : undefined;
  };

  element.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "touch") return;
    element.setPointerCapture(event.pointerId);
    fingers.set(event.pointerId, event.clientX);
    restart();
  });
  element.addEventListener("pointermove", (event) => {
    if (!start || !fingers.has(event.pointerId)) return;
    fingers.set(event.pointerId, event.clientX);
    view.show(touchView(start.view, start.places, places(), view.bounds(), view.minSpan));
  });
  const lift = (event: PointerEvent) => {
    if (fingers.delete(event.pointerId)) restart();
  };
  element.addEventListener("pointerup", lift);
  element.addEventListener("pointercancel", lift);
}
