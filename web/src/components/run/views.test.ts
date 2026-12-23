import { expect, test, vi } from "vitest";
import { effectScope, nextTick, ref, shallowRef } from "vue";
import { useRunViews, type View } from "./views.ts";

const server = shallowRef<{ teams: ({ key: string } & View)[] }>();
const sent = vi.fn();
vi.mock("./sharedViews.ts", () => ({
  useSharedViews: () => ({ data: server }),
  useShareView: () => ({ mutate: sent, error: ref(null), isPending: ref(false) }),
}));

const { name, view, isChanged, share, undo } = effectScope().run(useRunViews) as ReturnType<
  typeof useRunViews
>;
const teamShares = async (signals: string[]) => {
  server.value = { teams: [{ key: "Powertrain", signals, charts: {} }] };
  await nextTick();
};

test("a team's view changes for the others once shared, and yours never does", async () => {
  name.value = "Powertrain";
  view.value.signals = ["engine_rpm"];
  expect(isChanged.value).toBe(false); // The server has no views: nothing to share with.

  server.value = { teams: [] };
  expect(isChanged.value).toBe(true);
  share();
  expect(sent).toHaveBeenCalledWith({ key: "Powertrain", signals: ["engine_rpm"], charts: {} });
  await teamShares(["engine_rpm"]);
  expect(isChanged.value).toBe(false);

  name.value = "My view";
  view.value.signals = ["gps_speed"];
  expect(isChanged.value).toBe(false);
});

test("what is changed here stays until undone, or until the team shares another view", async () => {
  name.value = "Powertrain";
  await teamShares(["engine_rpm"]);
  view.value.charts["Engine speed"] = { smoothing: 2 };
  await teamShares(["engine_rpm"]);
  expect(view.value.charts).toEqual({ "Engine speed": { smoothing: 2 } });
  undo();
  expect(view.value).toEqual({ signals: ["engine_rpm"], charts: {} });

  view.value.signals = ["gps_speed"];
  await teamShares(["bearing_rpm"]);
  expect(view.value.signals).toEqual(["bearing_rpm"]);
  view.value.signals = [];
  undo();
  expect(view.value.signals).toEqual(["bearing_rpm"]);
});
