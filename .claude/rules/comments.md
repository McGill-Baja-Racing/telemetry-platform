# Documentation and comments

What is shared is always documented. What is inside a function almost never needs a comment.

## Shared code

A function, composable, class or component that other files use has a `/** */` doc (JSDoc) above it, good enough to use it without opening it: editors show it on hover, and an LLM reads it instead of the body. `pnpm check` refuses one without a doc from its second user on.

- Say what it gives, then only what the signature hides: units, what `null` or an empty list means, what it throws, its cost on a long run, an order that matters.
- One to three sentences. No `@param` or `@returns` for what the types already say: name a parameter in backticks where it needs a word.
- Give an example when the call or the result is not obvious, such as `?runs=20,21` or "1:23.4".
- A component's doc says what it is and what its props do not show: slots, keys, events.
- A file that holds a whole mechanism, such as the import, the live relay or the exchange, starts with a few sentences: what comes in, what comes out, and why it is built this way.

## Inside a function

- If a comment would explain what the next lines do, give them a better name or their own function instead.
- What stays is what a good reader would still get wrong: a measured cost ("one write per row made `COPY` 4× slower"), a fact of the firmware or the hardware, a quirk of a library or a browser, an algorithm that is hard by nature.
- No commented-out code, no TODO without an issue number, nothing about the change itself ("now", "fixed", "used to").

## Both

- Say a fact once, where it is decided (the route, the schema, the shared function), not again where it is used.
- A change updates or deletes what it makes wrong.
- Wrap at 100 columns like the code: Biome does not rewrap comments.
