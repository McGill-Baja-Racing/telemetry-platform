---
name: verify
description: Try a change in the running app with a fake car and test data, never the real ones. Use before saying that a change to a page, a route, the import or the live view works, and before a commit.
---

# Try the app for real

1. Start it in the background from the repository's root: `pnpm demo`. It builds the web app, then serves it with a fake car on http://localhost:6184, with the database `demo_test`. It needs `pnpm db`. A change in `web/` needs `pnpm build` again, a change in `server/` needs the demo started again.
2. Get a run: start a recording from the car bar, wait 40 seconds for three laps, stop it. It is on the Runs page about 10 seconds later. The runs of earlier times are still there.
3. Go through what you changed as someone in the pits would, up to its result, not only to the page that opens.
4. Try what should fail: an empty field, a name already taken, the car lost while it records. `kill -USR2 <pid of node src/demo.ts>` cuts the engine's board off: the app must say so within seconds.
5. For anything drawn, look at it at 390, 820, 1100 and 1440 px, in the light and dark themes. 1100 matters because the sidebar is there and leaves the page little room. The console has no error, and nothing spills out sideways: `document.documentElement.scrollWidth` is at most `innerWidth`.
6. Stop the demo by its pid. Report what you did and saw, with a screenshot for a page, and what you could not try: the real car, a real phone, another browser.

A step here that turns out wrong is fixed here, in the same change.
