import { expect, test } from "vitest";
import { indexAt, loadedRange, panBy, touchView, wheelView, zoomAround } from "./view.ts";

const run: [number, number] = [0, 100];
const wheel = {
  deltaX: 0,
  deltaY: 0,
  deltaMode: 0,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
};

test("finds the last time at or before a moment", () => {
  const times = [0, 0.5, 1, 1, 2];
  expect(indexAt(times, 1)).toBe(3);
  expect(indexAt(times, 1.9)).toBe(3);
  expect(indexAt(times, 2)).toBe(4);
  expect(indexAt(times, 9)).toBe(4);
  expect(indexAt(times, -1)).toBe(0);
  expect(indexAt([], 1)).toBe(0);
});

test("zooms around a point that stays in place, within the run", () => {
  expect(zoomAround([20, 40], 25, 0.5, run, 1)).toEqual([22.5, 32.5]);
  expect(zoomAround([20, 40], 25, 0.01, run, 1)).toEqual([24.75, 25.75]);
  expect(zoomAround([10, 50], 10, 2, run, 1)).toEqual([10, 90]);
  expect(zoomAround([80, 100], 90, 4, run, 1)).toEqual([20, 100]);
  expect(zoomAround([20, 40], 30, 10, run, 1)).toEqual(run);
});

test("pans without leaving the run", () => {
  expect(panBy([20, 40], 5, run)).toEqual([25, 45]);
  expect(panBy([20, 40], -30, run)).toEqual([0, 20]);
  expect(panBy([20, 40], 90, run)).toEqual([80, 100]);
});

test("keeps what is under the fingers under them", () => {
  expect(touchView([20, 40], [0.5], [0.25], run, 1)).toEqual([25, 45]);
  expect(touchView([20, 40], [0.25, 0.75], [0, 1], run, 1)).toEqual([25, 35]);
  expect(touchView([20, 40], [0.25, 0.75], [0.375, 0.625], run, 1)).toEqual([10, 50]);
});

test("zooms with ⌘ or Ctrl, pans sideways, and leaves a plain scroll to the page", () => {
  const place = { at: 0.25, width: 200, axis: [20, 40] as [number, number] };
  expect(wheelView({ ...wheel, deltaY: -50, ctrlKey: true }, place, [20, 40], run, 1)).toEqual(
    wheelView({ ...wheel, deltaY: -100, metaKey: true }, place, [20, 40], run, 1),
  );
  expect(wheelView({ ...wheel, deltaY: -100, ctrlKey: true }, place, [20, 40], run, 0)).toEqual(
    zoomAround([20, 40], 25, 2 ** -0.5, run, 0),
  );
  expect(wheelView({ ...wheel, deltaX: 50 }, place, [20, 40], run, 1)).toEqual([25, 45]);
  expect(wheelView({ ...wheel, deltaY: 50, shiftKey: true }, place, [20, 40], run, 1)).toEqual([
    25, 45,
  ]);
  expect(wheelView({ ...wheel, deltaY: 50 }, place, [20, 40], run, 1)).toBeNull();
});

test("loads around the view, and keeps it while panning or zooming a little", () => {
  expect(loadedRange([20, 30], undefined, run)).toEqual([10, 40]);
  expect(loadedRange([5, 15], undefined, run)).toEqual([0, 25]);
  const loaded: [number, number] = [10, 40];
  expect(loadedRange([25, 35], loaded, run)).toBe(loaded);
  expect(loadedRange([35, 45], [10, 40], run)).toEqual([25, 55]);
  expect(loadedRange([20, 25], [10, 40], run)).toEqual([15, 30]);
});
