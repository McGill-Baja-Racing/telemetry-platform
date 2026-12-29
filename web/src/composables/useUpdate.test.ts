import { expect, test } from "vitest";
import { builtName } from "./useUpdate.ts";

test("tells one build from another, and from a page that is not the app's", () => {
  const built = `<link href="/assets/app-Bzy6Rku-.css"><script src="/assets/app-Cs3-neJ_.js">`;
  expect(builtName(built)).toBe("/assets/app-Cs3-neJ_.js");
  expect(builtName(`<script type="module" src="/src/main.ts"></script>`)).toBeNull();
  expect(builtName("<h1>502 Bad Gateway</h1>")).toBeNull();
});
