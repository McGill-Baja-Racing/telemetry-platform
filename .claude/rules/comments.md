# Comments

The code says what it does. A comment says only what the code cannot.

- Write one only for what a reader would otherwise get wrong: a measured cost ("one write per row made `COPY` 4× slower"), a firmware or hardware fact, a library or browser quirk, an order that matters. Most functions need none.
- Never restate the name, the types, the signature or the next line. A comment that only gives a unit or a meaning means the name should say it.
- Say a fact once, where it is decided (the route, the schema, the shared helper), not again where it is used.
- A component's doc says what it is and what its props do not show (slots, keys, events), in one or two sentences.
- No commented-out code, no TODO without an issue number, nothing about the change itself ("now", "fixed", "used to").
- Wrap at 100 columns like the code: Biome does not rewrap comments.
- A change updates or deletes the comments it makes wrong.
